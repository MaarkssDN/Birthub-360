import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const queryRawMock = vi.fn();
const executeRawMock = vi.fn().mockResolvedValue(1);

vi.mock('../../../lib/prisma.js', () => ({
  withRlsContext: (fn: (tx: unknown) => unknown) =>
    fn({
      $executeRaw: (...args: unknown[]) => executeRawMock(...args),
      $queryRaw: (...args: unknown[]) => queryRawMock(...args),
    }),
}));

const warnMock = vi.fn();
const errorMock = vi.fn();
vi.mock('../../../lib/logger.js', () => ({
  logger: {
    warn: (...a: unknown[]) => warnMock(...a),
    error: (...a: unknown[]) => errorMock(...a),
  },
}));

import { createVectorSqlModuleResolver, findUnguardedVectorSql } from '../vector-sql-gate.js';
import {
  hasVectorSupport,
  isVectorSupportLostError,
  noteVectorSupportLost,
  resetVectorSupportCache,
} from '../vector-support.js';

beforeEach(() => {
  vi.clearAllMocks();
  resetVectorSupportCache();
});

afterEach(() => resetVectorSupportCache());

describe('hasVectorSupport', () => {
  it('reconhece o banco com a extensão ativa', async () => {
    queryRawMock.mockResolvedValue([{ present: true }]);
    expect(await hasVectorSupport()).toBe(true);
    expect(warnMock).not.toHaveBeenCalled();
    expect(executeRawMock).toHaveBeenCalledTimes(1);
    expect(executeRawMock.mock.calls[0][0].join('')).toContain("set_config('statement_timeout'");
    expect(executeRawMock.mock.calls[0][1]).toBe('5000ms');
  });

  it('avisa uma vez quando a extensão está ausente', async () => {
    queryRawMock.mockResolvedValue([{ present: false }]);
    expect(await hasVectorSupport()).toBe(false);
    expect(warnMock).toHaveBeenCalledTimes(1);
  });

  it('degrada para false quando a consulta ao catálogo falha', async () => {
    queryRawMock.mockRejectedValue(new Error('banco fora do ar'));
    expect(await hasVectorSupport()).toBe(false);
    expect(errorMock).toHaveBeenCalled();
  });

  it('memoriza o resultado: é propriedade do servidor, não da requisição', async () => {
    queryRawMock.mockResolvedValue([{ present: true }]);
    await Promise.all([hasVectorSupport(), hasVectorSupport(), hasVectorSupport()]);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });

  it('erro transitório não desliga o semântico para sempre: reavalia após o TTL curto', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    try {
      queryRawMock.mockRejectedValueOnce(new Error('banco fora do ar'));
      expect(await hasVectorSupport()).toBe(false);
      // Dentro do TTL do erro, não martela o catálogo a cada requisição.
      expect(await hasVectorSupport()).toBe(false);
      expect(queryRawMock).toHaveBeenCalledTimes(1);
      // Banco voltou: passada a janela, detecta de novo sem reiniciar o processo.
      now.mockReturnValue(1_000_000 + 15_001);
      queryRawMock.mockResolvedValue([{ present: true }]);
      expect(await hasVectorSupport()).toBe(true);
      expect(queryRawMock).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it('ausência da extensão reavalia após o TTL (instalada depois, sem restart)', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(2_000_000);
    try {
      queryRawMock.mockResolvedValue([{ present: false }]);
      expect(await hasVectorSupport()).toBe(false);
      now.mockReturnValue(2_000_000 + 59_999);
      expect(await hasVectorSupport()).toBe(false);
      expect(queryRawMock).toHaveBeenCalledTimes(1);
      now.mockReturnValue(2_000_000 + 60_001);
      queryRawMock.mockResolvedValue([{ present: true }]);
      expect(await hasVectorSupport()).toBe(true);
      expect(queryRawMock).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it('true memorizado dentro do TTL positivo, sem martelar o catálogo', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(3_000_000);
    try {
      queryRawMock.mockResolvedValue([{ present: true }]);
      expect(await hasVectorSupport()).toBe(true);
      now.mockReturnValue(3_000_000 + 5 * 60_000 - 1);
      expect(await hasVectorSupport()).toBe(true);
      expect(queryRawMock).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it('extensão removida com o processo vivo: reavalia após o TTL positivo e degrada', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(4_000_000);
    try {
      queryRawMock.mockResolvedValue([{ present: true }]);
      expect(await hasVectorSupport()).toBe(true);
      // DROP EXTENSION depois: passado o TTL positivo, detecta de novo sem restart —
      // em vez de seguir tentando cast ::vector num banco sem o tipo até o processo cair.
      now.mockReturnValue(4_000_000 + 5 * 60_000 + 1);
      queryRawMock.mockResolvedValue([{ present: false }]);
      expect(await hasVectorSupport()).toBe(false);
      expect(queryRawMock).toHaveBeenCalledTimes(2);
      expect(warnMock).toHaveBeenCalledTimes(1);
      // Reinstalada: o TTL de ausência também reavalia e volta ao semântico.
      now.mockReturnValue(4_000_000 + 5 * 60_000 + 60_002);
      queryRawMock.mockResolvedValue([{ present: true }]);
      expect(await hasVectorSupport()).toBe(true);
      expect(queryRawMock).toHaveBeenCalledTimes(3);
    } finally {
      now.mockRestore();
    }
  });

  it('reavalia depois de limpar o cache', async () => {
    queryRawMock.mockResolvedValue([{ present: true }]);
    await hasVectorSupport();
    resetVectorSupportCache();
    queryRawMock.mockResolvedValue([{ present: false }]);
    expect(await hasVectorSupport()).toBe(false);
    expect(queryRawMock).toHaveBeenCalledTimes(2);
  });
});

describe('invalidação imediata por erro vetorial', () => {
  it('reconhece perda da extensão só com mensagem nomeando o objeto vetorial', () => {
    // Prisma raw query: code P2010 genérico, SQLSTATE em meta.code e o texto do Postgres
    // em meta.message — é o texto que nomeia o objeto, o código sozinho não prova nada.
    expect(
      isVectorSupportLostError({
        code: 'P2010',
        meta: { code: '42704', message: 'ERROR: type "vector" does not exist' },
      }),
    ).toBe(true);
    expect(isVectorSupportLostError(new Error('type "vector" does not exist'))).toBe(true);
    expect(isVectorSupportLostError(new Error('operator does not exist: text <=> vector'))).toBe(
      true,
    );
    expect(isVectorSupportLostError(new Error('column "vector" does not exist'))).toBe(true);
    // Formas reais das queries da knowledge: coluna qualificada na busca e coluna da
    // relação no INSERT/UPDATE quando o CASCADE derruba a coluna junto com a extensão.
    expect(isVectorSupportLostError(new Error('column c.vector does not exist'))).toBe(true);
    expect(
      isVectorSupportLostError(
        new Error('column "vector" of relation "DocumentChunk" does not exist'),
      ),
    ).toBe(true);
    expect(
      isVectorSupportLostError(
        new Error('wrap', {
          cause: { meta: { code: '42704', message: 'type "vector" does not exist' } },
        }),
      ),
    ).toBe(true);
    // Prisma 7 com driver adapter: SQLSTATE e mensagem dentro de driverAdapterError.cause.
    expect(
      isVectorSupportLostError({
        code: 'P2010',
        meta: {
          driverAdapterError: {
            cause: { code: '42883', message: 'operator does not exist: vector <=> vector' },
          },
        },
      }),
    ).toBe(true);
  });

  it('reconhece mensagem localizada do Postgres nomeando o objeto vetorial', () => {
    // lc_messages pt_BR/es: o Postgres traduz o texto, mas o nome do objeto não muda.
    // Sem isso, banco localizado só degradava no TTL positivo (até 5 min de query condenada).
    for (const message of [
      'ERRO: tipo "vector" não existe',
      'tipo "public"."vector" não existe',
      'operador não existe: text <=> vector',
      'coluna "vector" não existe',
      'coluna c.vector não existe',
      'coluna "vector" da relação "DocumentChunk" não existe',
      'função vector_dims(vector) não existe',
      'tipo «vector» no existe',
      'operador no existe: vector <-> vector',
      'columna «vector» de la relación «DocumentChunk» no existe',
      'función public.vector_norm(vector) no existe',
      'column "c"."vector" does not exist',
    ]) {
      expect(isVectorSupportLostError(new Error(message)), message).toBe(true);
    }
    // Mensagem pode vir só no detail do erro do driver, sem message primária.
    expect(isVectorSupportLostError({ code: '42704', detail: 'tipo "vector" não existe' })).toBe(
      true,
    );
    expect(isVectorSupportLostError('tipo "vector" não existe')).toBe(true);
  });

  it('reconhece mensagem de/fr e locale desconhecido com SQLSTATE nomeando vector', () => {
    // lc_messages de/fr: sem isso, banco nesses locales só degradava no TTL positivo.
    for (const message of [
      'FEHLER: Typ »vector« existiert nicht',
      'Typ »public.vector« existiert nicht',
      'Operator existiert nicht: text <=> vector',
      'Spalte »vector« existiert nicht',
      'Spalte »vector« der Relation »DocumentChunk« existiert nicht',
      'Funktion vector_dims(vector) existiert nicht',
      'ERREUR: le type « vector » n’existe pas',
      "le type « public.vector » n'existe pas",
      "l'opérateur n'existe pas : text <=> vector",
      'la colonne « vector » n’existe pas',
      'la colonne « vector » de la relation « DocumentChunk » n’existe pas',
      'la fonction vector_dims(vector) n’existe pas',
    ]) {
      expect(isVectorSupportLostError(new Error(message)), message).toBe(true);
    }
    // Locale qualquer: SQLSTATE de objeto faltando + mensagem nomeando `vector`
    // (sem depender da tradução de "não existe") também prova a perda.
    expect(isVectorSupportLostError({ code: '42704', message: 'ERROR: ??? "vector" ???' })).toBe(
      true,
    );
    expect(
      isVectorSupportLostError({
        code: 'P2010',
        meta: { code: '42703', message: '??? c.vector ???' },
      }),
    ).toBe(true);
    expect(isVectorSupportLostError({ code: '42883', message: '??? text <=> vector' })).toBe(true);
    expect(isVectorSupportLostError({ code: '42883', message: '??? vector_dims(vector)' })).toBe(
      true,
    );
    // Negativos de/fr e SQLSTATE nomeando outro objeto não são perda.
    expect(isVectorSupportLostError(new Error('Typ »uuid« existiert nicht'))).toBe(false);
    expect(isVectorSupportLostError(new Error('Spalte »content« existiert nicht'))).toBe(false);
    expect(isVectorSupportLostError(new Error("le type « uuid » n'existe pas"))).toBe(false);
    expect(isVectorSupportLostError(new Error('la colonne « content » n’existe pas'))).toBe(false);
    expect(isVectorSupportLostError({ code: '42704', message: '??? "uuid" ???' })).toBe(false);
    expect(isVectorSupportLostError({ code: '42703', message: '??? "vectorCount" ???' })).toBe(
      false,
    );
    expect(isVectorSupportLostError({ code: '42883', message: '??? gen_random_uuid()' })).toBe(
      false,
    );
    expect(isVectorSupportLostError({ code: '57014', message: '??? "vector" ???' })).toBe(false);
  });

  it('reconhece objeto vetorial em campo estruturado mesmo sem mensagem', () => {
    // Driver pode entregar só SQLSTATE + campos do erro (column/dataType), sem texto:
    // o campo nomeia o objeto com a mesma força da mensagem.
    expect(isVectorSupportLostError({ code: '42703', column: 'vector' })).toBe(true);
    expect(isVectorSupportLostError({ code: '42703', column: '"DocumentChunk"."vector"' })).toBe(
      true,
    );
    expect(isVectorSupportLostError({ code: '42704', dataType: 'public.vector' })).toBe(true);
    expect(
      isVectorSupportLostError({
        code: 'P2010',
        meta: { code: '42703', column: 'vector', message: 'x' },
      }),
    ).toBe(true);
    expect(
      isVectorSupportLostError({
        meta: { driverAdapterError: { cause: { code: '42704', dataType: 'vector' } } },
      }),
    ).toBe(true);
  });

  it('SQLSTATE de objeto faltando sem nomear vector é outro objeto, não perda', () => {
    // 42704/42883/42703 também são tipo/função/coluna qualquer faltando nas mesmas queries
    // (gen_random_uuid, outra coluna derrubada): degradar/invalidar aqui esconderia o erro
    // real e, na ingestão, gravaria só texto à toa.
    expect(isVectorSupportLostError({ code: 'P2010', meta: { code: '42704', message: 'x' } })).toBe(
      false,
    );
    expect(isVectorSupportLostError({ meta: { code: '42883' } })).toBe(false);
    expect(
      isVectorSupportLostError({
        meta: { code: '42883', message: 'function gen_random_uuid() does not exist' },
      }),
    ).toBe(false);
    expect(
      isVectorSupportLostError({ meta: { code: '42704', message: 'type "uuid" does not exist' } }),
    ).toBe(false);
    expect(
      isVectorSupportLostError({
        meta: { code: '42703', message: 'column "content" does not exist' },
      }),
    ).toBe(false);
    expect(isVectorSupportLostError(new Error('column "vectorCount" does not exist'))).toBe(false);
    // Localizado de outro objeto também não é perda da extensão.
    expect(isVectorSupportLostError(new Error('tipo "uuid" não existe'))).toBe(false);
    expect(isVectorSupportLostError(new Error('coluna "content" não existe'))).toBe(false);
    expect(isVectorSupportLostError(new Error('função gen_random_uuid() não existe'))).toBe(false);
    expect(isVectorSupportLostError(new Error('operador não existe: text = integer'))).toBe(false);
    expect(isVectorSupportLostError(new Error('tipo "vectorCount" não existe'))).toBe(false);
    // Campo estruturado de outro objeto, ou vector com SQLSTATE que não é de objeto faltando.
    expect(isVectorSupportLostError({ code: '42703', column: 'content' })).toBe(false);
    expect(isVectorSupportLostError({ code: '42703', column: 'vectorCount' })).toBe(false);
    expect(isVectorSupportLostError({ code: '42704', dataType: 'uuid' })).toBe(false);
    expect(isVectorSupportLostError({ code: '57014', column: 'vector' })).toBe(false);
    expect(isVectorSupportLostError({ column: 'vector' })).toBe(false);
    expect(isVectorSupportLostError(new Error('banco fora do ar'))).toBe(false);
    expect(isVectorSupportLostError({ code: '57014' })).toBe(false);
    expect(isVectorSupportLostError(null)).toBe(false);
    expect(isVectorSupportLostError(undefined)).toBe(false);
  });

  it('erro vetorial invalida o true memorizado sem esperar o TTL positivo', async () => {
    queryRawMock.mockResolvedValue([{ present: true }]);
    expect(await hasVectorSupport()).toBe(true);
    expect(
      noteVectorSupportLost({
        code: 'P2010',
        meta: { code: '42704', message: 'type "vector" does not exist' },
      }),
    ).toBe(true);
    // Próxima chamada reavalia já (extensão removida) em vez de repetir query condenada.
    queryRawMock.mockResolvedValue([{ present: false }]);
    expect(await hasVectorSupport()).toBe(false);
    expect(queryRawMock).toHaveBeenCalledTimes(2);
  });

  it('erro transitório não invalida o suporte memorizado', async () => {
    queryRawMock.mockResolvedValue([{ present: true }]);
    expect(await hasVectorSupport()).toBe(true);
    expect(noteVectorSupportLost(new Error('connection reset'))).toBe(false);
    expect(await hasVectorSupport()).toBe(true);
    expect(queryRawMock).toHaveBeenCalledTimes(1);
  });
});

describe('GATE: consumidor vetorial futuro sem invalidação', () => {
  it('reprova SQL vetorial sem noteVectorSupportLost no catch', () => {
    // Sem interceptação no Prisma, consumidor novo que esquece o catch só degrada
    // no TTL positivo (até 5 min de query/embedding condenados). O gate é estático.
    for (const source of [
      'await tx.$queryRaw`SELECT ${embedding}::vector`',
      'await tx.$queryRaw`SELECT ${embedding}::public.vector`',
      'await tx.$executeRaw`UPDATE t SET e = CAST($1 AS vector)`',
      'await tx.$queryRaw`SELECT * FROM t ORDER BY embedding <-> $1`',
      'await pool.query("SELECT vector_dims(embedding) FROM t")',
      // Só checar antes não invalida o true memorizado quando a extensão some.
      "import { hasVectorSupport } from './vector-support.js';\n" +
        'if (await hasVectorSupport()) await tx.$queryRaw`SELECT ${e}::vector`;',
      // Import/comentário citando a função não é fiação.
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
        '// noteVectorSupportLost(err) no catch\n' +
        'await tx.$queryRaw`SELECT ${e}::vector`;',
    ]) {
      expect(findUnguardedVectorSql(source), source).not.toEqual([]);
    }
  });

  it('aceita consumidor fiado (direto, alias ou namespace) e texto sem SQL vetorial', () => {
    for (const source of [
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { noteVectorSupportLost(err); }',
      "import { noteVectorSupportLost as noteLost } from '../knowledge/vector-support.js';\n" +
        'try { await tx.$queryRaw`SELECT * FROM t ORDER BY embedding <=> $1`; } catch (err) { noteLost(err); }',
      "import * as vectorSupport from './vector-support.js';\n" +
        'try { await pool.query("SELECT vector_norm(e) FROM t"); } catch (err) { vectorSupport.noteVectorSupportLost(err); }',
      // Comentário e string de UI com <-> não são query vetorial.
      '// cast ::vector explicado\nconst label = "input <-> close button";',
      'await tx.$queryRaw`SELECT * FROM t WHERE id = ${id}`;',
    ]) {
      expect(findUnguardedVectorSql(source), source).toEqual([]);
    }
  });

  it('reprova SQL vetorial montado dinamicamente sem invalidação', () => {
    // Tipo/operador/função vindos de variável, constante dobrável ou
    // concatenação não podem furar o gate só por não serem literais no SQL.
    for (const source of [
      "const type = 'vector';\nawait tx.$queryRaw`SELECT ${e}::${type}`;",
      "const type = 'vec' + 'tor';\nawait tx.$queryRaw`SELECT CAST(${e} AS ${type})`;",
      "const cfg = { type: 'halfvec' };\nawait tx.$queryRaw`SELECT ${e}::${cfg.type}`;",
      "const types = ['sparsevec'];\nawait tx.$queryRaw`SELECT ${e}::${types[0]}`;",
      'await tx.$queryRaw`SELECT ${e}::${vectorType}`;',
      'await tx.$queryRaw`SELECT CAST(${e} AS ${typeName})`;',
      'await tx.$queryRaw`SELECT * FROM t ORDER BY embedding ${operator} $1`;',
      'await tx.$queryRaw`SELECT ${fn}(embedding) FROM t`;',
      "await tx.$queryRawUnsafe('SELECT $1::' + type);",
      "await tx.$queryRawUnsafe('SELECT CAST($1 AS ' + type + ')');",
      "await tx.$queryRawUnsafe('SELECT * FROM t ORDER BY embedding ' + operator + ' $1');",
      "await tx.$queryRawUnsafe('SELECT ' + fn + '(embedding) FROM t');",
      'await tx.$queryRaw`SELECT ${e}::${Prisma.raw(type)}`;',
      'await tx.$queryRaw`SELECT * FROM t ORDER BY embedding ${Prisma.raw(operator)} $1`;',
      "await tx.$queryRaw`SELECT ${e}::${'vec'}tor`;",
    ]) {
      expect(findUnguardedVectorSql(source), source).not.toEqual([]);
    }
  });

  it('reprova SQL vetorial ofuscado (join/fromCharCode/encode) sem invalidação', () => {
    // Montar o SQL inteiro (ou o tipo/operador) por join/fromCharCode/base64
    // não pode furar o gate só por não haver literal vetorial no arquivo.
    for (const source of [
      "const type = ['vec', 'tor'].join('');\nawait tx.$queryRaw`SELECT ${e}::${type}`;",
      "const parts = ['vec', 'tor'];\nconst type = parts.join('');\nawait tx.$queryRaw`SELECT ${e}::${type}`;",
      "const sql = ['SELECT $1::', 'vec', 'tor'].join('');\nawait tx.$queryRawUnsafe(sql);",
      "await tx.$queryRawUnsafe(['SELECT * FROM t ORDER BY embedding ', '<', '=', '> $1'].join(''));",
      'const type = String.fromCharCode(118, 101, 99, 116, 111, 114);\nawait tx.$queryRaw`SELECT ${e}::${type}`;',
      'const sql = String.fromCharCode(83, 69, 76, 69, 67, 84, 32, 36, 49, 58, 58, 118, 101, 99, 116, 111, 114);\nawait pool.query(sql);',
      "const type = Buffer.from('dmVjdG9y', 'base64').toString();\nawait tx.$queryRaw`SELECT ${e}::${type}`;",
      "const sql = atob('U0VMRUNUICQxOjp2ZWN0b3I=');\nawait tx.$queryRawUnsafe(sql);",
      "const type = 'rotcev'.split('').reverse().join('');\nawait tx.$queryRaw`SELECT ${e}::${type}`;",
      "const fn = ['vector', '_dims'].join('');\nawait pool.query('SELECT ' + fn + '(embedding) FROM t');",
    ]) {
      expect(findUnguardedVectorSql(source), source).not.toEqual([]);
    }
    // Ofuscado resolvível não vetorial e fiado passam.
    for (const source of [
      "const type = ['in', 't'].join('');\nawait tx.$queryRaw`SELECT ${id}::${type}`;",
      "const sql = ['SELECT * FROM t WHERE id = ', '$1'].join('');\nawait tx.$queryRawUnsafe(sql);",
      "const label = ['a', 'b'].join('-');",
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
        "const sql = ['SELECT $1::', 'vec', 'tor'].join('');\n" +
        'try { await tx.$queryRawUnsafe(sql); } catch (err) { noteVectorSupportLost(err); }',
    ]) {
      expect(findUnguardedVectorSql(source), source).toEqual([]);
    }
  });

  it('aceita wrapper de invalidação em outro arquivo só com prova no módulo', () => {
    // Wrapper importado não pode furar nem ser barrado às cegas: o gate segue
    // o import (resolver) e só aceita se o corpo exportado invalida de fato,
    // direto ou via outro wrapper/re-export. Sem resolver, segue reprovando.
    const modules: Record<string, string> = {
      './vector-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export function guardVectorError(err: unknown): void { noteVectorSupportLost(err); }',
      './exec-guard.js':
        "import { noteVectorSupportLost as noteLost } from './vector-support.js';\n" +
        'export async function withVectorGuard<T>(fn: () => Promise<T>): Promise<T> {\n' +
        '  try { return await fn(); } catch (err) { noteLost(err); throw err; }\n}',
      './reexport.js': "export { guardVectorError as guard } from './vector-guard.js';",
      './chain.js':
        "import { guardVectorError } from './vector-guard.js';\n" +
        'export const guard = (err: unknown) => guardVectorError(err);',
      './log-only.js':
        'export function guardVectorError(err: unknown): void { console.error(err); }',
      './cycle-a.js':
        "import { guardB } from './cycle-b.js';\n" +
        'export function guardA(err: unknown): void { guardB(err); }',
      './cycle-b.js':
        "import { guardA } from './cycle-a.js';\n" +
        'export function guardB(err: unknown): void { guardA(err); }',
    };
    const resolve = (specifier: string) => modules[specifier] ?? null;
    for (const source of [
      "import { guardVectorError } from './vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guardVectorError as guard } from './vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import * as vectorGuard from './vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { vectorGuard.guardVectorError(err); }',
      "import { withVectorGuard } from './exec-guard.js';\n" +
        'await withVectorGuard(() => tx.$queryRaw`SELECT ${e}::vector`);',
      "import { guard } from './reexport.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { guard } from './chain.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Wrapper que só loga não invalida.
      "import { guardVectorError } from './log-only.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      // Import sem chamada não é fiação.
      "import { guardVectorError } from './vector-guard.js';\n" +
        'await tx.$queryRaw`SELECT ${e}::vector`;',
      // Ciclo de wrappers sem invalidação no fim não prova nada.
      "import { guardA } from './cycle-a.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardA(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
    // Sem resolver o gate não enxerga o outro arquivo: reprova para fiação visível.
    expect(
      findUnguardedVectorSql(
        "import { guardVectorError } from './vector-guard.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      ),
    ).not.toEqual([]);
  });

  it('aceita wrapper com template literal type na assinatura só com prova no corpo', () => {
    // Template literal type é tipo apagado em runtime: em genérico,
    // parâmetro, retorno ou anotação do wrapper ele não pode esconder o
    // corpo da extração (o `{` de `${string}` não é o corpo, `>`/`;`/`=`
    // dentro do template não fecham genérico nem anotação). Interpolação
    // com expressão/vazia não é tipo e reprova, igual a wrapper que só loga.
    const imp = "import { noteVectorSupportLost } from './vector-support.js';\n";
    const body = '{ noteVectorSupportLost(err); }';
    const logBody = '{ console.error(err); }';
    const consumer =
      "import { guard } from './m.js';\n" +
      'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }';
    const positives: [string, string][] = [
      [
        consumer,
        'export function guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body,
      ],
      [consumer, 'export function guard(err: unknown, mode: `get-${string}`): void ' + body],
      [
        consumer,
        'export function guard(err: unknown): Record<`r-${string}`, unknown> { noteVectorSupportLost(err); return {}; }',
      ],
      [
        consumer,
        'export function guard<T extends Record<`outer-${`inner-${string}`}`, unknown>>(err: unknown): void ' +
          body,
      ],
      [
        consumer,
        'export function guard<T extends Record<`a>b;c=d,${string}`, unknown>>(err: unknown): void ' +
          body,
      ],
      [
        consumer,
        'export async function guard<T extends Record<`get-${string}`, unknown>>(err: unknown): Promise<void> ' +
          body,
      ],
      [
        consumer,
        'export function guard(err: unknown, mode: `a-${string}`): void;\n' +
          'export function guard(err: unknown): void ' +
          body,
      ],
      [
        consumer,
        'function guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body +
          '\nexport { guard };',
      ],
      [
        "import guard from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
        'function guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body +
          '\nexport default guard;',
      ],
      [
        "import guard from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
        'export default function <T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body,
      ],
      [
        consumer,
        'export const guard = <T extends Record<`get-${string}`, unknown>>(err: unknown): void => ' +
          body +
          ';',
      ],
      [
        consumer,
        'export const guard: (err: unknown, mode: `get-${string}`) => void = (err) => ' +
          body +
          ';',
      ],
      [
        consumer,
        'export const guard: <T extends Record<`get-${string}`, unknown>>(err: unknown) => void = (err) => ' +
          body +
          ';',
      ],
      [
        consumer,
        'export const guard = function <T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body +
          ';',
      ],
      [
        "import { guards } from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
        'export const guards = { guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body +
          ' };',
      ],
      [
        "import { VectorGuard } from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
        'export class VectorGuard { guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
          body +
          ' }',
      ],
      [
        "import { VectorGuard } from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
        'export class VectorGuard { guard = <T extends Record<`get-${string}`, unknown>>(err: unknown): void => ' +
          body +
          '; }',
      ],
    ];
    for (const [source, module] of positives) {
      const resolve = (specifier: string) => (specifier === './m.js' ? imp + module : null);
      expect(findUnguardedVectorSql(source, resolve), module).toEqual([]);
    }
    const negatives = [
      'export function guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
        logBody,
      'export function guard<T extends Record<`x-${register()}`, unknown>>(err: unknown): void ' +
        body,
      'export function guard<T extends Record<`x-${}`, unknown>>(err: unknown): void ' + body,
      'export function guard(err: unknown, mode: `x-${register()}`): void ' + body,
      'export function guard(err: unknown): Record<`x-${register()}`, unknown> { noteVectorSupportLost(err); return {}; }',
      'export const guard = <T extends Record<`get-${string}`, unknown>>(err: unknown): void => ' +
        logBody +
        ';',
      'export const guard: (err: unknown, mode: `get-${string}`) => void = (err) => ' +
        logBody +
        ';',
      'export function guard(err: unknown, mode: `a-${string}`): void;\n' +
        'export function guard(err: unknown): void ' +
        logBody,
      'export function guard<T extends Record<`x-${string}, unknown>>(err: unknown): void ' + body,
    ];
    for (const module of negatives) {
      const resolve = (specifier: string) => (specifier === './m.js' ? imp + module : null);
      expect(findUnguardedVectorSql(consumer, resolve), module).not.toEqual([]);
    }
    const methodLog =
      imp +
      'export class VectorGuard { guard<T extends Record<`get-${string}`, unknown>>(err: unknown): void ' +
      logBody +
      ' }';
    expect(
      findUnguardedVectorSql(
        "import { VectorGuard } from './m.js';\n" +
          'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
        (specifier: string) => (specifier === './m.js' ? methodLog : null),
      ),
    ).not.toEqual([]);
  });

  it('aceita wrapper via barrel e alias de path só com prova no módulo', () => {
    // Barrel (index re-exportando, inclusive `export * as ns`) e alias `@/...`
    // são o caminho normal de import no repo; sem prova no corpo, reprova igual.
    const modules: Record<string, string> = {
      './vector-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export function guardVectorError(err: unknown): void { noteVectorSupportLost(err); }',
      './guards/index.js': "export * from '../vector-guard.js';",
      './barrel-ns.js': "export * as guards from './vector-guard.js';",
      '@/features/knowledge/vector-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export function guardVectorError(err: unknown): void { noteVectorSupportLost(err); }',
      '@/features/knowledge/index.js': "export { guardVectorError } from './vector-guard.js';",
      './log-only.js':
        'export function guardVectorError(err: unknown): void { console.error(err); }',
      './barrel-log.js': "export * as guards from './log-only.js';",
      '@/features/knowledge/log-only.js':
        'export function guardVectorError(err: unknown): void { console.error(err); }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') || id.startsWith('@') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      "import { guardVectorError } from './guards/index.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guards } from './barrel-ns.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guardVectorError(err); }',
      "import { guardVectorError } from '@/features/knowledge/vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guardVectorError as guard } from '@/features/knowledge/index.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Barrel namespace para wrapper que só loga não invalida.
      "import { guards } from './barrel-log.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guardVectorError(err); }',
      // Alias para wrapper que só loga não invalida.
      "import { guardVectorError } from '@/features/knowledge/log-only.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita wrapper via alias além de @/ só com prova no módulo', () => {
    // Alias de tsconfig paths além de `@/` (`~/`, `#imports`, pacote interno
    // mapeado) é o mesmo caminho de import; sem prova no corpo, reprova igual.
    // Bare specifier sem alias mapeado segue sem prova (null), nunca aceito
    // pelo nome.
    const guard =
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
      'export function guardVectorError(err: unknown): void { noteVectorSupportLost(err); }';
    const sources = new Map<string, string>([
      ['features/knowledge/vector-guard.ts', guard],
      [
        'features/knowledge/log-only.ts',
        'export function guardVectorError(err: unknown): void { console.error(err); }',
      ],
      ['features/knowledge/guards/index.ts', "export * from '../vector-guard.js';"],
    ]);
    const resolverFor = createVectorSqlModuleResolver(sources, {
      '@/*': '*',
      '~/*': '*',
      '#guards/*': 'features/knowledge/*',
      '@birthub/guards': 'features/knowledge/guards/index.ts',
    });
    const resolve = resolverFor('features/knowledge/consumer.ts');
    for (const source of [
      "import { guardVectorError } from '~/features/knowledge/vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guardVectorError } from '#guards/vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guardVectorError } from '@birthub/guards';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      "import { guardVectorError } from '@/features/knowledge/vector-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Alias para wrapper que só loga não invalida.
      "import { guardVectorError } from '~/features/knowledge/log-only.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
      // Bare specifier sem alias mapeado não é prova pelo nome.
      "import { guardVectorError } from 'vector-guard-lib';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guardVectorError(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita método de classe instanciada só com prova no corpo da classe exportada', () => {
    // Instância de classe importada é wrapper comum; sem seguir `new` até o
    // método da classe exportada, consumidor fiado reprovava às cegas — e
    // método homônimo de outra classe no módulo não pode virar prova.
    const modules: Record<string, string> = {
      './class-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}',
      './default-class-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export default class VectorGuard {\n' +
        '  handle = (err: unknown): void => { noteVectorSupportLost(err); };\n}',
      './inherited-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class BaseGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export class VectorGuard extends BaseGuard {}',
      './barrel-class.js': "export { VectorGuard } from './class-guard.js';",
      './barrel-ns-class.js': "export * as guards from './class-guard.js';",
      './static-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export class VectorGuard {\n' +
        '  static guard(err: unknown): void { noteVectorSupportLost(err); }\n}',
      './object-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n};',
      './object-class-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export const guards = { VectorGuard };',
      './object-log-class.js':
        'class LogGuard { guard(err: unknown): void { console.error(err); } }\n' +
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export const guards = { VectorGuard: LogGuard };',
      './log-class.js':
        'export class VectorGuard { guard(err: unknown): void { console.error(err); } }\n' +
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class OtherGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      "import { VectorGuard } from './class-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { VectorGuard as VG } from './class-guard.js';\n" +
        'const guard = new VG();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
      "import VectorGuard from './default-class-guard.js';\n" +
        'const guard = new VectorGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.handle(err); }',
      "import * as guards from './class-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new guards.VectorGuard().guard(err); }',
      "import { VectorGuard } from './inherited-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { VectorGuard } from './barrel-class.js';\n" +
        'const guard = new VectorGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
      "import { guards } from './barrel-ns-class.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new guards.VectorGuard().guard(err); }',
      "import { VectorGuard } from './static-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { VectorGuard.guard(err); }',
      "import { guards } from './object-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
      "import { guards } from './object-class-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new guards.VectorGuard().guard(err); }',
      // Wrapper local delegando para instância em const do próprio arquivo.
      "import { VectorGuard } from './class-guard.js';\n" +
        'const guard = new VectorGuard();\n' +
        'function wrap(err: unknown): void { guard.guard(err); }\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { wrap(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Método que só loga, mesmo com homônimo invalidando em outra classe.
      "import { VectorGuard } from './log-class.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      // Instância criada mas método chamado é o que só loga.
      "import { VectorGuard } from './class-guard.js';\n" +
        'const guard = new VectorGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.log(err); }',
      // Variável reatribuível não prova a instância no catch.
      "import { VectorGuard } from './class-guard.js';\n" +
        'let guard = new VectorGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
      // Classe dentro de objeto é a do alias, não homônima solta no módulo.
      "import { guards } from './object-log-class.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new guards.VectorGuard().guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita factory/getter só com prova no retorno exportado', () => {
    // Instância vinda de factory/getter é wrapper comum; sem seguir o retorno
    // até a classe/objeto/função que invalida, consumidor fiado reprovava às
    // cegas — e factory/getter que só loga não pode virar prova pelo nome.
    const modules: Record<string, string> = {
      './factory-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        'export const makeObjectGuard = () => ({\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n});\n' +
        'export const makeHandler = () => (err: unknown): void => { noteVectorSupportLost(err); };\n' +
        'export const current = new VectorGuard();\n' +
        'export const guards = {\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n' +
        '};\n' +
        'export class GuardFactory {\n' +
        '  static create(): VectorGuard { return new VectorGuard(); }\n' +
        '  static get current(): VectorGuard { return new VectorGuard(); }\n}',
      './log-factory.js':
        'class LogGuard { guard(err: unknown): void { console.error(err); } }\n' +
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export function makeGuard(): LogGuard { return new LogGuard(); }\n' +
        'export const guards = {\n' +
        '  make(): LogGuard { return new LogGuard(); },\n' +
        '  get current(): LogGuard { return new LogGuard(); },\n' +
        '};',
      './barrel-ns-factory.js': "export * as guards from './factory-guard.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      "import { makeGuard } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard().guard(err); }',
      "import { makeGuard } from './factory-guard.js';\n" +
        'const guard = makeGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
      "import { makeObjectGuard } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeObjectGuard().guard(err); }',
      "import { makeHandler } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeHandler()(err); }',
      "import * as factory from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { factory.makeGuard().guard(err); }',
      "import { current } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { current.guard(err); }',
      "import * as factory from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { factory.current.guard(err); }',
      "import { guards } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.make().guard(err); }',
      "import { guards } from './factory-guard.js';\n" +
        'const guard = guards.current;\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
      "import { GuardFactory } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { GuardFactory.create().guard(err); }',
      "import { GuardFactory } from './factory-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { GuardFactory.current.guard(err); }',
      "import { guards } from './barrel-ns-factory.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.makeGuard().guard(err); }',
      // Wrapper local delegando para factory importada.
      "import { makeGuard } from './factory-guard.js';\n" +
        'function wrap(err: unknown): void { makeGuard().guard(err); }\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { wrap(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Factory que só loga, mesmo com classe homônima invalidando no módulo.
      "import { makeGuard } from './log-factory.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard().guard(err); }',
      "import { guards } from './log-factory.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.make().guard(err); }',
      "import { guards } from './log-factory.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.current.guard(err); }',
      // Variável reatribuível não prova a instância da factory no catch.
      "import { makeGuard } from './factory-guard.js';\n" +
        'let guard = makeGuard();\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard.guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita método computado/quoted só com chave provada no arquivo', () => {
    // Nome computado/quoted é wrapper comum (`'guard'() {}`, `['guard']() {}`,
    // `guard['guard'](err)`, `guard[METHOD](err)`); sem normalizar a chave
    // provada, consumidor fiado reprovava às cegas — e chave dinâmica sem
    // prova, ou método computado que só loga, não pode virar prova.
    const modules: Record<string, string> = {
      './quoted-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export class VectorGuard {\n' +
        "  'guard'(err: unknown): void { noteVectorSupportLost(err); }\n" +
        '  ["log"](err: unknown): void { console.error(err); }\n' +
        "  static 'make'(): VectorGuard { return new VectorGuard(); }\n" +
        '  static get ["current"](): VectorGuard { return new VectorGuard(); }\n}\n' +
        'export const guards = {\n' +
        "  'guard'(err: unknown): void { noteVectorSupportLost(err); },\n" +
        '  ["make"](): VectorGuard { return new VectorGuard(); },\n' +
        "  get 'current'(): VectorGuard { return new VectorGuard(); },\n};\n" +
        'export function makeGuard(): VectorGuard { return new VectorGuard(); }',
      './computed-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        "const METHOD = 'guard';\n" +
        "const KEYS = { make: 'make', current: 'current' };\n" +
        'export class VectorGuard {\n' +
        '  [METHOD](err: unknown): void { noteVectorSupportLost(err); }\n}\n' +
        'export const guards = {\n' +
        '  [METHOD](err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  [KEYS.make](): VectorGuard { return new VectorGuard(); },\n' +
        '  get [KEYS.current](): VectorGuard { return new VectorGuard(); },\n};',
      './arrow-quoted.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export class VectorGuard {\n' +
        "  'guard' = (err: unknown): void => { noteVectorSupportLost(err); };\n}\n" +
        'export const guards = {\n' +
        '  "guard": (err: unknown): void => { noteVectorSupportLost(err); },\n};',
      './log-computed.js':
        'export class VectorGuard {\n' +
        "  'guard'(err: unknown): void { console.error(err); }\n}\n" +
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class OtherGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'export const guards = {\n' +
        '  ["guard"](err: unknown): void { console.error(err); },\n};',
      './unknown-computed.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'declare const METHOD: string;\n' +
        'export class VectorGuard {\n' +
        '  [METHOD](err: unknown): void { noteVectorSupportLost(err); }\n}',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      // Definição quoted/computada provada, chamada plana.
      "import { VectorGuard } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { guards } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
      "import { guards } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.make().guard(err); }',
      "import { guards } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.current.guard(err); }',
      "import { VectorGuard } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { VectorGuard.make().guard(err); }',
      "import { VectorGuard } from './quoted-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { VectorGuard.current.guard(err); }',
      "import { VectorGuard } from './computed-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { guards } from './computed-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.make().guard(err); }',
      "import { guards } from './computed-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.current.guard(err); }',
      "import { VectorGuard } from './arrow-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { guards } from './arrow-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
      // Chamada por bracket literal/constante provada no consumidor.
      "import { guards } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards['guard'](err); }",
      "import { guards } from './quoted-guard.js';\n" +
        "const METHOD = 'guard';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards[METHOD](err); }',
      "import { makeGuard } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard()['guard'](err); }",
      "import { guards } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards['make']().guard(err); }",
      "import { guards } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards['current'].guard(err); }",
      "import { VectorGuard } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard()['guard'](err); }",
      "import * as guards from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards['makeGuard']().guard(err); }",
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Método computado/quoted que só loga, mesmo com homônimo invalidando.
      "import { VectorGuard } from './log-computed.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { guards } from './log-computed.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards['guard'](err); }",
      // Definição computada sem chave provada no módulo não é prova.
      "import { VectorGuard } from './unknown-computed.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      // Chamada por chave dinâmica sem prova não é prova pelo nome.
      "import { guards } from './quoted-guard.js';\n" +
        'declare const METHOD: string;\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards[METHOD](err); }',
      "import { guards } from './quoted-guard.js';\n" +
        "let METHOD = 'guard';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards[METHOD](err); }',
      // Bracket/constante para método que só loga.
      "import { VectorGuard } from './quoted-guard.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard()['log'](err); }",
      "import { guards } from './quoted-guard.js';\n" +
        "const METHOD = 'log';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards[METHOD](err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita chave const/computada não-literal só com valor provado no arquivo', () => {
    // Chave montada por expressão `const` (array/objeto, segundo declarador,
    // parênteses/assert, condicional de condição provada, join) nomeia o
    // mesmo método que o literal; sem avaliar a expressão, consumidor fiado
    // reprovava às cegas — e expressão com parte dinâmica, `let`, container
    // mutado ou valor que só loga não pode virar prova.
    const modules: Record<string, string> = {
      './computed-expr-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        "const PART = 'gu';\n" +
        'const METHOD = `${PART}ard`;\n' +
        "const KEYS = ['make', 'current', 'makeGen'];\n" +
        'export class VectorGuard {\n' +
        '  [METHOD](err: unknown): void { noteVectorSupportLost(err); }\n}\\n' +
        'export const guards = {\n' +
        '  [METHOD](err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  [KEYS[0]](): VectorGuard { return new VectorGuard(); },\n' +
        '  get [KEYS[1]](): VectorGuard { return new VectorGuard(); },\n' +
        '  *[KEYS[2]](): Generator<VectorGuard> { yield new VectorGuard(); },\n};',
      './computed-expr-log.js':
        "const METHOD = 'gu' + 'ard';\n" +
        'export class VectorGuard {\n' +
        '  [METHOD](err: unknown): void { console.error(err); }\n}\\n' +
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class OtherGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }',
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Definição computada por expressão provada no módulo de origem.
      "import { VectorGuard } from './computed-expr-guard.js';\n" +
        `${sql}new VectorGuard().guard(err); }`,
      "import { guards } from './computed-expr-guard.js';\n" + `${sql}guards.make().guard(err); }`,
      "import { guards } from './computed-expr-guard.js';\n" + `${sql}guards.current.guard(err); }`,
      // Acesso no consumidor: array/objeto, segundo declarador, assert,
      // condicional provado, join e chave inline não-literal.
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = ['log', 'guard'];\n" +
        `${sql}guards[KEYS[1]](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = ['log', 'guard'];\nconst INDEX = 1;\n" +
        `${sql}guards[KEYS[INDEX]](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = { guard: 'gu' + 'ard' };\n" +
        `${sql}guards[KEYS.guard](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const seed = 1, METHOD = 'gu' + 'ard';\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const METHOD = ('guard' as const);\n" +
        `${sql}guards[(METHOD)](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const METHOD = false ? 'log' : 'guard';\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const METHOD = ['gu', 'ard'].join('');\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        `${sql}guards[['gu', 'ard'].join('')](err); }`,
      // Desestruturação/rest com chave não-literal de nome exato.
      "import * as ns from './quoted-export.js';\n" +
        "const KEYS = ['vector-guard'];\nconst { [KEYS[0]]: fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const KEYS = ['log-guard'];\nconst { [KEYS[0]]: picked, ...rest } = ns;\n" +
        `${sql}rest['vector-guard'](err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Definição computada que só loga, mesmo com homônimo invalidando.
      "import { VectorGuard } from './computed-expr-log.js';\n" +
        `${sql}new VectorGuard().guard(err); }`,
      // Parte dinâmica, `let`, índice desconhecido e valor que só loga.
      "import { guards } from './computed-expr-guard.js';\n" +
        "declare const PART: string;\nconst METHOD = PART + 'ard';\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "let METHOD = 'gu' + 'ard';\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = ['guard'];\ndeclare const INDEX: number;\n" +
        `${sql}guards[KEYS[INDEX]](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const METHOD = true ? 'log' : 'guard';\n" +
        `${sql}guards[METHOD](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "declare const flag: boolean;\nconst METHOD = flag ? 'guard' : 'log';\n" +
        `${sql}guards[METHOD](err); }`,
      // Container mutado depois da declaração não nomeia mais a chave.
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = { guard: 'guard' };\nKEYS.guard = 'log';\n" +
        `${sql}guards[KEYS.guard](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = ['guard'];\nKEYS[0] = 'log';\n" +
        `${sql}guards[KEYS[0]](err); }`,
      "import { guards } from './computed-expr-guard.js';\n" +
        "const KEYS = ['guard'];\nKEYS.splice(0, 1, 'log');\n" +
        `${sql}guards[KEYS[0]](err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita import/export quoted só com nome exato e corpo provado', () => {
    // ModuleExportName quoted (`'vector-guard' as guard`) é wrapper comum de
    // pacote/barrel; sem parsear o nome exato, consumidor fiado reprovava às
    // cegas — e nome quoted que só loga, ou nome diferente do exportado, não
    // pode virar prova pelo homônimo.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard { guard(err: unknown): void { noteVectorSupportLost(err); } }\n' +
        'const guards = { guard(err: unknown): void { noteVectorSupportLost(err); } };\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', VectorGuard as 'guard-class', guards as 'guard-object', makeGuard as 'make-guard' };",
      './barrel-quoted.js':
        "export { 'vector-guard' as 'vg', 'log-guard' as 'lg', 'guard-class' as VectorGuard, 'make-guard' as 'make' } from './quoted-export.js';\n" +
        "export * as 'ns-guards' from './quoted-export.js';",
      './default-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export default function guard(err: unknown): void { noteVectorSupportLost(err); }',
      './other-name.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        "export { guard as 'other-guard' };",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      // Import quoted direto, classe/objeto/factory exportados quoted.
      "import { 'vector-guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'guard-class' as VectorGuard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { 'guard-object' as guards } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
      "import { 'make-guard' as makeGuard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard().guard(err); }',
      // Re-export quoted nos dois lados e namespace re-exportado quoted.
      "import { 'vg' as guard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { VectorGuard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { 'make' as makeGuard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard().guard(err); }',
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ns['vector-guard'](err); }",
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ns['make-guard']().guard(err); }",
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new ns['guard-class']().guard(err); }",
      // Default e invalidação direta via nome quoted.
      "import { 'default' as guard } from './default-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'noteVectorSupportLost' as note } from './vector-support.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { note(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Nome quoted que só loga, direto e via barrel.
      "import { 'log-guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'lg' as guard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      // Nome quoted diferente do exportado não é prova pelo homônimo local.
      "import { 'vector-guard' as guard } from './other-name.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      // Import quoted sem chamada não é prova.
      "import { 'vector-guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { console.error(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita escape em nome quoted só quando decodifica o nome exato provado', () => {
    // ModuleExportName é string literal: `'vector\u002dguard'` nomeia o
    // mesmo export que `'vector-guard'`. Sem decodificar o escape, consumidor
    // fiado reprovava às cegas; escape inválido, octal (inválido em módulo),
    // nome decodificado diferente ou corpo que só loga não viram prova.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        "class VectorGuard { 'gu\\u0061rd'(err: unknown): void { noteVectorSupportLost(err); } }\n" +
        "const guards = { ['gu\\x61rd'](err: unknown): void { noteVectorSupportLost(err); } };\n" +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', VectorGuard as 'guard-class', guards as 'guard-object', makeGuard as 'make-guard', guard as 'vector\\'guard', guard as 'vector,guard' };",
      './barrel-quoted.js':
        "export { 'vector\\u002dguard' as 'v\\x67', 'log\\u002dguard' as 'l\\x67' } from './quoted-export.js';\n" +
        "export * as 'ns\\u002dguards' from './quoted-export.js';",
      './default-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export default function guard(err: unknown): void { noteVectorSupportLost(err); }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    for (const source of [
      // Unicode, hex, code point e escape identidade decodificam o mesmo nome.
      "import { 'vector\\u002dguard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      'import { "vector\\x2dguard" as guard } from \'./quoted-export.js\';\n' +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'vector\\u{2d}guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'vector\\-guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      // Classe/objeto/factory exportados quoted, importados com escape; o
      // método da classe/objeto também é definido com chave escapada.
      "import { 'guard\\u002dclass' as VectorGuard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new VectorGuard().guard(err); }',
      "import { 'guard\\u002dobject' as guards } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards.guard(err); }',
      "import { 'make\\u002dguard' as makeGuard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { makeGuard().guard(err); }',
      // Re-export e namespace re-exportado com escape nos dois lados; membro
      // bracket escapado resolve pelo nome decodificado exato.
      "import { 'vg' as guard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ns['vector\\u002dguard'](err); }",
      "import { 'ns\\u002dguards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ns['make\\x2dguard']().guard(err); }",
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { new ns['guard\\u002dclass']().guard(err); }",
      // Default, invalidação direta e chave const escapada.
      "import { 'def\\u0061ult' as guard } from './default-guard.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'noteVectorSupport\\u004cost' as note } from './vector-support.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { note(err); }',
      "import { 'guard-object' as guards } from './quoted-export.js';\n" +
        "const METHOD = 'gu\\u{61}rd';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guards[METHOD](err); }',
      // Aspa e vírgula dentro do nome: forma escapada e forma decodificada
      // nomeiam o mesmo export.
      "import { 'vector\\u0027guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'vector\\u002cguard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Escape que decodifica para o corpo que só loga, direto e via barrel.
      "import { 'log\\u002dguard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'lg' as guard } from './barrel-quoted.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      // Nome decodificado diferente do exportado não é prova pelo homônimo.
      "import { 'vector\\u002dguards' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      // Escape inválido ou octal não resolve nome algum.
      "import { 'vector\\u00zzguard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { 'vector\\x2gguard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
      "import { '\\166ector-guard' as guard } from './quoted-export.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { guard(err); }',
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita const derivada de bracket quoted só com nome exato e corpo provado', () => {
    // `const fn = ns['vector-guard']` é a mesma fiação que chamar o bracket
    // direto; sem seguir a const derivada, consumidor fiado reprovava às
    // cegas — e const derivada do nome que só loga, `let`, chave dinâmica ou
    // nome diferente do exportado não pode virar prova pelo homônimo.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'class LogGuard { guard(err: unknown): void { console.error(err); } }\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        'function makeLog(): LogGuard { return new LogGuard(); }\n' +
        'const makeHandler = () => (err: unknown): void => { noteVectorSupportLost(err); };\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', VectorGuard as 'guard-class', LogGuard as 'log-class', guards as 'guard-object', makeGuard as 'make-guard', makeLog as 'make-log', makeHandler as 'make-handler' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
      './default-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export default function guard(err: unknown): void { noteVectorSupportLost(err); }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Função derivada do bracket, inclusive escape e namespace direto.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector-guard'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector\\u002dguard'];\n" +
        `${sql}fn(err); }`,
      "import * as ns from './quoted-export.js';\n" +
        "const fn = ns['vector-guard'];\n" +
        `${sql}fn(err); }`,
      // Factory derivada: alias chamado, retorno em const e handler.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const make = ns['make-guard'];\n" +
        `${sql}make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guard = ns['make-guard']();\n" +
        `${sql}guard.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const handler = ns['make-handler']();\n" +
        `${sql}handler(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const makeHandler = ns['make-handler'];\n" +
        `${sql}makeHandler()(err); }`,
      // Objeto/classe derivados e instância em const via bracket.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\n" +
        `${sql}guards.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\n" +
        `${sql}guards['guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const VectorGuard = ns['guard-class'];\n" +
        `${sql}new VectorGuard().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guard = new ns['guard-class']();\n" +
        `${sql}guard.guard(err); }`,
      // Membro de objeto importado derivado por bracket: função, factory, getter.
      "import { guards } from './quoted-export.js';\n" +
        "const fn = guards['guard'];\n" +
        `${sql}fn(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const make = guards['make'];\n" +
        `${sql}make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const guard = guards['make']();\n" +
        `${sql}guard.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const current = guards['current'];\n" +
        `${sql}current.guard(err); }`,
      // Alias de const derivada, wrapper local e default via bracket.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector-guard'];\nconst fn2 = fn;\n" +
        `${sql}fn2(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "function wrap(err: unknown): void { const fn = ns['vector-guard']; fn(err); }\n" +
        `${sql}wrap(err); }`,
      "import * as ns from './default-guard.js';\n" +
        "const fn = ns['default'];\n" +
        `${sql}fn(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Const derivada do nome que só loga, direto, factory, classe e objeto.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['log-guard'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const make = ns['make-log'];\n" +
        `${sql}make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guard = new ns['log-class']();\n" +
        `${sql}guard.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const fn = guards['log'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\n" +
        `${sql}guards.log(err); }`,
      // Reatribuível, chave dinâmica, nome diferente, escape inválido e
      // const derivada sem chamada não são prova.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "let fn = ns['vector-guard'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const KEY: string;\nconst fn = ns[KEY];\n' +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector-guards'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector\\u00zzguard'];\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const fn = ns['vector-guard'];\n" +
        `${sql}console.error(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita desestruturação quoted só com nome exato e corpo provado', () => {
    // `const { 'vector-guard': fn } = ns` é a mesma fiação que o bracket
    // direto; sem seguir a desestruturação, consumidor fiado reprovava às
    // cegas — e nome que só loga, `let`, chave dinâmica, default ou nome
    // diferente do exportado não pode virar prova pelo homônimo.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'class LogGuard { guard(err: unknown): void { console.error(err); } }\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        'function makeLog(): LogGuard { return new LogGuard(); }\n' +
        'const makeHandler = () => (err: unknown): void => { noteVectorSupportLost(err); };\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', VectorGuard as 'guard-class', LogGuard as 'log-class', guards as 'guard-object', makeGuard as 'make-guard', makeLog as 'make-log', makeHandler as 'make-handler' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
      './default-guard.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export default function guard(err: unknown): void { noteVectorSupportLost(err); }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Função desestruturada quoted, escape, namespace direto e múltiplas.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector\\u002dguard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import * as ns from './quoted-export.js';\n" +
        "const { 'vector-guard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-guard': log, 'vector-guard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      // Chave computada literal e const de string provada.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { ['vector-guard']: fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const KEY = 'vector-guard';\nconst { [KEY]: fn } = ns;\n" +
        `${sql}fn(err); }`,
      // Factory/handler/classe/objeto desestruturados.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'make-guard': make } = ns;\n" +
        `${sql}make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'make-handler': makeHandler } = ns;\n" +
        `${sql}makeHandler()(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': guards } = ns;\n" +
        `${sql}guards.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-class': VectorGuard } = ns;\n" +
        `${sql}new VectorGuard().guard(err); }`,
      // Membro de objeto importado: função, factory, getter e shorthand.
      "import { guards } from './quoted-export.js';\n" +
        'const { guard: fn } = guards;\n' +
        `${sql}fn(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { make } = guards;\n' +
        `${sql}make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { current } = guards;\n' +
        `${sql}current.guard(err); }`,
      // Aninhada, de const derivada e em cadeia.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': { guard: fn } } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': { make } } = ns;\n" +
        `${sql}make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\nconst { guard: fn } = guards;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': guards } = ns;\nconst { guard: fn } = guards;\n" +
        `${sql}fn(err); }`,
      // Retorno de factory desestruturado e default via namespace.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { guard: fn } = ns['make-guard']();\n" +
        `${sql}fn(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { guard: fn } = guards.make();\n' +
        `${sql}fn(err); }`,
      "import * as ns from './default-guard.js';\n" +
        'const { default: fn } = ns;\n' +
        `${sql}fn(err); }`,
      // Alias da desestruturada e wrapper local.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn } = ns;\nconst fn2 = fn;\n" +
        `${sql}fn2(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "function wrap(err: unknown): void { const { 'vector-guard': fn } = ns; fn(err); }\n" +
        `${sql}wrap(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Desestruturada do nome que só loga, direto, factory, classe e objeto.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-guard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'make-log': make } = ns;\n" +
        `${sql}make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-class': LogGuard } = ns;\n" +
        `${sql}new LogGuard().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { log: fn } = guards;\n' +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': { log: fn } } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { guard: fn } = ns['make-log']();\n" +
        `${sql}fn(err); }`,
      // Reatribuível, chave dinâmica, nome diferente, escape inválido,
      // default (fallback pode substituir) e desestruturada sem chamada.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "let { 'vector-guard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const KEY: string;\nconst { [KEY]: fn } = ns;\n' +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guards': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector\\u00zzguard': fn } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn = (err: unknown) => console.error(err) } = ns;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn } = ns;\n" +
        `${sql}console.error(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita rest de desestruturação só sem chave extraída e corpo provado', () => {
    // `const { ...rest } = ns; rest['vector-guard'](err)` é a mesma fiação
    // que o bracket direto; mas chave já extraída no padrão sai do rest,
    // chave dinâmica pode ter extraído o guard e rest de retorno de
    // factory perde o protótipo — nenhum dos três pode virar prova.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', guards as 'guard-object', makeGuard as 'make-guard' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Rest de namespace, com outra chave extraída e de objeto importado.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const { ...rest } = ns;\n' +
        `${sql}rest['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-guard': log, ...rest } = ns;\n" +
        `${sql}rest['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { log, ...rest } = guards;\n' +
        `${sql}rest.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { ...rest } = guards;\n' +
        `${sql}rest.make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { ...rest } = guards;\n' +
        `${sql}rest.current.guard(err); }`,
      // Rest aninhado, de const derivada, desestruturado e em cadeia.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'guard-object': { ...rest } } = ns;\n" +
        `${sql}rest.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\nconst { ...rest } = guards;\n" +
        `${sql}rest.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { ...rest } = ns;\nconst { 'vector-guard': fn } = rest;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { ...rest } = ns;\nconst { 'log-guard': log, ...rest2 } = rest;\n" +
        `${sql}rest2['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const { ...rest } = ns;\nconst rest2 = rest;\n' +
        `${sql}rest2['vector-guard'](err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Chave extraída sai do rest; nome que só loga segue reprovando.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn, ...rest } = ns;\n" +
        `${sql}rest['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const { guard: fn, ...rest } = guards;\n' +
        `${sql}rest.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const { ...rest } = ns;\n' +
        `${sql}rest['log-guard'](err); }`,
      // Chave dinâmica pode ter extraído o guard; rest de retorno de
      // factory perde métodos do protótipo; reatribuível não prova.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const KEY: string;\nconst { [KEY]: picked, ...rest } = ns;\n' +
        `${sql}rest['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { ...rest } = ns['make-guard']();\n" +
        `${sql}rest.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'let { ...rest } = ns;\n' +
        `${sql}rest['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const { ...rest } = ns;\n' +
        `${sql}console.error(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita spread-copy só sem override posterior e corpo provado', () => {
    // `const copy = { ...ns }; copy['vector-guard'](err)` é a mesma fiação
    // que o bracket direto; mas chave sobrescrita depois do spread, outro
    // spread posterior e override dinâmico podem ter trocado o guard, e
    // spread de retorno de factory perde métodos do protótipo.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', guards as 'guard-object', makeGuard as 'make-guard' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Spread de namespace, de objeto importado e de membro quoted.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = { ...ns };\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\n' +
        `${sql}copy.make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\n' +
        `${sql}copy.current.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns['guard-object'] };\n" +
        `${sql}copy.guard(err); }`,
      // Override de outra chave, override antes do spread (spread vence),
      // outro spread antes e spread repetido da mesma fonte.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns, 'log-guard': (err: unknown) => console.error(err) };\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { 'vector-guard': (err: unknown) => console.error(err), ...ns };\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const other: object;\nconst copy = { ...other, ...ns };\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards, guard: (err: unknown) => console.error(err), ...guards };\n' +
        `${sql}copy.guard(err); }`,
      // Spread de derivada, de rest, de cópia, desestruturado e alias.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\nconst copy = { ...guards };\n" +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-guard': log, ...rest } = ns;\nconst copy = { ...rest };\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = { ...ns };\nconst copy2 = { ...copy };\n' +
        `${sql}copy2['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns };\nconst { 'vector-guard': fn } = copy;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = { ...ns };\nconst copy2 = copy;\n' +
        `${sql}copy2['vector-guard'](err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Override posterior da chave do guard, método/shorthand e nome
      // que só loga seguem reprovando.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns, 'vector-guard': (err: unknown) => console.error(err) };\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards, guard(err: unknown): void { console.error(err); } };\n' +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = { ...ns };\n' +
        `${sql}copy['log-guard'](err); }`,
      // Outro spread posterior, override dinâmico e chave extraída do
      // rest de origem podem ter trocado o guard.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const other: object;\nconst copy = { ...ns, ...other };\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const KEY: string;\nconst copy = { ...ns, [KEY]: (err: unknown) => console.error(err) };\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn, ...rest } = ns;\nconst copy = { ...rest };\n" +
        `${sql}copy['vector-guard'](err); }`,
      // Spread de retorno de factory perde o protótipo; reatribuível e
      // cópia sem chamada não provam.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns['make-guard']() };\n" +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'let copy = { ...ns };\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = { ...ns };\n' +
        `${sql}console.error(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Object.assign só sem override posterior e corpo provado', () => {
    // `const copy = Object.assign({}, ns); copy['vector-guard'](err)` é a
    // mesma fiação que o bracket direto; mas override/fonte desconhecida
    // depois da fonte provada podem ter trocado o guard, alvo que não é
    // objeto fresco pode interceptar a escrita e assign de retorno de
    // factory perde métodos do protótipo.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', guards as 'guard-object', makeGuard as 'make-guard' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Assign de namespace, de objeto importado e de membro quoted.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.assign({}, guards);\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.assign({}, guards);\n' +
        `${sql}copy.make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.assign({}, guards);\n' +
        `${sql}copy.current.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({}, ns['guard-object']);\n" +
        `${sql}copy.guard(err); }`,
      // Override de outra chave, override antes da fonte (fonte vence),
      // outra fonte antes, fonte repetida depois de override e
      // null/undefined ignorados pelo assign.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({}, ns, { 'log-guard': (err: unknown) => console.error(err) });\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({ 'vector-guard': (err: unknown) => console.error(err) }, ns);\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const other: object;\nconst copy = Object.assign({}, other, ns);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.assign({}, guards, { guard: (err: unknown) => console.error(err) }, guards);\n' +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns, null, undefined);\n' +
        `${sql}copy['vector-guard'](err); }`,
      // Assign de derivada, de rest, de cópia, desestruturado e alias.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const guards = ns['guard-object'];\nconst copy = Object.assign({}, guards);\n" +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'log-guard': log, ...rest } = ns;\nconst copy = Object.assign({}, rest);\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns);\nconst copy2 = Object.assign({}, copy);\n' +
        `${sql}copy2['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({}, ns);\nconst { 'vector-guard': fn } = copy;\n" +
        `${sql}fn(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns);\nconst copy2 = copy;\n' +
        `${sql}copy2['vector-guard'](err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Override posterior da chave do guard, método e nome que só loga
      // seguem reprovando.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({}, ns, { 'vector-guard': (err: unknown) => console.error(err) });\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.assign({}, guards, { guard(err: unknown): void { console.error(err); } });\n' +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns);\n' +
        `${sql}copy['log-guard'](err); }`,
      // Outra fonte posterior, override dinâmico e chave extraída do
      // rest de origem podem ter trocado o guard.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const other: object;\nconst copy = Object.assign({}, ns, other);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const KEY: string;\nconst copy = Object.assign({}, ns, { [KEY]: (err: unknown) => console.error(err) });\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const { 'vector-guard': fn, ...rest } = ns;\nconst copy = Object.assign({}, rest);\n" +
        `${sql}copy['vector-guard'](err); }`,
      // Alvo que não é objeto fresco, assign de retorno de factory,
      // reatribuível e cópia sem chamada não provam.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'declare const target: object;\nconst copy = Object.assign(target, ns);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = Object.assign({}, ns['make-guard']());\n" +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'let copy = Object.assign({}, ns);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = Object.assign({}, ns);\n' +
        `${sql}console.error(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita mutação posterior só com estado provado na chamada', () => {
    // Fiação por mutação (`Object.assign(copy, ns)`, `copy.guard =
    // guards.guard`) é a mesma do bracket direto; mas mutação que troca
    // o guard antes da chamada (assign/atribuição/delete/defineProperty/
    // Reflect, inclusive via alias e chave dinâmica) não prova, e
    // restauração posterior à chamada não salva a chamada anterior.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', guards as 'guard-object', makeGuard as 'make-guard' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    for (const source of [
      // Assign como statement em objeto fresco, inclusive create(null),
      // globalThis, holder e fonte repetida depois de override.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        'const copy = {};\nObject.assign(copy, ns);\n' +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = Object.create(null);\nObject.assign(copy, guards);\n' +
        `${sql}copy.make().guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = {};\nglobalThis.Object.assign(copy, ns['guard-object']);\n" +
        `${sql}copy.current.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { guard: (err: unknown) => console.error(err) };\n' +
        'const holder = Object.assign(copy, guards);\n' +
        `${sql}holder.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'declare const other: object;\nconst copy = {};\n' +
        'Object.assign(copy, other, null, guards, { other: 1 });\n' +
        `${sql}copy.guard(err); }`,
      // Atribuição de membro provado, defineProperty/Reflect e objeto
      // literal com membro provado.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = {};\ncopy['vector-guard'] = ns['vector-guard'];\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\ncopy.make = guards.make;\n' +
        `${sql}copy.make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const copy = {};\nObject.defineProperty(copy, 'guard', { value: guards.guard });\n" +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const copy = {};\nReflect.set(copy, 'guard', guards.guard);\n" +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { guard: guards.guard };\n' +
        `${sql}copy.guard(err); }`,
      // Mutação de outra chave, lógica que preserva, restauração antes
      // da chamada e chamada antes da mutação que quebra.
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.other = 1;\ndelete copy.other;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard ??= (err: unknown) => console.error(err);\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\ncopy.guard ??= guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard = guards.log;\nObject.assign(copy, guards);\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard = guards.log;\ncopy.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\n' +
        `${sql}copy.guard(err); }\ncopy.guard = guards.log;`,
      // Alias como alvo, desestruturação/snapshot depois da mutação e
      // função extraída antes da mutação que quebra a cópia.
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\nconst alias = copy;\nObject.assign(alias, guards);\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\nObject.assign(copy, guards);\nconst { guard: fn } = copy;\n' +
        `${sql}fn(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\nObject.assign(copy, guards);\nconst copy2 = { ...copy };\n' +
        `${sql}copy2.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\nconst { guard: fn } = copy;\ncopy.guard = guards.log;\n' +
        `${sql}fn(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Mutação que troca o guard antes da chamada, por qualquer forma.
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = { ...ns };\ncopy['vector-guard'] = ns['log-guard'];\n" +
        `${sql}copy['vector-guard'](err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\nObject.assign(copy, { guard: guards.log });\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'declare const other: object;\nconst copy = { ...guards };\nObject.assign(copy, other);\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'declare const KEY: string;\nconst copy = { ...guards };\ncopy[KEY] = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ndelete copy.guard;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const copy = { ...guards };\nObject.defineProperty(copy, 'guard', { value: guards.log });\n" +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "const copy = { ...guards };\nReflect.deleteProperty(copy, 'guard');\n" +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\nconst alias = copy;\nalias.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.make = guards.log;\n' +
        `${sql}copy.make().guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard &&= guards.log;\n' +
        `${sql}copy.guard(err); }`,
      // Restauração depois da chamada, extração/snapshot depois da
      // mutação que quebra e alvo não fresco/reatribuível.
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        `${sql}copy.guard(err); }\nObject.assign(copy, guards);`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard = guards.log;\nconst { guard: fn } = copy;\n' +
        `${sql}fn(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = { ...guards };\ncopy.guard = guards.log;\nconst copy2 = { ...copy };\n' +
        `${sql}copy2.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'declare const target: object;\nObject.assign(target, guards);\n' +
        `${sql}target.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'let copy = {};\nObject.assign(copy, guards);\n' +
        `${sql}copy.guard(err); }`,
      // Membro que só loga, assign de retorno de factory e lógica que
      // não atribui em objeto vazio.
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\ncopy.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const copy = {};\nObject.assign(copy, ns['make-guard']());\n" +
        `${sql}copy.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        'const copy = {};\ncopy.guard &&= guards.guard;\n' +
        `${sql}copy.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita mutação em closure só com invocação provada na chamada', () => {
    // Mutação dentro de closure vale na invocação, não na posição textual:
    // fiação em closure nunca invocada/invocada depois/condicional/que
    // escapa não prova; quebra em closure nunca invocada ou invocada
    // depois da chamada não quebra, e quebra invocada antes (inclusive
    // função hoisted definida depois) quebra. Parâmetro de função local
    // conhecida segue o argumento provado; sombra não toca a cópia.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard' };",
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp = "import { guards } from './quoted-export.js';\n";
    for (const source of [
      // Fiação em closure invocada de forma provada antes da chamada:
      // arrow, função hoisted, IIFE, aninhada, alias, expressão, async
      // aguardada e parâmetro com a cópia como argumento.
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\nwire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nwire();\n' +
        `${sql}copy.guard(err); }\nfunction wire(): void { Object.assign(copy, guards); }`,
      imp +
        'const copy = {};\n(() => { copy.guard = guards.guard; })();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        'const outer = () => { wire(); };\nouter();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        'const run = wire;\nrun();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => (copy.guard = guards.guard);\nwire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = async () => { await tick(); copy.guard = guards.guard; };\n' +
        'await wire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = (target: object) => { target.guard = guards.guard; };\n' +
        'wire(copy);\n' +
        `${sql}copy.guard(err); }`,
      // Quebra em closure nunca invocada, invocada depois da chamada,
      // com outro objeto ou sobre sombra não quebra a cópia provada.
      imp +
        'const copy = { ...guards };\nconst breakIt = () => { copy.guard = guards.log; };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst breakIt = () => { copy.guard = guards.log; };\n' +
        `${sql}copy.guard(err); }\nbreakIt();`,
      imp +
        'const copy = { ...guards };\ndeclare const other: object;\n' +
        'const breakIt = (target: object) => { target.guard = guards.log; };\nbreakIt(other);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst run = (copy: object) => { copy.guard = guards.log; };\n' +
        'run({});\n' +
        `${sql}copy.guard(err); }`,
      // Guard dentro de closure invocada de forma provada, com fiação
      // interna antes da chamada na mesma closure.
      imp +
        'const copy = {};\nconst run = async () => { copy.guard = guards.guard;\n' +
        `${sql}copy.guard(err); } };\nrun();`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Fiação sem invocação provada antes da chamada não prova.
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        `${sql}copy.guard(err); }\nwire();`,
      imp +
        'declare const flag: boolean;\n' +
        imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        'if (flag) wire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'declare function register(fn: () => void): void;\n' +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\nregister(wire);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => { copy.guard = guards.guard; };\n' +
        'const outer = () => { wire(); };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = async () => { await tick(); copy.guard = guards.guard; };\n' +
        'wire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'declare const other: object;\nconst copy = {};\n' +
        'const wire = (target: object) => { target.guard = guards.guard; };\nwire(other);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst wire = () => { const copy = { guard: guards.guard }; };\nwire();\n' +
        `${sql}copy.guard(err); }`,
      // Quebra invocada antes da chamada quebra, inclusive hoisted
      // definida depois, condicional, escapando e via parâmetro.
      imp +
        'const copy = { ...guards };\nbreakIt();\n' +
        `${sql}copy.guard(err); }\nfunction breakIt(): void { copy.guard = guards.log; }`,
      imp +
        'declare const flag: boolean;\n' +
        imp +
        'const copy = { ...guards };\nconst breakIt = () => { copy.guard = guards.log; };\n' +
        'if (flag) breakIt();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'declare function register(fn: () => void): void;\n' +
        'const copy = { ...guards };\nconst breakIt = () => { copy.guard = guards.log; };\n' +
        'register(breakIt);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const breakIt = (target: object) => { target.guard = guards.log; };\nbreakIt(copy);\n' +
        `${sql}copy.guard(err); }`,
      // Guard dentro de closure invocada depois da quebra, ou que escapa
      // e pode rodar depois da quebra, não prova pelo texto.
      imp +
        'const copy = { ...guards };\nconst run = async () => {\n' +
        `${sql}copy.guard(err); } };\ncopy.guard = guards.log;\nrun();`,
      imp +
        'declare function register(fn: () => void): void;\n' +
        'const copy = { ...guards };\nconst run = async () => {\n' +
        `${sql}copy.guard(err); } };\nregister(run);\ncopy.guard = guards.log;`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Proxy só com handler transparente provado e estado na chamada', () => {
    // Proxy transparente (handler vazio ou trap que só delega via Reflect)
    // é a mesma identidade do alvo: leitura prova, mutação via proxy quebra
    // alvo e proxy, restauração antes da chamada volta a provar. Trap
    // opaca de leitura não prova; trap opaca de escrita torna a mutação
    // incerta (restauração via proxy não salva). ownKeys opaco não impede
    // leitura direta, mas impede spread/rest pela enumeração.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'function logGuard(err: unknown): void { console.error(err); }\n' +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'function makeGuard(): VectorGuard { return new VectorGuard(); }\n' +
        "export { guard as 'vector-guard', logGuard as 'log-guard', guards as 'guard-object', makeGuard as 'make-guard', VectorGuard as 'guard-class' };",
      './barrel-quoted.js': "export * as 'ns-guards' from './quoted-export.js';",
      './gen-handler.js':
        'const baseHandler = { get: Reflect.get };\n' +
        'function* leaf() { yield baseHandler; }\n' +
        'export function* inner() { yield* leaf(); }\n' +
        'export async function* innerAsync() { yield {}; }\n' +
        'export function* innerParam(h) { yield h; }\n' +
        'export function* innerOpaque() { yield { get: () => baseHandler }; }\n' +
        'export const it = inner();\n' +
        'export const itArray = [baseHandler];',
      './gen-quoted.js':
        'const baseHandler = { get: Reflect.get };\n' +
        'function* inner() { yield baseHandler; }\n' +
        'function* opaque() { yield { get: () => baseHandler }; }\n' +
        'const it = inner();\n' +
        "export { inner as 'my-inner', inner as 'my.inner', opaque as 'my-opaque', it as 'my-it' };",
      './gen-quoted-barrel.js':
        "export { 'my-inner' as 'renamed-inner', 'my-it' as 'renamed-it' } from './gen-quoted.js';",
      './gen-barrel.js': "export { inner } from './gen-handler.js';",
      './gen-star.js': "export * from './gen-handler.js';",
      './gen-default.js': 'export default function* inner() { yield {}; }',
      './gen-consumed.js':
        'function* inner() { yield {}; }\n' +
        'export const it = inner();\n' +
        'const first = it.next().value;',
      './gen-chain.js':
        "import { inner } from './gen-handler.js';\n" +
        'export function* outer() { const it = inner(); yield* it; }',
      './gen-ns-barrel.js': "export * as ns from './gen-handler.js';",
      './gen-ns-chain.js':
        "import * as dep from './gen-handler.js';\n" +
        'export function* outer() { yield* dep.inner(); }\n' +
        'export function* outerIt() { yield* dep.it; }',
      './gen-method.js':
        'const baseHandler = { get: Reflect.get };\n' +
        'export const factory = {\n' +
        '  *make() { yield baseHandler; },\n' +
        '  *opaque() { yield { get: () => baseHandler }; },\n' +
        '};\n' +
        'export class Factory {\n' +
        '  *make() { yield baseHandler; }\n' +
        '  static *makeStatic() { yield {}; }\n' +
        '  async *makeAsync() { yield {}; }\n' +
        '}\n' +
        'export const instance = new Factory();',
      './gen-method-mutated.js':
        'export const factory = { *make() { yield {}; } };\n' +
        'factory.make = function* () { yield { get: () => ({}) }; };',
      './gen-method-chain.js':
        "import { factory } from './gen-method.js';\n" +
        'export function* outer() { yield* factory.make(); }',
      './gen-method-default-obj.js': 'export default { *make() { yield {}; } };',
      './gen-method-default-class.js': 'export default class Factory { *make() { yield {}; } }',
      './gen-method-reexport.js': "export { factory } from './gen-method.js';",
      './handler-import.js':
        'export const handler = { get: Reflect.get };\n' +
        'export const emptyHandler = {};\n' +
        'export class Handler { get(t, p, r) { return Reflect.get(t, p, r); } }\n' +
        'export class StaticHandler { static get = Reflect.get; }\n' +
        'export const instanceHandler = new Handler();\n' +
        'export const box = { get handler() { return { get: Reflect.get }; } };\n' +
        'export class GetterBox { static get handler() { return {}; } get current() { return handler; } }\n' +
        'export const opaqueHandler = { get: () => ({}) };\n' +
        'export const mutatedHandler = { get: Reflect.get };\n' +
        'mutatedHandler.get = () => ({});\n' +
        'export const keyHandler = {\n' +
        "  get(t, p, r) { return p === 'guard' ? Reflect.get(t, p, r) : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n};\n' +
        'export class KeyHandler {\n' +
        "  get(t, p, r) { return p === 'guard' ? Reflect.get(t, p, r) : undefined; }\n}",
      './handler-reexport.js': "export { handler, Handler } from './handler-import.js';",
      './handler-default.js': 'export default { get: Reflect.get };',
      './handler-default-class.js':
        'export default class Handler { get(t, p, r) { return Reflect.get(t, p, r); } }',
    };
    const resolve = (specifier: string, fromId?: string): { id: string; source: string } | null => {
      const id =
        specifier.startsWith('.') && fromId
          ? join(dirname(fromId), specifier).replace(/\\/g, '/')
          : specifier;
      const normalized = id.startsWith('.') ? id : `./${id}`;
      const source = modules[normalized];
      return source === undefined ? null : { id: normalized, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp = "import { guards } from './quoted-export.js';\n";
    for (const source of [
      // Alvo importado, namespace, objeto quoted, getter, factory e classe.
      imp + 'const p = new Proxy(guards, {});\n' + `${sql}p.guard(err); }`,
      imp + 'const p = new globalThis.Proxy(guards, {});\n' + `${sql}p.guard(err); }`,
      "import { 'ns-guards' as ns } from './barrel-quoted.js';\n" +
        "const p = new Proxy(ns['guard-object'], {});\n" +
        `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy(guards.current, {});\n' + `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy(guards.make(), {});\n' + `${sql}p.guard(err); }`,
      "import { 'make-guard' as makeGuard } from './quoted-export.js';\n" +
        'const p = new Proxy(makeGuard(), {});\n' +
        `${sql}p.guard(err); }`,
      "import { 'guard-class' as VectorGuard } from './quoted-export.js';\n" +
        'const p = new Proxy(VectorGuard, {});\n' +
        `${sql}new p().guard(err); }`,
      imp + 'const p = new Proxy(guards, {});\n' + `${sql}p.make().guard(err); }`,
      imp + 'const p = new Proxy(guards, {});\n' + `${sql}p.current.guard(err); }`,
      // Handler const vazio, delegando via Reflect e referência direta.
      imp +
        'const handler = {};\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        '  get(t, prop, r) { return Reflect.get(t, prop, r); },\n' +
        '  set(t, prop, v, r) { return Reflect.set(t, prop, v, r); },\n' +
        '  deleteProperty(t, prop) { return Reflect.deleteProperty(t, prop); },\n' +
        '  defineProperty(t, prop, d) { return Reflect.defineProperty(t, prop, d); },\n' +
        '  ownKeys(t) { return Reflect.ownKeys(t); },\n' +
        '  getOwnPropertyDescriptor(t, prop) { return Reflect.getOwnPropertyDescriptor(t, prop); },\n});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, { get: Reflect.get, set: Reflect.set });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, { get: (t, prop, r) => Reflect.get(t, prop, r) });\n' +
        `${sql}p.guard(err); }`,
      // Cópia/rest/objeto fresco como alvo, alias, snapshot, desestruturação
      // e assign a partir do proxy transparente.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { log, ...rest } = guards;\nconst p = new Proxy(rest, {});\n' +
        `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy({ guard: guards.guard }, {});\n' + `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy({ ...guards }, {});\n' + `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy(Object.assign({}, guards), {});\n' + `${sql}p.guard(err); }`,
      imp +
        'const copy = Object.create(null);\nconst p = new Proxy(copy, {});\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\nconst q = p;\n' +
        `${sql}q.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\nconst copy2 = { ...p };\n' +
        'p.guard = guards.log;\n' +
        `${sql}copy2.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\nconst { guard: fn } = p;\n' +
        'p.guard = guards.log;\n' +
        `${sql}fn(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        'const holder = Object.assign({}, p);\n' +
        `${sql}holder.guard(err); }`,
      // Proxy aninhado e inline transparente.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(new Proxy(copy, {}), {});\n' +
        `${sql}p.guard(err); }`,
      imp + 'const copy = { ...guards };\n' + `${sql}new Proxy(copy, {}).guard(err); }`,
      imp + `${sql}new Proxy(guards, {}).guard(err); }`,
      // Mutação via proxy de outra chave, restauração antes da chamada e
      // fiação em closure invocada de forma provada.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\np.other = 1;\ndelete p.other;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        'p.guard = guards.log;\np.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nconst p = new Proxy(copy, {});\n' +
        'const wire = () => { p.guard = guards.guard; };\nwire();\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        'const breakIt = () => { p.guard = guards.log; };\n' +
        `${sql}copy.guard(err); }`,
      // Trap opaca que não afeta a leitura direta: apply/ownKeys/set.
      "import { 'vector-guard' as guard } from './quoted-export.js';\n" +
        'const p = new Proxy(guard, {});\n' +
        `${sql}p(err); }`,
      "import { 'vector-guard' as guard } from './quoted-export.js';\n" +
        'const p = new Proxy(guard, { apply(t, thisArg, args) { return Reflect.apply(t, thisArg, args); } });\n' +
        `${sql}p(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, { ownKeys: () => [] });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, { set: () => true });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        `${sql}copy.guard(err); }\nnew Proxy(copy, {}).guard = guards.log;`,
      // Revocável ainda não revogado na chamada.
      imp +
        'const copy = { ...guards };\nconst { proxy: p, revoke } = Proxy.revocable(copy, {});\n' +
        `${sql}p.guard(err); }\nrevoke();`,
      // Handler que é ele mesmo Proxy transparente, inline, em const,
      // sobre handler const/factory e com trap interna que não afeta leitura.
      imp + 'const p = new Proxy(guards, new Proxy({}, {}));\n' + `${sql}p.guard(err); }`,
      imp +
        'const handler = new Proxy({ get: Reflect.get }, {});\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\n' +
        'const p = new Proxy(guards, new Proxy(baseHandler, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst handler = new Proxy(baseHandler, {});\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, new Proxy({}, { set: () => true }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const p = new Proxy(copy, new Proxy({ set: Reflect.set }, {}));\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      // Handler retornado por factory local pura: arrow, function, alias,
      // const intermediário, retorno Proxy/freeze e trap delegante.
      imp +
        'const makeHandler = () => ({});\nconst p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler() { return { get: Reflect.get }; }\n' +
        'const handler = makeHandler();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => ({});\nconst mh = makeHandler;\n' +
        'const p = new Proxy(guards, mh());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = () => baseHandler;\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => new Proxy({}, {});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => Object.freeze({});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst makeHandler = () => ({ ownKeys: () => [] });\n' +
        'const p = new Proxy(copy, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      // Factory retornando Proxy sobre handler const, composição a partir
      // de handler const e factory aninhada no retorno.
      imp +
        'const baseHandler = {};\nconst makeHandler = () => new Proxy(baseHandler, {});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\n' +
        'function makeHandler() { return new Proxy(baseHandler, { set: () => true }); }\n' +
        'const handler = makeHandler();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const baseHandler = { set: Reflect.set };\n' +
        'const makeHandler = () => new Proxy(baseHandler, {});\n' +
        'const p = new Proxy(copy, makeHandler());\np.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const baseHandler = { get: () => guards.log };\n' +
        'const makeHandler = () => ({ ...baseHandler, get: Reflect.get });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: () => guards.log };\n' +
        'const makeHandler = () => Object.assign({}, baseHandler, { get: Reflect.get });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeBaseHandler = () => baseHandler;\n' +
        'const makeHandler = () => new Proxy(makeBaseHandler(), {});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = () => new Proxy(baseHandler, {});\n' +
        'const mh = makeHandler;\nconst p = new Proxy(guards, mh());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = () => Object.freeze(baseHandler);\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      // Composição de handler por spread/Object.assign com override provado.
      imp +
        'const p = new Proxy(guards, { ...{ get: () => guards.log }, get: Reflect.get });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, Object.assign({}, { get: () => guards.log }, { get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      // Factory com parâmetro: identidade e wrap do argumento provado,
      // arrow/function/alias/bare/tipada/genérica e argumento literal,
      // Proxy, factory ou handler const.
      imp +
        'const baseHandler = { get: Reflect.get };\nconst wrapHandler = (h) => h;\n' +
        'const p = new Proxy(guards, wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => new Proxy(h, {});\n' +
        'const p = new Proxy(guards, wrapHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function wrapHandler(h: object) { return Object.freeze(h); }\n' +
        'const handler = wrapHandler({});\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = h => h;\nconst wh = wrapHandler;\n' +
        'const p = new Proxy(guards, wh(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = <T extends object>(h: T): T => h;\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = () => baseHandler;\n' +
        'const wrapHandler = (h) => h;\nconst p = new Proxy(guards, wrapHandler(makeHandler()));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = (h) => h;\n' +
        'const p = new Proxy(guards, wrapHandler(new Proxy(baseHandler, {})));\n' +
        `${sql}p.guard(err); }`,
      // Composição sobre o parâmetro com override provado, vários
      // parâmetros e restauração com set delegante vindo do argumento.
      imp +
        'const wrapHandler = (h) => ({ ...h, get: Reflect.get });\n' +
        'const p = new Proxy(guards, wrapHandler({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h, extra) => Object.assign({}, h, extra);\n' +
        'const p = new Proxy(guards, wrapHandler({ get: () => guards.log }, { get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const wrapHandler = (h) => ({ ...h });\n' +
        'const p = new Proxy(copy, wrapHandler({ set: Reflect.set }));\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst wrapHandler = (h) => h;\n' +
        'const p = new Proxy(copy, wrapHandler({ ownKeys: () => [] }));\n' +
        `${sql}p.guard(err); }`,
      // Default provado sem argumento, argumento vencendo default opaco e
      // factory com parâmetro aninhada no retorno ou no argumento.
      imp +
        'const wrapHandler = (h = {}) => h;\nconst p = new Proxy(guards, wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = (h = baseHandler) => new Proxy(h, {});\n' +
        'const p = new Proxy(guards, wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h = { get: () => guards.log }) => h;\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst inner = (h) => h;\n' +
        'const wrapHandler = (h) => inner(h);\nconst p = new Proxy(guards, wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst inner = (h) => new Proxy(h, {});\n' +
        'const wrapHandler = (h) => h;\nconst p = new Proxy(guards, wrapHandler(inner(baseHandler)));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = (baseHandler) => baseHandler;\n' +
        'const p = new Proxy(guards, wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h = {}, extra = h) => extra;\n' +
        'const p = new Proxy(guards, wrapHandler(undefined));\n' +
        `${sql}p.guard(err); }`,
      // Factory async local pura só prova com await no uso: arrow,
      // function, alias, bare, function expression, genérica com retorno
      // Promise, parâmetro/default e const intermediário ou promise const.
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function makeHandler() { return { get: Reflect.get }; }\n' +
        'const handler = await makeHandler();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = async () => baseHandler;\n' +
        'const mh = makeHandler;\nconst p = new Proxy(guards, await mh());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\nconst wrapHandler = async h => h;\n' +
        'const p = new Proxy(guards, await wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async function (h: object) { return Object.freeze(h); };\n' +
        'const handler = await wrapHandler({});\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async <T extends object>(h: T): Promise<T> => h;\n' +
        'const p = new Proxy(guards, await wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async (h = {}) => h;\n' +
        'const p = new Proxy(guards, await wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\nconst pending = makeHandler();\n' +
        'const p = new Proxy(guards, await pending);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = async (h) => await h;\n' +
        'const p = new Proxy(guards, await wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      // Adoção de promise no retorno: async devolvendo async com ou sem
      // await, sync devolvendo async com await no uso e Promise.resolve.
      imp +
        'const inner = async () => ({});\nconst makeHandler = async () => inner();\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({ get: Reflect.get });\n' +
        'const makeHandler = async () => await inner();\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({});\nconst makeHandler = () => inner();\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = async () => Promise.resolve(baseHandler);\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => Promise.resolve({});\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({});\nconst wrapHandler = async (h) => ({});\n' +
        'const p = new Proxy(guards, await wrapHandler(inner()));\n' +
        `${sql}p.guard(err); }`,
      // Composição e handler-de-handler com await, ownKeys opaco sem
      // impedir leitura direta e revocable com handler aguardado.
      imp +
        'const makeHandler = async () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, { ...(await makeHandler()), get: Reflect.get });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({ get: Reflect.get });\n' +
        'const p = new Proxy(guards, Object.assign({}, await makeHandler()));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, Object.freeze(await makeHandler()));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const baseHandler = { set: Reflect.set };\n' +
        'const makeInner = async () => ({});\n' +
        'const p = new Proxy(copy, new Proxy(baseHandler, await makeInner()));\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst makeHandler = async () => ({ ownKeys: () => [] });\n' +
        'const p = new Proxy(copy, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst makeHandler = async () => ({});\n' +
        'const { proxy: p, revoke } = Proxy.revocable(copy, await makeHandler());\n' +
        `${sql}p.guard(err); }\nrevoke();`,
      // Factory generator local pura só prova pelo primeiro next().value:
      // sync direto, async com await no resultado do next, iterator const,
      // alias, parâmetro/default/genérica, yield* e return-only.
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = function* () { yield { get: Reflect.get }; };\n' +
        'const handler = makeHandler().next().value;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = async function* (h) { yield h; };\n' +
        'const it = wrapHandler(baseHandler);\n' +
        'const p = new Proxy(guards, (await it.next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nfunction* makeHandler() { yield baseHandler; }\n' +
        'const mh = makeHandler;\nconst p = new Proxy(guards, mh().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h = {}) { yield h; }\n' +
        'const p = new Proxy(guards, wrapHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler<T extends object>(h: T): Generator<T> { yield h; }\n' +
        'const p = new Proxy(guards, wrapHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield { get: Reflect.get }; }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* inner() { yield {}; }\n' +
        'async function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'async function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nfunction* makeHandler() { yield* [baseHandler]; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { return {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { return { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({});\n' +
        'async function* makeHandler() { yield await inner(); }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\n' +
        'async function* makeHandler() { yield Promise.resolve(baseHandler); }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst it = makeHandler();\n' +
        'const it2 = it;\nconst p = new Proxy(guards, it2.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        "const p = new Proxy(guards, makeHandler()['next']()['value']);\n" +
        `${sql}p.guard(err); }`,
      // Composição, handler-de-handler, ownKeys opaco e revocable com
      // handler vindo de generator.
      imp +
        'function* makeHandler() { yield { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, { ...makeHandler().next().value, get: Reflect.get });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, Object.assign({}, (await makeHandler().next()).value));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, Object.freeze(makeHandler().next().value));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const baseHandler = { set: Reflect.set };\n' +
        'function* makeInner() { yield {}; }\n' +
        'const p = new Proxy(copy, new Proxy(baseHandler, makeInner().next().value));\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nfunction* makeHandler() { yield { ownKeys: () => [] }; }\n' +
        'const p = new Proxy(copy, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nfunction* makeHandler() { yield {}; }\n' +
        'const { proxy: p, revoke } = Proxy.revocable(copy, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }\nrevoke();`,
      // Generator com statements: local const/let, condicional, bloco,
      // try/catch/finally puro, switch, loop e yield múltiplo só provam
      // se todo caminho até o primeiro next().value entrega handler
      // provado sem efeito além do yield/return.
      imp +
        'function* makeHandler() { const h = {}; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const base = { get: Reflect.get }; const h = { ...base }; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { let h = { get: () => guards.log }; h = {}; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const n = 1, h = {}; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h, flag) { if (flag) yield h; else yield {}; }\n' +
        'const p = new Proxy(guards, wrapHandler({}, true).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { if (flag) yield { get: Reflect.get }; yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { if (flag) return {}; yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h) { const local = h; yield local; }\n' +
        'const p = new Proxy(guards, wrapHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { { const h = {}; yield h; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { try { yield {}; } catch { yield { get: Reflect.get }; } finally { const n = 1; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const kind: string;\n' +
        "function* makeHandler() { switch (kind) { case 'a': yield {}; break; default: yield { get: Reflect.get }; } }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const kind: string;\n' +
        "function* makeHandler() { switch (kind) { case 'a': yield {}; } yield { get: Reflect.get }; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { while (true) { yield {}; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { while (flag) { yield {}; } yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { for (const h of [{}]) yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // yield* em loop: delegação que pode completar sem yield (either/
      // return-only) repete a iteração ou sai do loop para o statement
      // seguinte; continue idem. Estado mutado entre iterações entra
      // unido na reanálise do corpo e na saída.
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (true) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (flag) { yield* inner(); } yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { for (;;) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { for (let i = 0; i < 2; i++) { yield* inner(); } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { do { yield* inner(); } while (flag); yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { return {}; }\n' +
        'function* makeHandler() { while (flag) { yield* inner(); } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { return {}; }\n' +
        'function* makeHandler() { for (let i = 0; i < 2; i++) { yield* inner(); } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { const it = inner(); while (true) { yield* it; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (true) { const it = inner(); yield* it; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { while (flag) { yield* flag ? [{}] : []; } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { while (true) { yield* inner(); continue; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (flag) { if (flag) continue; yield* inner(); } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\ndeclare const kind: string;\n' +
        'function* inner() { if (flag) yield {}; }\n' +
        "function* makeHandler() { while (flag) { switch (kind) { case 'a': yield* inner(); continue; default: yield {}; } } yield {}; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (flag) { try { yield* inner(); continue; } finally { const n = 1; } } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { for (const h of [{}]) { yield* inner(); continue; } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { let h = {}; while (flag) { yield* inner(); h = { get: Reflect.get }; } yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { while (true) { while (flag) { yield* inner(); } } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { try { while (true) { yield* inner(); } } catch { yield {}; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { if (flag) { while (true) { yield* inner(); } } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nasync function* inner() { if (flag) yield {}; }\n' +
        'async function* makeHandler() { while (true) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* wrapHandler(it) { while (true) { yield* it; } }\n' +
        'const p = new Proxy(guards, wrapHandler(inner()).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; yield { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { return { get: () => guards.log }; }\n' +
        'function* makeHandler() { yield* inner(); yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield* []; yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({});\n' +
        'async function* makeHandler() { const h = await inner(); yield h; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { yield flag ? {} : { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Generator rest/desestruturado: parâmetro rest, pattern de
      // parâmetro (objeto/array/aninhado/default/rest) e local
      // rest/desestruturado só provam pelo valor derivado do literal
      // do argumento/inicializador provado.
      imp +
        'function* makeHandler(...args) { yield args[0]; }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(flag, ...args) { const [h] = args; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler(true, { get: Reflect.get }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ h: {} }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler([{ h }]) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler([{ h: { get: Reflect.get } }]).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ a: { h } }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ a: { h: {} } }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ h = {} } = {}) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ get, ...rest }) { yield rest; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: () => guards.log }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, (await makeHandler({ h: {} }).next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const { get, ...rest } = { get: () => guards.log }; yield rest; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const [...rest] = [{}]; yield rest[0]; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(opts) { const { h } = opts; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ h: {} }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(opts) { const { get, ...rest } = opts; yield rest; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: () => guards.log }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const { a: { h } } = { a: { h: {} } }; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { let h; ({ h } = { h: {} }); yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Rest/desestruturado fora de generator/factory: handler local
      // derivado de literal provado, acesso literal direto e atribuição
      // desestruturada a local mutável provam pela mesma derivação.
      imp +
        'const { ...rest } = {};\nconst p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { get, ...rest } = { get: () => guards.log };\n' +
        'const p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { h } = { h: { get: Reflect.get } };\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const opts = { h: {} };\nconst { h } = opts;\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { a: { h } } = { a: { h: {} } };\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp + 'const [h] = [{}];\nconst p = new Proxy(guards, h);\n' + `${sql}p.guard(err); }`,
      imp +
        'const [...rest] = [{}];\nconst p = new Proxy(guards, rest[0]);\n' +
        `${sql}p.guard(err); }`,
      imp + 'const { h = {} } = {};\nconst p = new Proxy(guards, h);\n' + `${sql}p.guard(err); }`,
      imp +
        'const [h = { get: Reflect.get }] = [];\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'let h;\n({ h } = { h: {} });\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'let rest;\n({ ...rest } = { get: Reflect.get });\nconst p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const opts = { h: {} };\nconst p = new Proxy(guards, opts.h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const args = [{ get: Reflect.get }];\nconst p = new Proxy(guards, args[0]);\n' +
        `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy(guards, ({ h: {} }).h);\n' + `${sql}p.guard(err); }`,
      imp +
        'const { ...rest } = { get: () => guards.log };\n' +
        'const p = new Proxy(guards, { ...rest, get: Reflect.get });\n' +
        `${sql}p.guard(err); }`,
      // Genérico aninhado complexo: constraint/default/condicional,
      // anotação de parâmetro/retorno e type args explícitos são tipo
      // apagado em runtime; a prova segue sendo o corpo/argumento.
      imp +
        'function makeHandler<T extends Record<string, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object = Record<string, unknown>, U = T extends object ? Map<string, T> : never>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = <T extends (opts: Map<string, unknown>) => object>(h: object) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = <T extends { get: (t: object, p: string) => unknown }>(h: T) => h;\n' +
        'const p = new Proxy(guards, makeHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = function <T extends Record<string, unknown>>(h: T) { return h; };\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async <T extends Record<string, unknown>>(h: T): Promise<T> => h;\n' +
        'const p = new Proxy(guards, await makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler<T extends Record<string, unknown>>(h: T) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: Map<string, unknown>, opts: Record<string, number>) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: object): Promise<Map<string, object>> => Promise.resolve(h);\n' +
        'const p = new Proxy(guards, await makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler(h: object): { get: typeof Reflect.get } { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<string, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler<T extends object>(h: T) { yield h; }\n' +
        'const it = makeHandler<Map<string, unknown>>({});\n' +
        'const p = new Proxy(guards, it.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler: <T extends Record<string, unknown>>(h: T) => T = (h) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'function outer(h: object) { return makeHandler<Record<string, unknown>>(h); }\n' +
        'const p = new Proxy(guards, outer({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner<T extends object>(h: T) { yield h; }\n' +
        'function* makeHandler(h: object) { yield* inner<Record<string, unknown>>(h); }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      // Template literal type em genérico/anotação é tipo apagado em
      // runtime; texto do template (>, vírgula, ;) e interpolação
      // só-tipo não fecham ângulo nem separam parâmetro/argumento.
      imp +
        'function makeHandler<T extends Record<`get-${string}`, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        "function makeHandler<T extends object = Record<`a-${number}`, unknown>, U = `mode-${'a' | 'b'}`>(h: T) { return h; }\n" +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = <T extends Record<`x-${string}`, unknown>>(h: T) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: Record<`get-${string}`, unknown>, mode: `a,b-${string}`) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: object, mode: `a-${string}` | `b-${number}`) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: object): Promise<Record<`r-${string}`, object>> => Promise.resolve(h);\n' +
        'const p = new Proxy(guards, await makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler(h: object): Record<`r-${string}`, object> { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`get-${string}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler: <T extends Record<`get-${string}`, unknown>>(h: T) => T = (h) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler: (h: Record<`get-${string}`, unknown>) => object = (h) => h;\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends Record<`outer-${`inner-${string}`}`, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends Record<`a>b;c=d,${string}`, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends Record<`a\\`b-\\${string}`, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends Record<`k-${keyof Record<string, unknown>}`, unknown>>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner<T extends object>(h: T) { yield h; }\n' +
        'function* makeHandler(h: object) { yield* inner<Record<`get-${string}`, unknown>>(h); }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object, K extends `get-${string}`>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      // .then encadeado só prova aguardado/adotado, com base promise
      // provada e callback puro: identidade, composição sobre o valor
      // resolvido, retorno provado sem o parâmetro, cadeia e catch.
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({ get: Reflect.get });\n' +
        'const handler = await makeHandler().then((h) => h);\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, await Promise.resolve({}).then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, await globalThis.Promise.resolve({}).then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => ({ ...h, get: Reflect.get })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(() => ({ get: Reflect.get })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = async () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, await makeHandler().then(() => baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h).then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\nconst pending = makeHandler().then((h) => h);\n' +
        'const p = new Proxy(guards, await pending);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\nconst pending = makeHandler();\n' +
        'const p = new Proxy(guards, await pending.then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => Promise.resolve({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        "const p = new Proxy(guards, await makeHandler()['then']((h) => h));\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(async (h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(function (h) { return h; }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const identity = (h) => h;\nconst makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(identity));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => Object.freeze(h)));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => Object.assign({}, h, { get: Reflect.get })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h, () => ({})));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().catch(() => ({})));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().finally(() => undefined));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nconst makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => (flag ? h : {})));\n' +
        `${sql}p.guard(err); }`,
      // Desestruturação do resultado do next(): folha value única de
      // factory/iterator sync, async só com await no next, resultado
      // em const, quoted/computada literal, done/rest irmãos, default
      // puro, atribuição desestruturada e composição do derivado.
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield { get: Reflect.get }; }\n' +
        'const { value } = makeHandler().next();\nconst p = new Proxy(guards, value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = await makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst it = makeHandler();\n' +
        'const { value: handler } = it.next();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = async function* (h) { yield h; };\n' +
        'const it = wrapHandler(baseHandler);\n' +
        'const { value: handler } = await it.next();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        "const { 'value': handler } = makeHandler().next();\n" +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        "const { ['value']: handler } = makeHandler()['next']();\n" +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "const KEY = 'value';\nfunction* makeHandler() { yield {}; }\n" +
        'const { [KEY]: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler, done } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler, ...rest } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler = {} } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst result = makeHandler().next();\n' +
        'const { value: handler } = result;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const result = await makeHandler().next();\n' +
        'const { value: handler } = result;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nlet handler;\n' +
        '({ value: handler } = makeHandler().next());\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h = {}) { yield h; }\n' +
        'const { value: handler } = wrapHandler({ get: Reflect.get }).next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield { get: Reflect.get }; }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield { get: () => guards.log }; }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, { ...handler, get: Reflect.get });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next();\nconst handler2 = handler;\n' +
        'const p = new Proxy(guards, handler2);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler }: { value: object } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      // yield* de iterator em const: local fresco por chamada, alias,
      // array const, parâmetro ligado a iterator/array provado, const
      // de módulo de uso único e retorno-only caindo para o próximo.
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* inner() { yield { get: Reflect.get }; }\n' +
        'async function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'async function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); const it2 = it; yield* it2; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\n' +
        'function* makeHandler() { const it = [baseHandler]; yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const it = [{ get: Reflect.get }]; yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler(it) { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler(inner()).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(it) { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler([{}]).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nfunction* inner(h) { yield h; }\n' +
        'function* makeHandler() { const it = inner(baseHandler); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { return { get: () => guards.log }; }\n' +
        'function* makeHandler() { const it = inner(); yield* it; yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const it = []; yield* it; yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* inner() { yield {}; }\nfunction* inner2() { yield { get: Reflect.get }; }\n' +
        'function* makeHandler() { const it = flag ? inner() : inner2(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { let it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); if (flag) yield* it; else yield { get: Reflect.get }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* leaf() { yield {}; }\n' +
        'function* inner() { const it = leaf(); yield* it; }\n' +
        'function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\nconst it = inner();\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst it = [baseHandler];\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\nconst it = inner();\nconst it2 = it;\n' +
        'function* makeHandler() { yield* it2; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // yield* de iterator importado: generator exportado provado no
      // módulo de origem (direto, em const, alias, async, parâmetro,
      // re-export, default, cadeia entre módulos) e iterator exportado
      // de uso único.
      imp +
        "import { inner } from './gen-handler.js';\n" +
        'function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { inner } from './gen-handler.js';\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { inner as makeInner } from './gen-handler.js';\n" +
        'function* makeHandler() { const it = makeInner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { innerAsync } from './gen-handler.js';\n" +
        'async function* makeHandler() { const it = innerAsync(); yield* it; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { innerParam } from './gen-handler.js';\n" +
        'function* makeHandler() { const it = innerParam({}); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { inner } from './gen-barrel.js';\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { inner } from './gen-star.js';\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import inner from './gen-default.js';\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { outer } from './gen-chain.js';\n" +
        'function* makeHandler() { yield* outer(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { it } from './gen-handler.js';\n" +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { itArray } from './gen-handler.js';\n" +
        'function* makeHandler() { yield* itArray; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Namespace: `ns.inner()`/`yield* ns.it` provam pelo corpo
      // exportado (direto, em const, async, parâmetro, bracket e
      // namespace re-exportado em barrel).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const it = ns.inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns.itArray; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'async function* makeHandler() { const it = ns.innerAsync(); yield* it; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const it = ns.innerParam({}); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler() { yield* ns['inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler() { yield* ns['it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'function* makeHandler() { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns?.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const makeInner = ns.inner;\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const it = ns.it;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { outer } from './gen-ns-chain.js';\n" +
        'function* makeHandler() { yield* outer(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { outerIt } from './gen-ns-chain.js';\n" +
        'function* makeHandler() { yield* outerIt(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const makeParam = ns.innerParam;\n' +
        'function* makeHandler() { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Alias/desestruturação do namespace: `const alias = ns` e
      // `const { inner } = ns` provam pelo mesmo corpo exportado
      // (cadeia de alias, bracket/optional, barrel, rest e anotação).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst chained = alias;\n' +
        'function* makeHandler() { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        "function* makeHandler() { yield* alias?.['inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias.itArray; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias: typeof ns = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const alias = ns; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner: makeInner } = ns;\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { it } = ns;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner, innerParam: makeParam } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "const { 'inner': makeInner } = ns;\n" +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst { inner } = alias;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { innerParam: makeParam, ...rest } = ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner }: typeof ns = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const { it } = ns; yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Alias/desestruturação como segundo declarador (ou do meio) da
      // mesma declaração provam pelo mesmo corpo exportado.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function pick(a: number, b: number): number;\n' +
        'const seed = pick(1, 2), alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = { a: 1, b: 2 }, alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, { inner } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, { it } = ns;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, { innerParam: makeParam, ...rest } = ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns, chained = alias;\n' +
        'function* makeHandler() { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, { inner } = ns, tail = 2;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns, tail = 2;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let seed = 1, alias: typeof ns = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const seed = 1, alias = ns; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Alias/desestruturação com `as`/`satisfies`: cast é identidade
      // em runtime, prova pelo mesmo corpo exportado (cadeia de cast,
      // parênteses, genérico, segundo declarador, barrel e rest).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns satisfies object;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as unknown as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = (ns as typeof ns);\n' +
        'function* makeHandler() { yield* alias.itArray; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = (ns satisfies object) as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as Record<string, unknown> as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias: typeof ns = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns, tail = 2;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns;\nconst chained = alias satisfies object;\n' +
        'function* makeHandler() { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'const alias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const alias = ns satisfies object; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns as typeof ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { it } = ns satisfies object;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, { inner } = ns as unknown as typeof ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = ns as typeof ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Non-null assertion `ns!` e membro direto com cast: identidade
      // em runtime idem (fonte de alias/desestruturação, membro
      // direto, bracket, barrel e local).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns!;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = (ns!);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns! as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = (ns as typeof ns)!;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns!;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns!;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = (ns satisfies object)!;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns!.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns satisfies object).it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns!).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns as typeof ns)!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler() { yield* (ns as typeof ns)['inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler() { yield* ns!['it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'function* makeHandler() { yield* (ns as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const alias = ns!; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Cast direto sobre o alias/rest e cast angular
      // (`<typeof ns>ns`): identidade em runtime idem (fonte de
      // alias/desestruturação, membro direto, bracket, barrel,
      // segundo declarador e local).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias satisfies object).it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as unknown as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as typeof ns)!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        "function* makeHandler() { yield* (alias as typeof ns)['inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as typeof ns)?.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = ns;\n' +
        'function* makeHandler() { yield* (rest as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst chained = alias;\n' +
        'function* makeHandler() { yield* (chained as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const alias = ns; yield* (alias as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = (<typeof ns>ns);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (<typeof ns>ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (<typeof ns>ns).it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler() { yield* (<typeof ns>ns)['it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (<typeof ns>alias).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst chained = <typeof ns>alias;\n' +
        'function* makeHandler() { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'const alias = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Cast para tipo objeto literal/tupla/função: identidade em
      // runtime idem (alias, desestruturação/rest, membro direto,
      // angular, união/interseção, genérico com esses argumentos e
      // parâmetro default/explícito); escape/mutação/membro
      // desconhecido seguem barrados nos negativos abaixo.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as { inner(): Iterable<unknown> };\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as { inner(): Iterable<unknown>; it: Iterable<unknown> };\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns satisfies { inner: () => Iterable<unknown> };\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as { wrap: { inner(): Iterable<unknown> } };\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as unknown as [typeof ns];\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as unknown as readonly [first: typeof ns, ...rest: number[]];\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as unknown as () => typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as unknown as new () => { inner(): Iterable<unknown> };\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as { inner(): Iterable<unknown> } | null;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns & { extra: number };\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as Promise<{ inner(): Iterable<unknown> }>;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns as { inner(): Iterable<unknown> };\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = ns as unknown as [typeof ns];\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns as { inner(): Iterable<unknown> }).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (ns as unknown as [typeof ns]).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = <{ inner(): Iterable<unknown> }>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* (<{ inner(): Iterable<unknown> }>ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as { inner(): Iterable<unknown> }).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns as { inner(): Iterable<unknown> });\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns as { inner(): Iterable<unknown> }) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns as { inner(): Iterable<unknown> }).next().value);\n' +
        `${sql}p.guard(err); }`,
      // Parâmetro com default `= ns` prova quando toda chamada omite o
      // argumento (ou passa `undefined`/o próprio namespace) e a função
      // não escapa: o default é o único valor que o parâmetro recebe.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias: typeof ns = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(seed, alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(1).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(seed = 1, alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(undefined).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const first = makeHandler().next().value;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "function* makeHandler(alias = ns) { yield* alias?.['inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns as typeof ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns!) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = <typeof ns>ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ inner } = ns) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ it } = ns) { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ inner: makeInner, ...rest } = ns) { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ ...rest } = ns) { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns, chained = alias) { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler(chained = alias) { yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { const chained = alias; yield* chained.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { function* innerGen(alias = ns) { yield* alias.inner(); } ' +
        'yield* innerGen(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const makeHandler = function* (alias = ns) { yield* alias.inner(); };\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Atribuição desestruturada sem declaração na atribuição
      // (`let inner; ({ inner } = ns);`) prova quando o alvo foi
      // declarado antes sem inicializador/uso/reatribuição e a
      // atribuição é statement incondicional no mesmo escopo.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let it;\n({ it } = ns);\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let makeInner;\n({ inner: makeInner } = ns);\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let rest;\n({ ...rest } = ns);\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner, rest;\n({ inner, ...rest } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\nlet it;\n({ inner, it } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let seed = 1, inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner, seed = 1;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'var inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner: any;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner = undefined;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns as typeof ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns!);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = <typeof ns>ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nlet inner;\n({ inner } = alias);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { ...rest } = ns;\nlet inner;\n({ inner } = rest);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'let inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { let inner; ({ inner } = ns); yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { let it; ({ it } = ns); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let rest;\n({ ...rest } = ns);\nlet inner;\n({ inner } = rest);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "let makeInner;\n({ 'inner': makeInner } = ns);\n" +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner, makeParam;\n({ inner, innerParam: makeParam } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns);\nconst chained = inner;\n' +
        'function* makeHandler() { yield* chained(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const makeHandler = function* () { let inner; ({ inner } = ns); yield* inner(); };\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const pattern = /}/;\nlet inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = (ns));\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Default na desestruturação (`const { inner = opaque } = ns`):
      // o default só avalia se o membro for undefined, e a expansão
      // downstream só inlineia membro generator/iterator exportado —
      // membro ausente/opaco segue sem prova (negativos abaixo).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const opaqueIt: Generator<object>;\n' +
        'const { it = opaqueIt } = ns;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner: makeInner = opaque } = ns;\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        "const { 'inner': makeInner = opaque } = ns;\n" +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'declare function opaque2(): Generator<object>;\n' +
        'const { inner = opaque, innerParam: makeParam = opaque2 } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque, ...rest } = ns;\n' +
        'function* makeHandler() { yield* rest.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const seed = 1, { inner = opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns as typeof ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns!;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const alias = ns;\nconst { inner = opaque } = alias;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { ...rest } = ns;\nconst { inner = opaque } = rest;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { ns } from './gen-ns-barrel.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'function* makeHandler() { const { inner = opaque } = ns; yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const alias = ns; ' +
        'const { inner = opaque } = alias; yield* inner(); }\n' +
        'declare function opaque(): Generator<object>;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = undefined } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = void 0 } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(a: number, b: number): Generator<object>;\n' +
        'const { inner = opaque(1, 2) } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = { a: 1, b: 2 } } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = () => opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = [opaque, opaque] } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = `x${1}y` } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = /}/ } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\n' +
        'declare function opaque(): Generator<object>;\n' +
        'declare function opaque2(): Generator<object>;\n' +
        'const { inner = flag ? opaque : opaque2 } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'function* makeHandler({ inner = opaque } = ns) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'function* makeHandler({ inner: makeInner = opaque } = ns) { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\nlet inner;\n' +
        '({ inner = opaque } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\nlet makeInner;\n' +
        '({ inner: makeInner = opaque } = ns);\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const opaqueIt: Generator<object>;\n' +
        'const { ...rest } = ns;\nconst { it = opaqueIt } = rest;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque }: Record<string, unknown> = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Membro quoted não-identificador do namespace prova pelo nome
      // exato decodificado: direto, optional, alias/rest, cast,
      // desestruturação (declaração/parâmetro/atribuição/default),
      // escape no acesso e no padrão, e re-export quoted em barrel.
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'function* makeHandler() { yield* ns["my-it"]; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns?.['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my\\u002dinner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const alias = ns;\n' +
        "function* makeHandler() { yield* alias['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const { ...rest } = ns;\n' +
        "function* makeHandler() { yield* rest['my-it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const alias = ns;\n' +
        "function* makeHandler() { yield* (alias as typeof ns)['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "const { 'my-inner': inner } = ns;\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "const { 'my\\u002dinner': inner } = ns;\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        "const { 'my-inner': inner = opaque } = ns;\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler({ 'my-inner': inner } = ns) { yield* inner(); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\nlet inner;\n" +
        "({ 'my-inner': inner } = ns);\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted-barrel.js';\n" +
        "function* makeHandler() { yield* ns['renamed-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'function* makeHandler() { yield* ns[`my-inner`](); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my.inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Método generator de objeto/classe: corpo provado como factory
      // generator (next().value, yield*, iterator em const, async só
      // com await), sem this/construtor com efeito/mutação/escape.
      imp +
        'const factory = { *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\n' +
        'const factory = { *make() { yield baseHandler; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make(h = {}) { yield h; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { async *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, (await factory.make().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "const factory = { *'my-make'() { yield {}; } };\n" +
        "const p = new Proxy(guards, factory['my-make']().next().value);\n" +
        `${sql}p.guard(err); }`,
      imp +
        "const factory = { *['make']() { yield {}; } };\n" +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "const KEY = 'make';\nconst factory = { *[KEY]() { yield {}; } };\n" +
        'const p = new Proxy(guards, factory[KEY]().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { make: function* () { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\nconst alias = factory;\n' +
        'const p = new Proxy(guards, alias.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\nconst make = factory.make;\n' +
        'const p = new Proxy(guards, make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\nconst { make } = factory;\n' +
        'const p = new Proxy(guards, make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\nconst it = factory.make();\n' +
        'const p = new Proxy(guards, it.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *inner() { yield {}; } };\n' +
        'function* makeHandler() { yield* factory.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, ({ *make() { yield {}; } }).make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, new (class { *make() { yield {}; } })().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, (class { static *make() { yield {}; } }).make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *make() { yield {}; } }\nconst instance = new Factory();\n' +
        'const p = new Proxy(guards, instance.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { static *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, Factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { async *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, (await new Factory().make().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "class Factory { *'my-make'() { yield {}; } }\n" +
        "const p = new Proxy(guards, new Factory()['my-make']().next().value);\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const Factory = class { *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Base { *make() { yield {}; } }\nclass Factory extends Base {}\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *inner() { yield {}; } }\n' +
        'function* makeHandler() { yield* new Factory().inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { factory } from './gen-method.js';\n" +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { Factory } from './gen-method.js';\n" +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { Factory } from './gen-method.js';\n" +
        'const p = new Proxy(guards, Factory.makeStatic().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { Factory } from './gen-method.js';\n" +
        'const p = new Proxy(guards, (await new Factory().makeAsync().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { instance } from './gen-method.js';\n" +
        'const p = new Proxy(guards, instance.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { factory } from './gen-method.js';\n" +
        'function* makeHandler() { yield* factory.make(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { outer } from './gen-method-chain.js';\n" +
        'function* makeHandler() { yield* outer(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import factory from './gen-method-default-obj.js';\n" +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import Factory from './gen-method-default-class.js';\n" +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { factory } from './gen-method-reexport.js';\n" +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-method.js';\n" +
        'const p = new Proxy(guards, ns.factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "const factory = { *'my-make'() { yield {}; } };\n" +
        "const p = new Proxy(guards, factory['my\\u002dmake']().next().value);\n" +
        `${sql}p.guard(err); }`,
      imp +
        "const factory = { *'my-make'() { yield {}; } };\n" +
        "const { 'my-make': make } = factory;\n" +
        'const p = new Proxy(guards, make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { make = function* () { yield {}; }; }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { static make = function* () { yield {}; }; }\n' +
        'const p = new Proxy(guards, Factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const seed = 1, factory = { *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make<T extends object>(h: T): Generator<T> { yield h; } };\n' +
        'const p = new Proxy(guards, factory.make({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      // Handler de classe: instância, static, herdado, field e inline.
      imp +
        'class Handler {}\nconst p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { get(t, p, r) { return Reflect.get(t, p, r); } }\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { get = Reflect.get; set = Reflect.set; }\n' +
        'const handler = new Handler();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { static get = Reflect.get; }\n' +
        'const p = new Proxy(guards, Handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Base { get(t, p, r) { return Reflect.get(t, p, r); } }\n' +
        'class Handler extends Base {}\nconst p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        "class Handler { 'get'(t, p, r) { return Reflect.get(t, p, r); } }\n" +
        'const p = new Proxy(guards, new (class extends Handler {})());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const Handler = class { get = Reflect.get; };\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      // Getter que devolve handler: objeto, inline, static e instância.
      imp +
        'const box = { get handler() { return { get: Reflect.get }; } };\n' +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\n' +
        'const box = { get handler() { return baseHandler; } };\n' +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, ({ get handler() { return {}; } }).handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Box { static get handler() { return {}; } }\n' +
        'const p = new Proxy(guards, Box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { get = Reflect.get; }\n' +
        'class Box { get handler() { return new Handler(); } }\n' +
        'const box = new Box();\nconst p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const box = { get handler() { return {}; } };\n' +
        'const handler = box.handler;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      // Handler importado: const, classe, instância, namespace, getter,
      // re-export e default — só com corpo provado no módulo de origem.
      imp +
        "import { handler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { emptyHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, emptyHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { Handler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { StaticHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, StaticHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { instanceHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, instanceHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './handler-import.js';\n" +
        'const p = new Proxy(guards, ns.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { box } from './handler-import.js';\n" +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { GetterBox } from './handler-import.js';\n" +
        'const p = new Proxy(guards, GetterBox.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { GetterBox } from './handler-import.js';\n" +
        'const p = new Proxy(guards, new GetterBox().current);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { handler } from './handler-reexport.js';\n" +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import handler from './handler-default.js';\n" +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import Handler from './handler-default-class.js';\n" +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      // Trap `get` que devolve guard provado só pela chave exata: as
      // outras chaves podem ser opacas/ausentes sem quebrar `guard`;
      // factory/getter pela chave idem, pelo valor devolvido.
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? Reflect.get(t, prop, r) : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({ log: guards.log }, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? guards.guard : Reflect.get(t, prop, r); },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get: (t, prop) => (prop === 'guard' ? guards.guard : undefined),\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const handler = {\n' +
        "  get(t, prop, r) {\n    if (prop === 'guard') return guards.guard;\n    return Reflect.get(t, prop, r);\n  },\n};\n" +
        'const p = new Proxy({}, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "const KEY = 'guard';\nconst p = new Proxy({}, {\n" +
        '  get(t, prop) { return KEY === prop ? guards.guard : undefined; },\n});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop, r) { return prop !== 'guard' ? Reflect.get(t, prop, r) : guards.guard; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': return t.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      // Fallthrough de switch na trap: case agrupado, default nos dois
      // sentidos, break para o retorno após o switch e duplicata com
      // entrada no primeiro case provam pelo corpo alcançado.
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log':\n      case 'guard': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard':\n      case 'log': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.log(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      default:\n      case 'guard': return guards.guard;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log': return undefined;\n      case 'guard':\n      default: return guards.guard;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) {\n    switch (prop) {\n      case 'log': return undefined;\n      case 'guard':\n      default: return Reflect.get(t, prop, r);\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard':\n      default: return guards.guard;\n      case 'log': return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log': return undefined;\n      case 'guard': break;\n      default: return undefined;\n    }\n    return guards.guard;\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard':\n      case 'make': break;\n      default: return undefined;\n    }\n    return guards.guard;\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': return guards.guard; break;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        "const KEY = 'guard';\nconst p = new Proxy({}, {\n" +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log':\n      case KEY: return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': return guards.guard;\n      case 'guard': return guards.log;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log':\n      case 'guard': return guards.guard;\n      default: return undefined;\n    }\n  },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor(t, prop) {\n    switch (prop) {\n' +
        "      case 'log':\n      case 'guard': return { enumerable: true, configurable: true };\n" +
        '      default: return undefined;\n    }\n  },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor(t, prop) {\n    switch (prop) {\n' +
        "      default:\n      case 'guard': return { enumerable: true, configurable: true };\n" +
        '    }\n  },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor(t, prop) {\n    switch (prop) {\n' +
        "      case 'guard': break;\n      default: return undefined;\n    }\n" +
        '    return { enumerable: true, configurable: true };\n  },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'make' ? guards.make : undefined; },\n});\n" +
        `${sql}p.make().guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'current' ? guards.current : undefined; },\n});\n" +
        `${sql}p.current.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop, r) {\n    if (prop === 'guard') return guards.guard;\n    if (prop === 'make') return guards.make;\n    return undefined;\n  },\n});\n" +
        `${sql}p.make().guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const { guard: fn } = p;\n' +
        `${sql}fn(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const copy = { ...p };\n' +
        `${sql}copy.guard(err); }`,
      // Rest/spread/assign sobre trap `get` por chave com alvo sem a
      // chave: prova só com enumeração provada em conjunto — ownKeys
      // literal contendo a chave e descriptor literal enumerável e
      // configurável (ou o elo ausente delegando a alvo que tem a
      // chave própria enumerável).
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const copy = { ...p };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const copy = Object.assign({}, p);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : guards.log; },\n" +
        "  ownKeys: () => ['guard', 'log'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { log, ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys(t) { return ['guard']; },\n" +
        '  getOwnPropertyDescriptor(t, prop) { return { enumerable: true, configurable: true }; },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const handler = {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n};\n' +
        'const p = new Proxy({}, handler);\nconst { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'class Handler {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; }\n" +
        "  ownKeys() { return ['guard']; }\n" +
        '  getOwnPropertyDescriptor() { return { enumerable: true, configurable: true }; }\n}\n' +
        'const p = new Proxy({}, new Handler());\nconst { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n});\n" +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        "  getOwnPropertyDescriptor: (t, prop) => prop === 'guard' ? { enumerable: true, configurable: true } : undefined,\n});\n" +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        "const KEY = 'guard';\nconst p = new Proxy({}, {\n" +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        '  ownKeys: () => [KEY],\n' +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const inner = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const p = new Proxy(inner, {\n' +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\nconst copy = { ...rest };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const base = {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n};\n' +
        'const p = new Proxy({}, { ...base });\nconst { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        "import { keyHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, keyHandler);\nconst { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      // Proxy local sobre cópia/literal: ownKeys provado em formas
      // equivalentes (símbolo ao lado, const de lista, spread/concat,
      // filtro exato, delegante Object.keys, ternário/if de condição
      // provada, const local da trap, classe) enumera o guard no
      // spread; descriptor local defineProperty com flags literais e
      // alvo literal frozen com ownKeys cobrindo todas as chaves
      // também provam.
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: () => [Symbol.iterator, 'guard'] });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        "const KEYS = ['guard'];\nconst copy = { ...guards };\n" +
        'const p = new Proxy(copy, { ownKeys: () => KEYS });\nconst out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        "const KEYS = ['guard'];\nconst copy = { ...guards };\n" +
        'const p = new Proxy(copy, { ownKeys: () => [...KEYS] });\nconst out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'].concat('log') });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys(t) { return Reflect.ownKeys(t).filter((k) => k === 'guard'); } });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const p = new Proxy(copy, { ownKeys: (t) => Object.keys(t) });\nconst out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: (t) => (t ? ['guard'] : []) });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys(t) { if (t) return ['guard']; return []; } });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys(t) { const ks = ['guard']; return ks; } });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'class Handler { ownKeys(t) { return Object.keys(t); } }\n' +
        'const copy = { ...guards };\nconst p = new Proxy(copy, new Handler());\n' +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { log: guards.log };\n' +
        "Object.defineProperty(copy, 'guard', { value: guards.guard, enumerable: true, configurable: true });\n" +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const lit = { guard: guards.guard, log: guards.log };\nObject.freeze(lit);\n' +
        "const p = new Proxy(lit, { ownKeys: () => ['guard', 'log'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "Object.defineProperty(copy, 'log', { value: guards.log, enumerable: true, configurable: false });\n" +
        "const p = new Proxy(copy, { ownKeys: () => ['guard', 'log'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const holder = { guard: p.guard };\n' +
        `${sql}holder.guard(err); }`,
      imp +
        'class Handler {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; }\n}\n" +
        'const p = new Proxy({}, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler {\n' +
        "  static get = (t, prop) => (prop === 'guard' ? guards.guard : undefined);\n}\n" +
        'const p = new Proxy({}, Handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  ...{ get: () => guards.log },\n  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        "import { keyHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, keyHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { KeyHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, new KeyHandler());\n' +
        `${sql}p.guard(err); }`,
      // Mutação do alvo não troca o guard devolvido pela chave; mutação
      // da fonte do valor devolvido vale no estado da chamada.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'p.guard = guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? copy.guard : undefined; },\n});\n" +
        'copy.guard = guards.log;\ncopy.guard = guards.guard;\n' +
        `${sql}p.guard(err); }`,
      // Bracket, Proxy aninhado, revocable e fallback que delega:
      // as demais chaves leem o alvo, a chave provada manda.
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        `${sql}p['guard'](err); }`,
      imp +
        'const inner = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const p = new Proxy(inner, {});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { proxy: p, revoke } = Proxy.revocable({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) { return prop === 'log' ? guards.guard : Reflect.get(t, prop, r); },\n});\n" +
        `${sql}p.make().guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : prop === 'make' ? guards.make : undefined; },\n});\n" +
        `${sql}p.make().guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Trap de leitura opaca, handler desconhecido/mutado/que escapa e
      // Proxy sombreado não provam.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, { get: () => guards.log });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, { get(t, prop) { return t[prop]; } });\n' +
        `${sql}p.guard(err); }`,
      // Trap `get` por chave: chave errada, valor que só loga, condição
      // com efeito, chave dinâmica e outras chaves opacas não provam.
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) { return prop === 'log' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? guards.log : Reflect.get(t, prop, r); },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(value: unknown): boolean;\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' && register(prop) ? guards.guard : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        "let KEY = 'guard';\nconst p = new Proxy({}, {\n" +
        '  get(t, prop) { return prop === KEY ? guards.guard : undefined; },\n});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.make().guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const { make } = p;\n' +
        `${sql}make().guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'const copy = { ...p };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? copy.guard : undefined; },\n});\n" +
        'copy.guard = guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  async get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop !== 'log' ? guards.guard : undefined; },\n});\n" +
        `${sql}p.make().guard(err); }`,
      // Fallthrough que alcança log/undefined, efeito antes de cair,
      // chave dinâmica, duplicata alcançada por fallthrough e break
      // para retorno que só loga não provam; descriptor idem no rest.
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'log':\n      case 'make': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard':\n      case 'log': return guards.log;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': break;\n      default: return guards.guard;\n    }\n    return guards.log;\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(value: unknown): void;\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': register(prop);\n      case 'log': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        "let KEY = 'guard';\nconst p = new Proxy({}, {\n" +
        "  get(t, prop) {\n    switch (prop) {\n      case KEY:\n      case 'log': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard':\n      case 'log': return guards.log;\n      case 'guard': return guards.guard;\n      default: return undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) {\n    switch (prop) {\n      case 'guard': return guards.log;\n      default: return prop === 'guard' ? guards.guard : undefined;\n    }\n  },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor(t, prop) {\n    switch (prop) {\n' +
        "      case 'guard':\n      case 'log': return undefined;\n" +
        '      default: return { enumerable: true, configurable: true };\n    }\n  },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor(t, prop) {\n    switch (prop) {\n' +
        "      case 'guard': break;\n" +
        '      default: return { enumerable: true, configurable: true };\n    }\n' +
        '    return undefined;\n  },\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      // Override da chave para log manda sobre o fallback que delega;
      // handler mutado depois da criação e revogação antes da chamada
      // não provam pela chave.
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? guards.log : Reflect.get(t, prop, r); },\n});\n" +
        `${sql}p.guard(err); }`,
      imp +
        'const handler = {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n};\n" +
        'const p = new Proxy({}, handler);\nhandler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { proxy: p, revoke } = Proxy.revocable({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n});\n" +
        'revoke();\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const handler: object;\nconst copy = { ...guards };\n' +
        'const p = new Proxy(copy, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const handler = {};\nconst copy = { ...guards };\nconst p = new Proxy(copy, handler);\n' +
        'handler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst handler = {};\n' +
        'const copy = { ...guards };\nconst p = new Proxy(copy, handler);\nregister(handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const Proxy: any;\nconst copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const Reflect: any;\nconst copy = { ...guards };\n' +
        'const p = new Proxy(copy, { get(t, prop, r) { return Reflect.get(t, prop, r); } });\n' +
        `${sql}p.guard(err); }`,
      imp + 'let p = new Proxy(guards, {});\n' + `${sql}p.guard(err); }`,
      imp + 'const p = new Proxy({ log: guards.log }, {});\n' + `${sql}p.guard(err); }`,
      // Mutação via proxy quebra alvo e proxy, por qualquer forma e em
      // closure invocada/condicional.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\np.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\np.guard = guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        'Object.assign(p, { guard: guards.log });\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\ndelete p.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        "Object.defineProperty(p, 'guard', { value: guards.log });\n" +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\n' +
        "Reflect.set(p, 'guard', guards.log);\n" +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\nnew Proxy(copy, {}).guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'declare const flag: boolean;\nconst copy = { ...guards };\n' +
        'const p = new Proxy(copy, {});\nconst breakIt = () => { p.guard = guards.log; };\n' +
        'if (flag) breakIt();\n' +
        `${sql}copy.guard(err); }`,
      // Quebra direta no alvo também quebra a leitura via proxy.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, {});\ncopy.guard = guards.log;\n' +
        `${sql}p.guard(err); }`,
      // Trap de escrita opaca: restauração via proxy é incerta e não salva.
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const p = new Proxy(copy, { set: () => true });\np.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const p = new Proxy(copy, { defineProperty: () => true });\n' +
        "Object.defineProperty(p, 'guard', { value: guards.guard });\n" +
        `${sql}copy.guard(err); }`,
      // Enumeração opaca impede spread/rest a partir do proxy.
      imp +
        'const copy = { ...guards };\nconst p = new Proxy(copy, { ownKeys: () => [] });\n' +
        'const copy2 = { ...p };\n' +
        `${sql}copy2.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const p = new Proxy(copy, { getOwnPropertyDescriptor: () => undefined });\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      // Enumeração por chave incompleta não prova rest/spread: ownKeys
      // sem a chave/duplicado/opaco, descriptor ausente no alvo vazio,
      // não-enumerável, sem configurable, opaco, valor log na chave,
      // chave extraída/dinâmica antes do rest e chave fora do ownKeys
      // literal mesmo com fallback delegante.
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['log'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard', 'guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'declare const keys: string[];\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        '  ownKeys: () => keys,\n' +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n});\n" +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: false, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'declare function descriptor(): object;\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => descriptor(),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.log : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { guard: fn, ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'declare const k: string;\nconst p = new Proxy({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { [k]: value, ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const p = new Proxy(guards, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? guards.guard : Reflect.get(t, prop, r); },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const copy = { ...p };\n' +
        `${sql}copy.make().guard(err); }`,
      imp +
        'const handler = {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n};\n' +
        "const p = new Proxy({}, handler);\nhandler.ownKeys = () => ['log'];\n" +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const { proxy: p, revoke } = Proxy.revocable({}, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'revoke();\nconst { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const copy = Object.freeze({ ...guards });\nconst p = new Proxy(copy, {\n' +
        "  get(t, prop) { return prop === 'guard' ? guards.guard : undefined; },\n" +
        "  ownKeys: () => ['guard', 'log', 'make', 'current'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'const { ...rest } = p;\n' +
        `${sql}rest.guard(err); }`,
      // OwnKeys local que não prova: lista const mutada, símbolo ou
      // concat duplicado, filtro só de outra chave, if de condição
      // falsa, chave não-configurável local omitida do ownKeys
      // (defineProperty/defineProperties), guard local
      // não-enumerável ou com flags default, frozen literal omitindo
      // chave própria.
      imp +
        "const KEYS = ['guard'];\nKEYS.push('log');\nconst copy = { ...guards };\n" +
        'const p = new Proxy(copy, { ownKeys: () => KEYS });\nconst out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: () => [Symbol.iterator, Symbol.iterator, 'guard'] });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'].concat('guard') });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys: (t) => Reflect.ownKeys(t).filter((k) => k === 'log') });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "const p = new Proxy(copy, { ownKeys(t) { if (false) return ['guard']; return ['log']; } });\n" +
        'const out = { ...p };\n' +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        "Object.defineProperty(copy, 'log', { value: guards.log, enumerable: true, configurable: false });\n" +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'Object.defineProperties(copy, { log: { value: guards.log, enumerable: true, configurable: false } });\n' +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { log: guards.log };\n' +
        "Object.defineProperty(copy, 'guard', { value: guards.guard, enumerable: false, configurable: true });\n" +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const copy = { log: guards.log };\n' +
        "Object.defineProperty(copy, 'guard', { value: guards.guard });\n" +
        "const p = new Proxy(copy, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      imp +
        'const lit = { guard: guards.guard, log: guards.log };\nObject.freeze(lit);\n' +
        "const p = new Proxy(lit, { ownKeys: () => ['guard'] });\nconst out = { ...p };\n" +
        `${sql}out.guard(err); }`,
      // Apply/construct opacos e revogação antes da chamada.
      "import { 'vector-guard' as guard } from './quoted-export.js';\n" +
        "import { 'log-guard' as logGuard } from './quoted-export.js';\n" +
        'const p = new Proxy(guard, { apply: () => logGuard });\n' +
        `${sql}p(err); }`,
      "import { 'guard-class' as VectorGuard } from './quoted-export.js';\n" +
        'const p = new Proxy(VectorGuard, { construct: () => ({ log() {} }) });\n' +
        `${sql}new p().guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst { proxy: p, revoke } = Proxy.revocable(copy, {});\n' +
        'revoke();\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        `${sql}new Proxy(copy, { get: () => guards.log }).guard(err); }`,
      // Handler Proxy/factory opaco, que escapa, é mutado ou tem efeito
      // além de retornar o handler não prova.
      imp +
        'const p = new Proxy(guards, new Proxy({}, { get: () => () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, new Proxy({ get: () => guards.log }, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\ncopy.guard = guards.log;\n' +
        'const p = new Proxy(copy, new Proxy({ set: () => true }, {}));\n' +
        'p.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const handler = new Proxy({}, {});\nregister(handler);\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const handler = new Proxy({}, {});\nhandler.get = () => guards.log;\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst handler = new Proxy(baseHandler, {});\n' +
        'baseHandler.get = () => guards.log;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const makeHandler = () => ({});\nregister(makeHandler);\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const makeHandler = () => { copy.guard = guards.log; return {}; };\n' +
        'const p = new Proxy(copy, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const handler: object;\nconst makeHandler = () => handler;\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = () => new Proxy(baseHandler, {});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        'baseHandler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst baseHandler = {};\n' +
        'const makeHandler = () => new Proxy(baseHandler, {});\nregister(baseHandler);\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: () => guards.log };\n' +
        'const makeHandler = () => new Proxy(baseHandler, {});\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\n' +
        'const makeHandler = () => new Proxy(baseHandler, { get: () => () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get get() { return Reflect.get; } };\n' +
        'const makeHandler = () => ({ ...baseHandler });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = { get: Reflect.get };\n' +
        'const makeHandler = () => ({ ...baseHandler, get: () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, { ...{ get: Reflect.get }, get: () => guards.log });\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const extra: object;\n' +
        'const p = new Proxy(guards, Object.assign({}, extra));\n' +
        `${sql}p.guard(err); }`,
      // Factory com parâmetro não prova argumento opaco/desconhecido,
      // handler mutado ou que escapa, efeito além do retorno, captura do
      // parâmetro em trap/membro/condicional, mutação do argumento,
      // argumento a mais ou faltando sem default e default opaco.
      imp +
        'const wrapHandler = (h) => h;\n' +
        'const p = new Proxy(guards, wrapHandler({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const handler: object;\nconst wrapHandler = (h) => h;\n' +
        'const p = new Proxy(guards, wrapHandler(handler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst wrapHandler = (h) => h;\n' +
        'const p = new Proxy(guards, wrapHandler(baseHandler));\n' +
        'baseHandler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst baseHandler = {};\n' +
        'const wrapHandler = (h) => h;\nregister(baseHandler);\n' +
        'const p = new Proxy(guards, wrapHandler(baseHandler));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst wrapHandler = (h) => h;\n' +
        'register(wrapHandler);\nconst p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const wrapHandler = (h) => { copy.guard = guards.log; return h; };\n' +
        'const p = new Proxy(copy, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => ({ get: (t, prop, r) => Reflect.get(h, prop, r) });\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nconst wrapHandler = (h) => (flag ? h : {});\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\nconst wrapHandler = (h) => register(h);\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => Object.assign(h, { get: Reflect.get });\n' +
        'const p = new Proxy(guards, wrapHandler({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => ({ ...h, get: () => guards.log });\n' +
        'const p = new Proxy(guards, wrapHandler({ get: Reflect.get }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => h;\nconst p = new Proxy(guards, wrapHandler({}, {}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h) => h;\nconst p = new Proxy(guards, wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (h = { get: () => guards.log }) => h;\n' +
        'const p = new Proxy(guards, wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\nconst baseHandler = {};\n' +
        'const wrapHandler = () => ({});\nconst p = new Proxy(guards, wrapHandler(register(baseHandler)));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async (h) => h;\nconst p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = (...handlers) => Object.assign({}, ...handlers);\n' +
        'const p = new Proxy(guards, wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      // Factory async não prova sem await, com trap opaca, efeito além do
      // retorno, escape, handler mutado, captura de parâmetro, default
      // opaco, generator, thenable customizado ou await desconhecido.
      imp +
        'const makeHandler = async () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'const makeHandler = async () => { copy.guard = guards.log; return {}; };\n' +
        'const p = new Proxy(copy, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const makeHandler = async () => ({});\nregister(makeHandler);\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const makeHandler = async () => ({});\nregister(await makeHandler());\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nconst makeHandler = async () => baseHandler;\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        'baseHandler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const makeHandler = async () => ({});\nconst handler = await makeHandler();\n' +
        'register(handler);\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\nconst pending = makeHandler();\n' +
        'const p = new Proxy(guards, pending);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const inner = async () => ({});\nconst makeHandler = () => inner();\n' +
        'const p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const handler: object;\nconst p = new Proxy(guards, await handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\n' +
        'const p = new Proxy(guards, await register({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async (h) => ({ get: (t, prop, r) => Reflect.get(h, prop, r) });\n' +
        'const p = new Proxy(guards, await wrapHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const wrapHandler = async (h = { get: () => guards.log }) => h;\n' +
        'const p = new Proxy(guards, await wrapHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async function* () { yield {}; };\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      // Generator não prova sem primeiro next().value (async exige await
      // no resultado do next), com trap opaca, efeito, escape, iterator
      // reutilizado/que escapa, yield* desconhecido ou async em sync,
      // captura de parâmetro, default opaco ou thenable em async.
      imp +
        'function* makeHandler() { yield {}; }\nconst p = new Proxy(guards, makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst p = new Proxy(guards, makeHandler().next());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, await makeHandler().next());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'function* makeHandler() { copy.guard = guards.log; yield {}; }\n' +
        'const p = new Proxy(copy, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler() { yield {}; }\nregister(makeHandler);\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler() { yield {}; }\nconst it = makeHandler();\nregister(it);\n' +
        'const p = new Proxy(guards, it.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst it = makeHandler();\n' +
        'const first = it.next().value;\nconst p = new Proxy(guards, it.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler() { yield {}; }\nconst handler = makeHandler().next().value;\n' +
        'register(handler);\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\nfunction* makeHandler() { yield baseHandler; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        'baseHandler.get = () => guards.log;\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\n' +
        'function* makeHandler() { yield* register({}); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* inner() { yield {}; }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h) { yield { get: (t, prop, r) => Reflect.get(h, prop, r) }; }\n' +
        'const p = new Proxy(guards, wrapHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h = { get: () => guards.log }) { yield h; }\n' +
        'const p = new Proxy(guards, wrapHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield { then(resolve) { resolve({ get: () => guards.log }); } }; }\n' +
        'const p = new Proxy(guards, (await makeHandler().next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const sent = yield {}; return sent; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next({}).value);\n' +
        `${sql}p.guard(err); }`,
      // Statements em generator não provam com efeito/chamada/mutação
      // antes do yield, ramo opaco/throw/sem valor, condição com efeito,
      // loop sem yield, finally com efeito/yield ou yield* que só retorna.
      imp +
        'declare function register(fn: object): object;\n' +
        'function* makeHandler() { const h = register({}); yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const h = {}; h.get = () => guards.log; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { let h = {}; h = { get: () => guards.log }; yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { if (flag) yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\n' +
        'function* makeHandler() { if (flag) yield { get: () => guards.log }; else yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\ndeclare const err2: Error;\n' +
        'function* makeHandler() { if (flag) yield {}; else throw err2; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function registerFlag(): boolean;\n' +
        'function* makeHandler() { if (registerFlag()) yield {}; else yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const opts: { flag: boolean };\n' +
        'function* makeHandler() { if (opts.flag) yield {}; else yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const kind: string;\n' +
        "function* makeHandler() { switch (kind) { case 'a': yield {}; break; default: yield { get: () => guards.log }; } }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { while (true) { const h = {}; } yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // yield* em loop não prova com delegado opaco/desconhecido, estado
      // opaco vindo de iteração anterior, continue fora de loop/no
      // finally/com label, delegação que nunca yield em loop infinito
      // ou update do for atribuindo handler opaco.
      imp +
        'declare const flag: boolean;\n' +
        'function* inner() { if (flag) yield { get: () => guards.log }; }\n' +
        'function* makeHandler() { while (true) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { while (true) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { let h = {}; while (flag) { yield* inner(); h = { get: () => guards.log }; } yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { let h = {}; while (true) { yield* inner(); if (flag) h = { get: () => guards.log }; yield h; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { continue; yield {}; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { while (true) { try { yield {}; } finally { continue; } } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { outer: while (true) { yield* inner(); continue outer; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { return {}; }\n' +
        'function* makeHandler() { while (true) { yield* inner(); } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const flag: boolean;\nfunction* inner() { if (flag) yield {}; }\n' +
        'function* makeHandler() { let h = {}; for (let i = 0; i < 2; h = { get: () => guards.log }) { yield* inner(); } yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const copy = { ...guards };\n' +
        'function* makeHandler() { try { yield {}; } finally { copy.guard = guards.log; } }\n' +
        'const p = new Proxy(copy, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { try { return {}; } finally { yield { get: () => guards.log }; } }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { return {}; }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h) { const local = { get: (t, prop, r) => Reflect.get(h, prop, r) }; yield local; }\n' +
        'const p = new Proxy(guards, wrapHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const handlers: object[];\n' +
        'function* makeHandler() { for (const h of handlers) yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* wrapHandler(h) { h = { get: () => guards.log }; yield h; }\n' +
        'const p = new Proxy(guards, wrapHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      // Generator rest/desestruturado não prova com valor opaco,
      // desconhecido, ausente sem default, chave computada, getter ou
      // spread que pode sobrescrever o valor derivado.
      imp +
        'function* makeHandler(...args) { yield args[0]; }\n' +
        'const p = new Proxy(guards, makeHandler({ get: () => guards.log }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const unknownHandler: object;\n' +
        'function* makeHandler(...args) { yield args[0]; }\n' +
        'const p = new Proxy(guards, makeHandler(unknownHandler).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(...args) { yield args[0]; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ h: { get: () => guards.log } }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const key: string;\nfunction* makeHandler({ [key]: h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ h: {} }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ get h() { return { get: () => guards.log }; } }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const extra: object;\nfunction* makeHandler({ h }) { yield h; }\n' +
        'const p = new Proxy(guards, makeHandler({ h: {}, ...extra }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const { ...rest } = { get: () => guards.log }; yield rest; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function* makeHandler() { const { h } = register(); yield h; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Rest/desestruturado fora de generator/factory não prova com trap
      // retida, fonte desconhecida/com efeito, mutação, escape ou
      // reatribuição do handler derivado ou da fonte.
      imp +
        'const { ...rest } = { get: () => guards.log };\nconst p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const unknownHandler: object;\nconst { h } = { h: unknownHandler };\n' +
        'const p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\nconst { h } = { h: {}, x: register() };\n' +
        'const p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { ...rest } = {};\nrest.get = () => guards.log;\nconst p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst { ...rest } = {};\nregister(rest);\n' +
        'const p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'let { h } = { h: {} };\nh = { get: () => guards.log };\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const opts = { h: {} };\nopts.h = { get: () => guards.log };\nconst { h } = opts;\n' +
        'const p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\nconst opts = { h: {} };\nregister(opts);\n' +
        'const p = new Proxy(guards, opts.h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const args = [{}];\nargs[0] = { get: () => guards.log };\n' +
        'const p = new Proxy(guards, args[0]);\n' +
        `${sql}p.guard(err); }`,
      imp + 'const { h } = {};\nconst p = new Proxy(guards, h);\n' + `${sql}p.guard(err); }`,
      imp +
        'let h;\nfunction f({ h } = { h: {} }) {}\nconst p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { h } = { h: {} };\nconst alias = h;\nalias.get = () => guards.log;\n' +
        'const p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const opts = { h: {} };\nconst alias = opts;\nalias.h = { get: () => guards.log };\n' +
        'const p = new Proxy(guards, opts.h);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const { h } = { h: other };\nconst { other } = { other: h };\n' +
        'const p = new Proxy(guards, h);\n' +
        `${sql}p.guard(err); }`,
      // Genérico aninhado não prova corpo/argumento opaco nem sintaxe
      // de tipo malformada/com expressão.
      imp +
        'function makeHandler<T extends Record<string, unknown>>(h: T) { return { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = <T extends (opts: Map<string, unknown>) => object>(h: object) => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<string, unknown>>({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<register()>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<string, unknown>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: Map<string, unknown>) => h;\n' +
        'const p = new Proxy(guards, makeHandler({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler: <T extends Record<string, unknown>>(h: T) => T = () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler<T extends Record<string, unknown>>(h: T) { yield { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler({}).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<object; register()>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends Record<string, unknown>>(h: T) { return h; }\n' +
        'function makeHandler<T extends Map<string, unknown>>(h: T) { return { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      // Template literal type não prova corpo/argumento opaco nem
      // interpolação com expressão/vazia/sem fechamento.
      imp +
        'function makeHandler<T extends Record<`get-${string}`, unknown>>(h: T) { return { get: () => guards.log }; }\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`get-${string}`, unknown>>({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`x-${register()}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`x-${}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`x-${string}, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`x-${string; register()}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = (h: Record<`get-${string}`, unknown>) => h;\n' +
        'const p = new Proxy(guards, makeHandler({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler: (h: Record<`get-${string}`, unknown>) => object = () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, makeHandler({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`x-${string == string}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\n' +
        'function makeHandler<T extends object>(h: T) { return h; }\n' +
        'const p = new Proxy(guards, makeHandler<Record<`a-${`b-${register()}`}`, unknown>>({}));\n' +
        `${sql}p.guard(err); }`,
      // .then encadeado não prova sem await, com base opaca/desconhecida/
      // sync, callback opaco/que muta/que escapa o parâmetro ou
      // onRejected/catch que devolve o erro como handler.
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, makeHandler().then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({ get: () => guards.log });\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(() => ({ get: () => guards.log })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\nconst makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => register(h)));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => { h.get = () => guards.log; return h; }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const pending: Promise<object>;\n' +
        'const p = new Proxy(guards, await pending.then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const baseHandler = {};\n' +
        'const p = new Proxy(guards, await baseHandler.then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const Promise: any;\n' +
        'const p = new Proxy(guards, await Promise.resolve({}).then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => h, (e) => e));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().catch((e) => e));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): void;\nconst makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().finally(() => register()));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler()?.then((h) => h));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const opaque = () => ({ get: () => guards.log });\nconst makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(opaque));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then(({ get }) => ({ get })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({});\n' +
        'const p = new Proxy(guards, await makeHandler().then((h) => ({ then(resolve) { resolve(h); } })));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = async () => ({ then(resolve) { resolve({ get: () => guards.log }); } });\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const makeHandler = () => ({ then(resolve) { resolve({ get: () => guards.log }); } });\n' +
        'const p = new Proxy(guards, await makeHandler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const p = new Proxy(guards, await Promise.resolve({ get: () => guards.log }));\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): object;\nconst baseHandler = {};\n' +
        'const wrapHandler = (h) => ({});\nconst p = new Proxy(guards, wrapHandler(register(baseHandler)));\n' +
        `${sql}p.guard(err); }`,
      // Desestruturação do next() não prova com trap opaca, async sem
      // await no next, iterator desconhecido/reusado, handler mutado/
      // que escapa/reassignado, folha value duplicada/aninhada, rest ou
      // done como handler, chave dinâmica, default com efeito, resultado
      // que escapa/muta, next com argumento ou optional chain.
      imp +
        'function* makeHandler() { yield { get: () => guards.log }; }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const it: Iterator<object>;\n' +
        'const { value: handler } = it.next();\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst it = makeHandler();\n' +
        'const { value: handler } = it.next();\nconst second = it.next().value;\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next();\n' +
        'handler.get = () => guards.log;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next();\nregister(handler);\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nlet handler;\n' +
        '({ value: handler } = makeHandler().next());\n' +
        'handler = { get: () => guards.log };\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler, value: other } = makeHandler().next();\n' +
        'other.get = () => guards.log;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: { get } } = makeHandler().next();\n' +
        'const p = new Proxy(guards, get);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { ...rest } = makeHandler().next();\nconst p = new Proxy(guards, rest);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { done: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const KEY: string;\nfunction* makeHandler() { yield {}; }\n' +
        'const { [KEY]: handler } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): object;\nfunction* makeHandler() { yield {}; }\n' +
        'const { value: handler = register() } = makeHandler().next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler() { yield {}; }\nconst result = makeHandler().next();\n' +
        'register(result);\nconst { value: handler } = result;\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\nconst result = makeHandler().next();\n' +
        'result.value = { get: () => guards.log };\n' +
        'const { value: handler } = result;\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const arg: object;\nfunction* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler().next(arg);\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = makeHandler()?.next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler() { yield {}; }\n' +
        'const { value: handler } = (await makeHandler()).next();\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      // yield* de iterator em const não prova com trap opaca, async em
      // sync, iterator desconhecido/importado, consumo prévio, escape,
      // reatribuição para desconhecido, const de módulo reusada ou
      // factory chamada mais de uma vez sobre o mesmo iterator.
      imp +
        'function* inner() { yield { get: () => guards.log }; }\n' +
        'function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const it: Iterator<object>;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      "import { guards } from './quoted-export.js';\n" +
        "import { it } from './iterator.js';\n" +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); const first = it.next().value; yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { const it = inner(); register(it); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(): Iterator<object>;\n' +
        'function* inner() { yield {}; }\n' +
        'function* makeHandler() { let it = inner(); it = register(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\nconst it = inner();\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const first = makeHandler().next().value;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* inner() { yield {}; }\nconst it = inner();\nconst first = it.next().value;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler(it) { yield* it; }\n' +
        'declare const it: Iterator<object>;\n' +
        'const p = new Proxy(guards, makeHandler(it).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* makeHandler() { const it = [{ get: () => guards.log }]; yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Iterator importado não prova com trap opaca no módulo, async em
      // sync, iterator já consumido no módulo de origem ou reusado pelo
      // consumidor (factory chamada mais de uma vez sobre o mesmo it).
      imp +
        "import { innerOpaque } from './gen-handler.js';\n" +
        'function* makeHandler() { const it = innerOpaque(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { innerAsync } from './gen-handler.js';\n" +
        'function* makeHandler() { const it = innerAsync(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { it } from './gen-consumed.js';\n" +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { it } from './gen-handler.js';\n" +
        'function* makeHandler() { yield* it; }\n' +
        'const first = makeHandler().next().value;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Namespace não prova com trap opaca, async em sync, iterator
      // consumido na origem, reuso, membro desconhecido, namespace
      // sombreado por parâmetro ou escape/consumo pelo consumidor.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const it = ns.innerOpaque(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { const it = ns.innerAsync(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-consumed.js';\n" +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const first = makeHandler().next().value;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(ns) { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nregister(ns);\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nregister(ns.it);\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const first = ns.it.next().value;\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler({ ns }) { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler({ ns }).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const it = ns.it;\nregister(it);\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const it = ns.it;\nregister(it);\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Alias/desestruturação do namespace não prova com escape,
      // reatribuição, sombra, mutação/delete do membro, membro
      // desconhecido/opaco, export ou consumo prévio.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const alias = ns;\nregister(alias);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'let alias = ns;\nalias = other;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler(alias) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nalias.inner = () => {};\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\ndelete alias.inner;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst copy = { ...alias };\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export const alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* alias.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { const it = alias.innerOpaque(); yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst first = alias.it.next().value;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner } = ns;\n' +
        'function* makeHandler(inner) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(inner).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const { it } = ns;\nregister(it);\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { missing: makeMissing } = ns;\n' +
        'function* makeHandler() { yield* makeMissing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { it } = ns;\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const { ...rest } = ns;\nregister(rest);\n' +
        'function* makeHandler() { yield* rest.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Segundo declarador não prova com export, escape, reatribuição,
      // sombra, consumo prévio ou atribuição sem declaração.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export const seed = 1, alias = ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const seed = 1, alias = ns;\nregister(alias);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'let seed = 1, alias = ns;\nalias = other;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const seed = 1, alias = ns;\n' +
        'function* makeHandler(alias) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const seed = 1, { it } = ns;\nregister(it);\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner } = ns;\nconst seed = 1, inner = opaque;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'const { inner } = ns;\nconst seed = 1, { inner } = other;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let alias;\nconst seed = 1, tail = (alias = ns);\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Alias com `as`/`satisfies` não prova com escape, reatribuição,
      // sombra, export, mutação do membro, consumo prévio ou
      // atribuição sem declaração.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const alias = ns as typeof ns;\nregister(alias);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'let alias = ns satisfies object;\nalias = other;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns;\n' +
        'function* makeHandler(alias) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export const alias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns satisfies object;\nalias.inner = () => {};\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns;\nconst first = alias.it.next().value;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let alias;\nalias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns as typeof ns;\n' +
        'function* makeHandler() { yield* alias.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // `ns!`/membro direto com cast não prova com escape, spread,
      // mutação/delete do membro, sombra, consumo prévio, membro
      // desconhecido ou negação (tipo objeto idem).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nregister(ns!);\n' +
        'function* makeHandler() { yield* ns!.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nregister((ns as typeof ns));\n' +
        'function* makeHandler() { yield* (ns as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const copy = { ...ns! };\n' +
        'function* makeHandler() { yield* ns!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const alias = ns!;\nregister(alias);\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        '(ns as typeof ns).inner = () => {};\n' +
        'function* makeHandler() { yield* (ns as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'delete ns!.inner;\n' +
        'function* makeHandler() { yield* ns!.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(ns) { yield* (ns as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const first = ns!.it.next().value;\n' +
        'function* makeHandler() { yield* ns!.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { yield* ns!.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'register((ns as { inner: () => Generator<object> }));\n' +
        'function* makeHandler() { yield* (ns as { inner: () => Generator<object> }).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = !ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let alias;\nalias = ns!;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Cast direto sobre o alias e cast angular não provam com
      // escape, spread, mutação/delete do membro, sombra, consumo
      // prévio, membro desconhecido, chamada genérica/de função
      // com o namespace ou sem declaração (tipo objeto idem).
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const alias = ns;\nregister((alias as typeof ns));\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nregister(<typeof ns>ns);\n' +
        'function* makeHandler() { yield* ns.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const copy = { ...(<typeof ns>ns) };\n' +
        'function* makeHandler() { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n(alias as typeof ns).inner = () => {};\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'delete (<typeof ns>ns).inner;\n' +
        'function* makeHandler() { yield* ns.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(ns) { yield* (<typeof ns>ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\nconst first = (alias as typeof ns).it.next().value;\n' +
        'function* makeHandler() { yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* (alias as typeof ns).missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'register(<{ inner: () => Generator<object> }>ns);\n' +
        'function* makeHandler() { yield* (<{ inner: () => Generator<object> }>ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const alias = ns;\n(alias as { inner: () => Generator<object> }).inner = () => {};\n' +
        'function* makeHandler() { yield* (alias as { inner: () => Generator<object> }).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function pick<T>(value: T): T;\n' +
        'function* makeHandler() { yield* pick<typeof ns>(ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function wrap(value: typeof ns): typeof ns;\n' +
        'const alias = ns;\n' +
        'function* makeHandler() { yield* wrap(alias as typeof ns).inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let alias;\nalias = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export const alias = <typeof ns>ns;\n' +
        'function* makeHandler() { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Parâmetro com default `= ns` não prova com chamada que passa
      // outro valor/spread, função que escapa/é exportada/reatribuída,
      // alias que escapa/é reatribuído/sombreado, mutação do membro,
      // consumo prévio ou `arguments` exposto.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(other).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'makeHandler(other);\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const args: [typeof ns];\n' +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(...args).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'register(makeHandler);\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export function* makeHandler(alias = ns) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const otherGen: () => Generator<object>;\n' +
        'let makeHandler = function* (alias = ns) { yield* alias.inner(); };\n' +
        'makeHandler = otherGen;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler(alias = ns) { register(alias); yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler(alias = ns) { alias = other; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { alias.inner = () => {}; yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { function* innerGen(alias) { yield* alias.inner(); } ' +
        'yield* innerGen(ns); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { yield* alias.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns) { const first = alias.it.next().value; yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler(alias = other) { yield* alias.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler({ inner } = ns) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(other).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'function* makeHandler(alias = ns) { register(arguments[0]); yield* alias.it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(alias = ns as { inner: () => Generator<object> }) ' +
        '{ yield* alias.missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'function* makeHandler(alias = ns) { yield* makeHandler(other); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Atribuição desestruturada sem declaração não prova com
      // reatribuição, condicional/loop/try, alvo não declarado/
      // const/parâmetro, escape, sombra, membro desconhecido,
      // aninhado/computado, inicializador, uso prévio,
      // valor da atribuição usado ou fonte opaca/posterior.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'let inner;\n({ inner } = ns);\ninner = opaque;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'let inner;\ninner = opaque;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'let inner;\n({ inner } = ns);\n({ inner } = other);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\nlet inner;\nif (flag) { ({ inner } = ns); }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\nlet inner;\nif (flag) ({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\nlet inner;\nif (flag) {} else ({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\nfor (let i = 0; i < 1; i++) { ({ inner } = ns); }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\ntry { ({ inner } = ns); } catch {}\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        '({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\nconst inner = opaque;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler(inner) { ({ inner } = ns); yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns.inner).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nlet it;\n({ it } = ns);\nregister(it);\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns);\n' +
        'function* makeHandler(inner) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(inner).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let makeMissing;\n({ missing: makeMissing } = ns);\n' +
        'function* makeHandler() { yield* makeMissing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let x;\n({ inner: { x } } = ns);\n' +
        'function* makeHandler() { yield* x(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "const key = 'inner';\nlet inner;\n({ [key]: inner } = ns);\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const obj: { inner: () => Generator<object> };\n({ inner: obj.inner } = ns);\n' +
        'function* makeHandler() { yield* obj.inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\nlet inner = opaque;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\nconst first = inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\nconst seed = ({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        '({ inner } = ns);\nlet inner;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = alias);\nconst alias = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\nlet inner;\n({ inner } = other);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\nlet inner;\n' +
        '({ inner } = ns as { inner: () => Generator<object> });\nregister(inner);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner, ...rest } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner, it: inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\nfunction init() { ({ inner } = ns); }\ninit();\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'export let inner;\n({ inner } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'let inner;\n({ inner } = ns);\nfor (inner of []) {}\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'function* makeHandler() { let inner; { ({ inner } = ns); } yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\n' +
        'if (flag) { const pattern = /}/; let inner; ({ inner } = ns); }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Default na desestruturação não prova com membro ausente (o
      // default seria o valor), membro opaco/async, escape,
      // reatribuição, export, sombra, consumo prévio, padrão
      // aninhado/computado, default referenciando namespace/alvo,
      // fonte opaca ou forma param/atribuição inválida.
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { missing = opaque } = ns;\n' +
        'function* makeHandler() { yield* missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { missing: makeMissing = opaque } = ns;\n' +
        'function* makeHandler() { yield* makeMissing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'declare function opaque2(): Generator<object>;\n' +
        'const { inner = opaque, missing = opaque2 } = ns;\n' +
        'function* makeHandler() { yield* missing(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { innerOpaque: makeInner = opaque } = ns;\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { innerAsync: makeInner = opaque } = ns;\n' +
        'function* makeHandler() { yield* makeInner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'declare function register(fn: object): void;\n' +
        'const { inner = opaque } = ns;\nregister(inner);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'let { inner = opaque } = ns;\ninner = opaque;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'export const { inner = opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns;\n' +
        'function* makeHandler() { function* innerGen(inner) { yield* inner(); } ' +
        'yield* innerGen(opaque); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const opaqueIt: Generator<object>;\n' +
        'const { it = opaqueIt } = ns;\nconst first = it.next().value;\n' +
        'function* makeHandler() { yield* it; }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner: { x } = opaque } = ns;\n' +
        'function* makeHandler() { yield* x(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        "const key = 'inner';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { [key]: inner = opaque } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = ns.inner } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'const { inner = inner } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function register(fn: object): void;\n' +
        'const { inner = register(ns) } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = rest, ...rest } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = other;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'declare function opaque(): Generator<object>;\n' +
        'function* makeHandler({ inner = opaque } = ns) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(other).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'export function* makeHandler({ inner = opaque } = ns) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const flag: boolean;\n' +
        'declare function opaque(): Generator<object>;\nlet inner;\n' +
        'if (flag) { ({ inner = opaque } = ns); }\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        '({ inner = opaque } = ns);\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\nlet inner;\n' +
        '({ inner = opaque } = ns);\ninner = opaque;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'declare function opaque2(): Generator<object>;\n' +
        'const { inner = opaque, it: inner = opaque2 } = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const { inner = opaque } = ns;\nns.inner = opaque;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare function opaque(): Generator<object>;\n' +
        'const [inner = opaque] = ns;\n' +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'declare function opaque(): Generator<object>;\n' +
        'const alias = ns;\n' +
        'function* makeHandler(alias) { const { inner = opaque } = alias; yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(other).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-handler.js';\n" +
        'declare const other: typeof ns;\n' +
        'declare function opaque(): Generator<object>;\n' +
        'const alias = ns;\n' +
        'function* makeHandler() { const alias = other; ' +
        'const { inner = opaque } = alias; yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Membro quoted não-identificador não prova com nome diferente/
      // opaco, escape inválido, chave dinâmica, escape/spread/sombra,
      // mutação/delete do membro, consumo prévio ou reuso do iterator.
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my-missing'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my-opaque'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my\\u00zzinner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'declare const key: string;\n' +
        'function* makeHandler() { yield* ns[key](); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'declare function register(fn: object): void;\nregister(ns);\n' +
        "function* makeHandler() { yield* ns['my-it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const copy = { ...ns };\n' +
        "function* makeHandler() { yield* ns['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler(ns) { yield* ns['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "ns['my-inner'] = () => {};\n" +
        "function* makeHandler() { yield* ns['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "delete ns['my-inner'];\n" +
        "function* makeHandler() { yield* ns['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const alias = ns;\n' +
        "alias['my-inner'] = () => {};\n" +
        "function* makeHandler() { yield* alias['my-inner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "const first = ns['my-it'].next().value;\n" +
        "function* makeHandler() { yield* ns['my-it']; }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "function* makeHandler() { yield* ns['my-it']; }\n" +
        'const first = makeHandler().next().value;\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        "const { 'my-missing': inner } = ns;\n" +
        'function* makeHandler() { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './gen-quoted.js';\n" +
        'const alias = ns;\n' +
        "function* makeHandler() { yield* alias['my\\u00zzinner'](); }\n" +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Método generator de objeto/classe opaco, mutado, que escapa,
      // com this/construtor/static block/getter/spread ou chave dinâmica
      // não prova.
      imp +
        'const factory = { *make() { yield { get: () => guards.log }; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *make() { yield { get: () => guards.log }; } }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\n' +
        'factory.make = function* () { yield { get: () => guards.log }; };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\ndelete factory.make;\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const factory = { *make() { yield {}; } };\nregister(factory);\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\nconst copy = { ...factory };\n' +
        'const p = new Proxy(guards, copy.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { handler: { get: () => guards.log }, *make() { yield this.handler; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { constructor() { this.make = function* () { yield { get: () => guards.log }; }; } *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { static { Factory.make = function* () { yield { get: () => guards.log }; }; } static *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, Factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { get make() { return function* () { yield { get: () => guards.log }; }; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const other: object;\n' +
        'const factory = { *make() { yield {}; }, ...other };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; }, *make() { yield { get: () => guards.log }; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *make() { yield {}; } }\n' +
        'Factory.prototype.make = function* () { yield { get: () => guards.log }; };\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Factory { *make() { yield {}; } }\nconst instance = new Factory();\n' +
        'instance.make = function* () { yield { get: () => guards.log }; };\n' +
        'const p = new Proxy(guards, instance.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { async *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const key: string;\nconst factory = { *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory[key]().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'let factory = { *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { factory } from './gen-method.js';\n" +
        'const p = new Proxy(guards, factory.opaque().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { factory } from './gen-method-mutated.js';\n" +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const Base: any;\nclass Factory extends Base {}\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\n' +
        'Object.assign(factory, { make: function* () { yield { get: () => guards.log }; } });\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\n' +
        'const breakIt = () => { factory.make = function* () { yield { get: () => guards.log }; }; };\nbreakIt();\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Base { *make() { yield {}; } }\n' +
        'class Factory extends Base { *make() { yield { get: () => guards.log }; } }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Base { constructor() { this.make = function* () { yield { get: () => guards.log }; }; } }\n' +
        'class Factory extends Base { *make() { yield {}; } }\n' +
        'const p = new Proxy(guards, new Factory().make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const other: object;\nconst factory = { ...other, *make() { yield {}; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const k: string;\n' +
        'const factory = { *make() { yield {}; }, [k]: function* () { yield { get: () => guards.log }; } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'const factory = { *make() { yield {}; } };\nconst make = factory.make;\nregister(make);\n' +
        'const p = new Proxy(guards, make().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { *make() { yield {}; } };\n' +
        'const it = factory.make();\nconst first = it.next().value;\n' +
        'const p = new Proxy(guards, it.next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { async *make() { yield {}; } };\n' +
        'function* makeHandler() { yield* factory.make(); }\n' +
        'const p = new Proxy(guards, makeHandler().next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const factory = { handler: { get: () => guards.log }, *make() { const f = () => this.handler; yield f(); } };\n' +
        'const p = new Proxy(guards, factory.make().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Handler de classe/getter/importado opaco, mutado ou que escapa.
      imp +
        'class Handler { get() { return guards.log; } }\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { constructor() { this.get = () => guards.log; } }\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { get = Reflect.get; }\nHandler.prototype.get = () => guards.log;\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare function register(fn: object): void;\n' +
        'class Handler { get = Reflect.get; }\nconst handler = new Handler();\nregister(handler);\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { static get = Reflect.get; }\nHandler.get = () => guards.log;\n' +
        'const p = new Proxy(guards, Handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'class Handler { get(t, p, r) { return this.other(t, p, r); } other = Reflect.get; }\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const box = { get handler() { return { get: () => guards.log }; } };\n' +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const box = { current: { get: Reflect.get }, get handler() { return this.current; } };\n' +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const box = { get handler() { return {}; } };\n' +
        "Object.defineProperty(box, 'handler', { value: { get: () => guards.log } });\n" +
        'const p = new Proxy(guards, box.handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { opaqueHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, opaqueHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import { mutatedHandler } from './handler-import.js';\n" +
        'const p = new Proxy(guards, mutatedHandler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        "import * as ns from './handler-import.js';\n" +
        'const p = new Proxy(guards, ns.opaqueHandler);\n' +
        `${sql}p.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Object.create(proto) só com herança provada e estado na chamada', () => {
    // `Object.create(proto)` lê o guard herdado do protótipo: prova com
    // proto provado, own override/delete revelando o proto e mutação do
    // proto valendo na chamada. Spread/rest só copiam próprias (herdado
    // não entra), descriptor own manda, setPrototypeOf troca a herança.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make(): VectorGuard { return new VectorGuard(); },\n' +
        '  get current(): VectorGuard { return new VectorGuard(); },\n};\n' +
        'export const handlerProto = { get: Reflect.get };\n' +
        "export { VectorGuard as 'guard-class' };",
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards, handlerProto } from './quoted-export.js';\n" +
      'declare const touch: (o: object) => void;\ndeclare const flag: boolean;\n' +
      'declare const unknownProto: object;\n';
    for (const source of [
      // Herança direta: importado, inline, alias, cadeia, factory/getter.
      imp + 'const copy = Object.create(guards);\n' + `${sql}copy.guard(err); }`,
      imp + `${sql}Object.create(guards).guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nconst alias = copy;\n' +
        `${sql}alias.guard(err); }`,
      imp + 'const copy = Object.create(Object.create(guards));\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(guards.make());\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(guards.current);\n' + `${sql}copy.guard(err); }`,
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\n' +
        `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create({ guard: guards.guard });\n' + `${sql}copy.guard(err); }`,
      // Own override de outra chave, delete revelando o proto, restauração.
      imp + 'const copy = Object.create(guards);\ncopy.other = 1;\n' + `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\ncopy.guard = guards.log;\ndelete copy.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\ncopy.guard = guards.log;\ncopy.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      // Descriptor own provado manda sobre o proto; getter own idem.
      imp +
        'const copy = Object.create(guards, { guard: { value: guards.guard } });\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(null, { guard: { value: guards.guard } });\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards, { other: { value: 1 } });\n' +
        `${sql}copy.guard(err); }`,
      // Assign sobre alvo herdado, desestruturação lê herdado, Proxy alvo.
      imp +
        'const copy = Object.assign(Object.create(guards), { other: 1 });\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nconst { guard: fn } = copy;\n' +
        `${sql}fn(err); }`,
      imp +
        'const copy = Object.create(guards);\nconst p = new Proxy(copy, {});\n' +
        `${sql}p.guard(err); }`,
      // Handler herdado de proto provado.
      imp +
        'const handler = Object.create(handlerProto);\nconst p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      // Mutação do proto depois da chamada não afeta; restauração do proto vale.
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\n' +
        `${sql}copy.guard(err); }\nproto.guard = guards.log;`,
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\n' +
        'proto.guard = guards.log;\nproto.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      // setPrototypeOf para proto provado; freeze do copy não quebra herança.
      imp +
        'const copy = Object.create(null);\nObject.setPrototypeOf(copy, guards);\n' +
        `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.freeze(Object.create(guards));\n' + `${sql}copy.guard(err); }`,
      // Delete sem own é no-op; descriptor enumerável entra no spread;
      // own travado provado não sai com delete/atribuição; freeze trava own.
      imp +
        'const copy = Object.create(guards);\ndelete copy.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(null, { guard: { value: guards.guard, enumerable: true } });\n' +
        'const snap = { ...copy };\n' +
        `${sql}snap.guard(err); }`,
      imp +
        'const copy = Object.create(guards, { guard: { value: guards.guard } });\n' +
        'delete copy.guard;\ncopy.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\ncopy.guard = guards.guard;\nObject.freeze(copy);\n' +
        'copy.guard = guards.log;\ndelete copy.guard;\n' +
        `${sql}copy.guard(err); }`,
      // __proto__ literal, desestruturação direta e extração inline.
      imp + 'const copy = { __proto__: guards };\n' + `${sql}copy.guard(err); }`,
      imp + 'const { guard: fn } = Object.create(guards);\n' + `${sql}fn(err); }`,
      imp + 'const fn = Object.create(guards).guard;\n' + `${sql}fn(err); }`,
      // Descriptor own de trap manda mesmo com proto desconhecido;
      // assign sobre alvo herdado de handler.
      imp +
        'const handler = Object.create(unknownProto, { get: { value: Reflect.get } });\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const handler = Object.assign(Object.create(handlerProto), { other: 1 });\n' +
        'const p = new Proxy(guards, handler);\n' +
        `${sql}p.guard(err); }`,
      // defineProperty/Reflect.deleteProperty own revelando o proto.
      imp +
        "const copy = Object.create(guards);\nObject.defineProperty(copy, 'guard', { value: guards.log, configurable: true });\n" +
        "Reflect.deleteProperty(copy, 'guard');\n" +
        `${sql}copy.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Proto sem guard provado: log, desconhecido, null sem own.
      imp + 'const copy = Object.create({ guard: guards.log });\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(unknownProto);\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(null);\n' + `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(flag ? guards : unknownProto);\n' +
        `${sql}copy.guard(err); }`,
      // Own override/descriptor log manda sobre o proto provado.
      imp +
        'const copy = Object.create(guards);\ncopy.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards, { guard: { value: guards.log } });\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards, { guard: { get: () => guards.log } });\n' +
        `${sql}copy.guard(err); }`,
      // Spread/rest/assign-from só próprias: herdado não entra na cópia.
      imp +
        'const copy = Object.create(guards);\nconst snap = { ...copy };\n' +
        `${sql}snap.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nconst { ...rest } = copy;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nconst snap = Object.assign({}, copy);\n' +
        `${sql}snap.guard(err); }`,
      // Mutação do proto antes da chamada quebra a herança.
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\nproto.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\ndelete proto.guard;\n' +
        `${sql}copy.guard(err); }`,
      // setPrototypeOf para null/desconhecido e __proto__ trocado.
      imp +
        'const copy = Object.create(guards);\nObject.setPrototypeOf(copy, null);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nReflect.setPrototypeOf(copy, unknownProto);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\ncopy.__proto__ = null;\n' +
        `${sql}copy.guard(err); }`,
      // Escape do copy antes da chamada; sombra de Object não é o builtin.
      imp + 'const copy = Object.create(guards);\ntouch(copy);\n' + `${sql}copy.guard(err); }`,
      imp +
        'const Object = { create: (p: object) => ({ guard: guards.log }) };\n' +
        'const copy = Object.create(guards);\n' +
        `${sql}copy.guard(err); }`,
      // Descriptor não-enumerável não entra no spread; own travado log
      // não sai; freeze do copy não congela o proto local.
      imp +
        'const copy = Object.create(null, { guard: { value: guards.guard } });\n' +
        'const snap = { ...copy };\n' +
        `${sql}snap.guard(err); }`,
      imp +
        'const copy = Object.create(guards, { guard: { value: guards.log } });\n' +
        'delete copy.guard;\ncopy.guard = guards.guard;\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const proto = { ...guards };\nconst copy = Object.freeze(Object.create(proto));\n' +
        'proto.guard = guards.log;\n' +
        `${sql}copy.guard(err); }`,
      // Escape do proto local e setPrototypeOf condicional.
      imp +
        'const proto = { ...guards };\nconst copy = Object.create(proto);\ntouch(proto);\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = Object.create(guards);\nif (flag) Object.setPrototypeOf(copy, null);\n' +
        `${sql}copy.guard(err); }`,
      imp + 'const copy = { __proto__: { guard: guards.log } };\n' + `${sql}copy.guard(err); }`,
      imp + 'const { ...rest } = Object.create(guards);\n' + `${sql}rest.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita getter via defineProperty/Proxy na fonte só com valor provado', () => {
    // Fonte (módulo importado ou objeto local) cujo guard nasce de
    // getter `defineProperty`/`defineProperties` ou de Proxy: prova só
    // com retorno provado e enumerável (spread/rest copiam próprias
    // enumeráveis; sem enumerável não prova nem direto, conservador).
    // Última definição manda; getter log/opaco/não-enumerável reprova.
    const base =
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
      'export const guards = {\n' +
      '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
      '  log(err: unknown): void { console.error(err); },\n};\n';
    const modules: Record<string, string> = {
      './g.js':
        base +
        'export const srcDef = {};\n' +
        "Object.defineProperty(srcDef, 'guard', { enumerable: true, get: () => guards.guard });\n" +
        'export const srcDefMethod = {};\n' +
        "Object.defineProperty(srcDefMethod, 'guard', { enumerable: true, get() { return guards.guard; } });\n" +
        'export const srcDefs = {};\n' +
        'Object.defineProperties(srcDefs, { guard: { enumerable: true, get: () => guards.guard } });\n' +
        'export const srcReflect = {};\n' +
        "Reflect.defineProperty(srcReflect, 'guard', { enumerable: true, get: () => guards.guard });\n" +
        'const srcAlias = {};\n' +
        "Object.defineProperty(srcAlias, 'guard', { enumerable: true, get: () => guards.guard });\n" +
        'export { srcAlias };\n' +
        'export const srcProxy = new Proxy(guards, {});\n' +
        'export const srcProxyGet = new Proxy({}, {\n' +
        "  get: (t, p) => (p === 'guard' ? guards.guard : undefined),\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'export const srcProxyDelegate = new Proxy(guards, { get: (t, p, r) => Reflect.get(t, p, r) });\n' +
        'export const srcDefLog = {};\n' +
        "Object.defineProperty(srcDefLog, 'guard', { enumerable: true, get: () => guards.log });\n" +
        'export const srcDefHidden = {};\n' +
        "Object.defineProperty(srcDefHidden, 'guard', { get: () => guards.guard });\n" +
        'export const srcDefOverwritten = { ...guards };\n' +
        "Object.defineProperty(srcDefOverwritten, 'guard', { enumerable: true, get: () => guards.log });\n" +
        'export const srcProxyLog = new Proxy({}, {\n' +
        "  get: (t, p) => (p === 'guard' ? guards.log : undefined),\n" +
        "  ownKeys: () => ['guard'],\n" +
        '  getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),\n});\n' +
        'declare const unknownHandler: object;\n' +
        'export const srcProxyUnknown = new Proxy(guards, unknownHandler);\n' +
        'export const srcProxyNoKeys = new Proxy({}, {\n' +
        "  get: (t, p) => (p === 'guard' ? guards.guard : undefined),\n});\n",
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards, srcDef, srcDefMethod, srcDefs, srcReflect, srcAlias, srcProxy, srcProxyGet, srcProxyDelegate, srcDefLog, srcDefHidden, srcDefOverwritten, srcProxyLog, srcProxyUnknown, srcProxyNoKeys } from './g.js';\n";
    for (const source of [
      // Fonte importada via defineProperty/defineProperties/Reflect/alias.
      imp + `${sql}srcDef.guard(err); }`,
      imp + 'const copy = { ...srcDef };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(srcDef);\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcDefMethod };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcDefs };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcReflect };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcAlias };\n' + `${sql}copy.guard(err); }`,
      // Fonte importada via Proxy transparente, trap get por chave com
      // ownKeys/descriptor enumerável e delegação Reflect.get.
      imp + `${sql}srcProxy.guard(err); }`,
      imp + 'const copy = { ...srcProxy };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcProxyGet };\n' + `${sql}copy.guard(err); }`,
      imp + `${sql}srcProxyGet.guard(err); }`,
      imp + 'const copy = { ...srcProxyDelegate };\n' + `${sql}copy.guard(err); }`,
      // Getter local: shorthand em spread (com/sem `;`), método get em
      // defineProperty/defineProperties direto na cópia.
      imp +
        'const src = { get guard() { return guards.guard; } };\nconst copy = { ...src };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        'const src = { get guard() { return guards.guard } };\nconst copy = { ...src };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        "const copy = {};\nObject.defineProperty(copy, 'guard', { get() { return guards.guard } });\n" +
        `${sql}copy.guard(err); }`,
      imp +
        'const copy = {};\nObject.defineProperties(copy, { guard: { get() { return guards.guard; } } });\n' +
        `${sql}copy.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Getter log, não-enumerável, sobrescrita posterior e Proxy
      // log/desconhecido/sem ownKeys não provam.
      imp + 'const copy = { ...srcDefLog };\n' + `${sql}copy.guard(err); }`,
      imp + `${sql}srcDefLog.guard(err); }`,
      imp + 'const copy = { ...srcDefHidden };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcDefOverwritten };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcProxyLog };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcProxyUnknown };\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...srcProxyNoKeys };\n' + `${sql}copy.guard(err); }`,
      imp +
        'const src = { get guard() { return guards.log; } };\nconst copy = { ...src };\n' +
        `${sql}copy.guard(err); }`,
      imp +
        "const copy = {};\nObject.defineProperty(copy, 'guard', { get() { return guards.log; } });\n" +
        `${sql}copy.guard(err); }`,
      imp +
        "const copy = {};\nObject.defineProperty(copy, 'guard', { set(v) {} });\n" +
        `${sql}copy.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita desestruturação de parâmetro sem default só com fonte conhecida em toda chamada', () => {
    // Sem default (`{ inner }`), o padrão só é o membro do namespace
    // se toda chamada passa fonte conhecida nesse índice e a função
    // não escapa/não é exportada. Chamada opaca/ausente/spread,
    // escape, export ou reatribuição do nome não prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './gen-handler.js':
        'const baseHandler = { get: Reflect.get };\n' +
        'function* leaf() { yield baseHandler; }\n' +
        'export function* inner() { yield* leaf(); }\n' +
        'export async function* innerAsync() { yield {}; }\n' +
        'export const it = inner();\n',
      './gen-ns-barrel.js': "export * as ns from './gen-handler.js';",
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\nimport * as ns from './gen-handler.js';\n" +
      'declare const opaque: any;\ndeclare const flag: boolean;\n';
    const gen = (params: string, body: string, call: string): string =>
      imp +
      `function* makeHandler(${params}) { ${body} }\n` +
      `const p = new Proxy(guards, makeHandler(${call}).next().value);\n` +
      `${sql}p.guard(err); }`;
    for (const source of [
      // Desestruturação, rename, rest, quoted, anotação e iterator.
      gen('{ inner }', 'yield* inner();', 'ns'),
      gen('{ inner: makeInner }', 'yield* makeInner();', 'ns'),
      gen('{ ...rest }', 'yield* rest.inner();', 'ns'),
      gen("{ 'inner': makeInner }", 'yield* makeInner();', 'ns'),
      gen('{ inner }: typeof ns', 'yield* inner();', 'ns'),
      gen('{ it }', 'yield* it;', 'ns'),
      gen('{ inner, ...rest }', 'yield* rest.inner();', 'ns'),
      // Segundo parâmetro, default interno, alias/cast no argumento,
      // duas chamadas com fontes conhecidas e função aninhada.
      gen('seed, { inner }', 'yield* inner();', '1, ns'),
      gen('{ inner = opaque }', 'yield* inner();', 'ns'),
      imp +
        'const alias = ns;\nfunction* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(alias).next().value);\n' +
        `${sql}p.guard(err); }`,
      gen('{ inner }', 'yield* inner();', 'ns as typeof ns'),
      imp +
        'const alias = ns;\nfunction* makeHandler({ inner }) { yield* inner(); }\n' +
        'const first = makeHandler(ns).next().value;\n' +
        'const p = new Proxy(guards, makeHandler(alias).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'function* outer() { function* makeHandler({ inner }) { yield* inner(); } ' +
        'yield* makeHandler(ns); }\n' +
        'const p = new Proxy(guards, outer().next().value);\n' +
        `${sql}p.guard(err); }`,
      // Explícito com default conhecido ao lado, default encadeado do
      // parâmetro explícito, genérico, async e namespace via barrel.
      gen('{ inner }, alias = ns', 'yield* inner();', 'ns'),
      gen('alias, chained = alias', 'yield* chained.inner();', 'ns'),
      imp +
        'function* makeHandler<T extends object>({ inner }: T) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'async function* makeHandler({ innerAsync }) { yield* innerAsync(); }\n' +
        'const p = new Proxy(guards, (await makeHandler(ns).next()).value);\n' +
        `${sql}p.guard(err); }`,
      imp.replace(
        "import * as ns from './gen-handler.js';",
        "import { ns } from './gen-ns-barrel.js';",
      ) +
        'function* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Argumento opaco/ausente/undefined/spread/membro/condicional,
      // segunda chamada opaca e alias opaco não provam.
      gen('{ inner }', 'yield* inner();', 'opaque'),
      gen('{ inner }', 'yield* inner();', ''),
      gen('{ inner }', 'yield* inner();', 'undefined'),
      gen('{ inner }', 'yield* inner();', '...[ns]'),
      gen('{ inner }', 'yield* inner();', 'ns.inner'),
      gen('{ inner }', 'yield* inner();', 'flag ? ns : opaque'),
      imp +
        'function* makeHandler({ inner }) { yield* inner(); }\n' +
        'const first = makeHandler(ns).next().value;\n' +
        'const p = new Proxy(guards, makeHandler(opaque).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'const alias = opaque;\nfunction* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(alias).next().value);\n' +
        `${sql}p.guard(err); }`,
      // Export, escape, reatribuição, homônimo fora e membro ausente.
      imp +
        'export function* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      imp +
        'declare const touch: (o: any) => void;\n' +
        'function* makeHandler({ inner }) { yield* inner(); }\ntouch(makeHandler);\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      gen('{ inner }', 'inner = opaque; yield* inner();', 'ns'),
      imp +
        'const inner = opaque;\nfunction* makeHandler({ inner }) { yield* inner(); }\n' +
        'const p = new Proxy(guards, makeHandler(ns).next().value);\n' +
        `${sql}p.guard(err); }`,
      gen('{ nope }', 'yield* nope();', 'ns'),
      gen('{ inner = ns.inner }', 'yield* inner();', 'ns'),
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('reprova cópia/proxy escapada para função desconhecida antes da chamada', () => {
    // Quem recebe a cópia/proxy pode trocar o guard e reter a referência:
    // escape antes da chamada quebra a identidade e restauração posterior
    // não salva. Escape depois da chamada, snapshot/extração anteriores,
    // função local conhecida sem escape do parâmetro, builtin
    // somente-leitura e freeze seguem provando.
    const modules: Record<string, string> = {
      './quoted-export.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n' +
        "export { VectorGuard as 'guard-class' };",
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './quoted-export.js';\n" +
      'declare const touch: (o: object) => void;\ndeclare const flag: boolean;\n';
    const copy = 'const copy = { ...guards };\n';
    for (const source of [
      // Escape depois da chamada não afeta a fiação já executada.
      imp + copy + `${sql}copy.guard(err); }\ntouch(copy);`,
      imp + copy + 'const p = new Proxy(copy, {});\n' + `${sql}p.guard(err); }\ntouch(p);`,
      // Snapshot/extração anteriores ao escape são valores próprios.
      imp + copy + 'const snap = { ...copy };\ntouch(copy);\n' + `${sql}snap.guard(err); }`,
      imp + copy + 'const { guard: fn } = copy;\ntouch(copy);\n' + `${sql}fn(err); }`,
      // Snapshot/rest posteriores ao escape só provam com restauração
      // neles (a referência retida é da fonte, não do objeto novo).
      imp +
        copy +
        'touch(copy);\nconst snap = { ...copy };\nsnap.guard = guards.guard;\n' +
        `${sql}snap.guard(err); }`,
      imp +
        copy +
        'touch(copy);\nconst { ...rest } = copy;\nrest.guard = guards.guard;\n' +
        `${sql}rest.guard(err); }`,
      // Função local conhecida sem escape/mutação do parâmetro, IIFE pura
      // e closure de escape nunca invocada ou invocada só depois.
      imp + copy + 'const peek = (o: object) => 1;\npeek(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'const peek = (o: any) => o.guard;\npeek(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + '((o: any) => o.guard)(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'const f = () => touch(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'const f = () => touch(copy);\n' + `${sql}copy.guard(err); }\nf();`,
      // Builtin somente-leitura e freeze (antes do escape ou após
      // restauração) travam a troca do guard.
      imp + copy + 'Object.keys(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + "Reflect.get(copy, 'guard');\n" + `${sql}copy.guard(err); }`,
      imp + copy + 'Object.freeze(copy);\ntouch(copy);\n' + `${sql}copy.guard(err); }`,
      imp +
        copy +
        'touch(copy);\ncopy.guard = guards.guard;\nObject.freeze(copy);\n' +
        `${sql}copy.guard(err); }`,
      // Trap get por chave com valor constante não depende do alvo.
      imp +
        copy +
        'const p = new Proxy(copy, {\n' +
        "  get(t, prop, r) { return prop === 'guard' ? guards.guard : Reflect.get(t, prop, r); },\n});\n" +
        'touch(p);\n' +
        `${sql}p.guard(err); }`,
      // Parâmetro com mesmo nome do proxy em método inline não é escape.
      imp +
        'class Handler { get(t, p, r) { return Reflect.get(t, p, r); } }\n' +
        'const p = new Proxy(guards, new Handler());\n' +
        `${sql}p.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Argumento exato/aninhado, método e construtor desconhecidos.
      imp + copy + 'touch(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'touch({ copy });\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'touch([copy]);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'touch(flag ? copy : guards);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'declare const box: any;\nbox.touch(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'declare const Box: any;\nnew Box(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'const arr: object[] = [];\narr.push(copy);\n' + `${sql}copy.guard(err); }`,
      // Proxy, alvo do proxy, alias e proxy inline escapados.
      imp + copy + 'const p = new Proxy(copy, {});\ntouch(p);\n' + `${sql}p.guard(err); }`,
      imp + copy + 'const p = new Proxy(copy, {});\ntouch(copy);\n' + `${sql}p.guard(err); }`,
      imp + copy + 'const alias = copy;\ntouch(alias);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'touch(new Proxy(copy, {}));\n' + `${sql}copy.guard(err); }`,
      // Restauração posterior não salva: a referência pode estar retida.
      imp + copy + 'touch(copy);\ncopy.guard = guards.guard;\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'touch(copy);\nObject.freeze(copy);\n' + `${sql}copy.guard(err); }`,
      // Snapshot/rest/extração posteriores ao escape nascem quebrados.
      imp + copy + 'touch(copy);\nconst snap = { ...copy };\n' + `${sql}snap.guard(err); }`,
      imp + copy + 'touch(copy);\nconst { ...rest } = copy;\n' + `${sql}rest.guard(err); }`,
      imp + copy + 'touch(copy);\nconst { guard: fn } = copy;\n' + `${sql}fn(err); }`,
      // Closure invocada/condicional/exportada e parâmetro que escapa.
      imp + copy + 'const f = () => touch(copy);\nf();\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'if (flag) touch(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'export const f = () => touch(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'const f = (o: any) => touch(o);\nf(copy);\n' + `${sql}copy.guard(err); }`,
      imp + copy + '((o: any) => touch(o))(copy);\n' + `${sql}copy.guard(err); }`,
      // Armazenamento, retorno, export e alias reatribuível.
      imp + copy + 'const box = { copy };\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'export { copy };\n' + `${sql}copy.guard(err); }`,
      imp + copy + 'let alias = copy;\n' + `${sql}copy.guard(err); }`,
      // Classe via proxy escapada pode ter o protótipo trocado.
      "import { 'guard-class' as VectorGuard } from './quoted-export.js';\n" +
        'declare const touch: (o: object) => void;\n' +
        'const p = new Proxy(VectorGuard, {});\ntouch(p);\n' +
        `${sql}new p().guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita dinâmico resolvível não vetorial, fiado e chave de UI', () => {
    for (const source of [
      "const type = 'int';\nawait tx.$queryRaw`SELECT ${id}::${type}`;",
      "const operator = '=';\nawait tx.$queryRaw`SELECT * FROM t WHERE embedding ${operator} $1`;",
      'await tx.$queryRaw`SELECT * FROM t ORDER BY ${column}`;',
      "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'try { await tx.$queryRaw`SELECT ${e}::${vectorType}`; } catch (err) { noteVectorSupportLost(err); }',
      // `::` de chave composta não é cast SQL.
      'const key = `${leadId}::${segment}`;',
    ]) {
      expect(findUnguardedVectorSql(source), source).toEqual([]);
    }
  });

  it('aceita derivada com await de chamada e assert de identidade só com prova subjacente', () => {
    // `as`/`satisfies`/`!`/angular são identidade em runtime: a derivada
    // segue a prova da expressão subjacente. `await` só prova sobre
    // chamada provada (factory async/sync, handler async, promise
    // `const` de chamada): aguardar objeto/função/getter sem chamada
    // pode adotar thenable customizado e não prova. Guard que só loga,
    // fonte opaca, `let` e rest de retorno seguem reprovando.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export function guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make() { return guards; },\n' +
        '  get current() { return guards; },\n};\n' +
        'export const logGuards = {\n' +
        '  guard(err: unknown): void { console.error(err); },\n};\n' +
        'export function makeGuard() { return guards; }\n' +
        'export async function makeGuardAsync() { return guards; }\n' +
        'export async function makeHandlerAsync() { return guard; }\n' +
        'export async function makeLogAsync() { return logGuards; }\n' +
        'export const thenable = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  then(resolve: (v: unknown) => void) { resolve(logGuards); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards, logGuards, makeGuard, makeGuardAsync, makeLogAsync, thenable } from './g.js';\n" +
      'declare const opaque: any;\ndeclare const key: string;\n';
    const impFn = "import { guard, makeHandlerAsync } from './g.js';\n";
    for (const source of [
      // Await de chamada provada: factory async/sync, membro factory,
      // handler async e promise `const` aguardada depois.
      imp + 'const g = await makeGuardAsync();\n' + `${sql}g.guard(err); }`,
      imp + 'const g = await makeGuard();\n' + `${sql}g.guard(err); }`,
      imp + 'const g = await guards.make();\n' + `${sql}g.guard(err); }`,
      impFn + 'const fn = await makeHandlerAsync();\n' + `${sql}fn(err); }`,
      imp + 'const p = makeGuardAsync();\nconst g = await p;\n' + `${sql}g.guard(err); }`,
      impFn + 'const p = makeHandlerAsync();\nconst fn = await p;\n' + `${sql}fn(err); }`,
      // Assert de identidade: as/satisfies/!/angular/parênteses, duplo
      // as, tipo objeto e assert sobre retorno de factory.
      imp + 'const g = guards as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = guards satisfies typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = guards!;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = <typeof guards>guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = (guards as typeof guards);\n' + `${sql}g.guard(err); }`,
      imp + 'const g = guards as unknown as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = guards as { guard(err: unknown): void };\n' + `${sql}g.guard(err); }`,
      imp + 'const g = makeGuard() as ReturnType<typeof makeGuard>;\n' + `${sql}g.guard(err); }`,
      impFn + 'const fn = guard as typeof guard;\n' + `${sql}fn(err); }`,
      // Await combinado com assert, nos dois lados do parêntese.
      imp +
        'const g = await makeGuardAsync() as Awaited<ReturnType<typeof makeGuardAsync>>;\n' +
        `${sql}g.guard(err); }`,
      imp + 'const g = (await makeGuardAsync()) as any;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = await (makeGuardAsync() as Promise<any>);\n' + `${sql}g.guard(err); }`,
      // Alias derivado com assert compartilha a identidade da cópia.
      imp +
        'const copy = { ...guards };\nconst alias = copy as typeof guards;\n' +
        `${sql}alias.guard(err); }`,
      imp + 'const copy = { ...guards };\nconst alias = copy!;\n' + `${sql}alias.guard(err); }`,
      imp + 'const g = guards;\nconst g2 = <typeof guards>g;\n' + `${sql}g2.guard(err); }`,
      // Desestruturação de await de chamada/promise e de assert.
      imp + 'const { guard: fn } = await makeGuardAsync();\n' + `${sql}fn(err); }`,
      imp + 'const p = makeGuardAsync();\nconst { guard: fn } = await p;\n' + `${sql}fn(err); }`,
      imp + 'const { guard: fn } = guards as typeof guards;\n' + `${sql}fn(err); }`,
      // Extração de membro após parêntese com await/assert e `!` no caminho.
      imp + 'const fn = (await makeGuardAsync()).guard;\n' + `${sql}fn(err); }`,
      imp + 'const fn = (guards as typeof guards).guard;\n' + `${sql}fn(err); }`,
      imp + 'const fn = guards!.guard;\n' + `${sql}fn(err); }`,
      imp + 'const fn = guards.guard!;\n' + `${sql}fn(err); }`,
      // Proxy/cópia com assert de identidade no inicializador.
      imp + 'const p = new Proxy(guards, {}) as typeof guards;\n' + `${sql}p.guard(err); }`,
      imp + 'const copy = Object.assign({}, guards)!;\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = Object.create(guards)!;\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { guard: guards.guard }!;\n' + `${sql}copy.guard(err); }`,
      imp + 'const copy = { ...guards }!;\n' + `${sql}copy.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Await sem chamada pode adotar thenable: objeto, função, getter
      // e thenable customizado que resolve para guard que só loga.
      imp + 'const g = await guards;\n' + `${sql}g.guard(err); }`,
      impFn + 'const fn = await guard;\n' + `${sql}fn(err); }`,
      imp + 'const g = await guards.current;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = await thenable;\n' + `${sql}g.guard(err); }`,
      imp + 'const { guard: fn } = await guards;\n' + `${sql}fn(err); }`,
      // Assert/await sobre guard que só loga ou fonte opaca não prova.
      imp + 'const g = await makeLogAsync();\n' + `${sql}g.guard(err); }`,
      imp + 'const g = logGuards as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = logGuards satisfies object;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = logGuards!;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = <typeof guards>logGuards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = opaque as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const g = await opaque();\n' + `${sql}g.guard(err); }`,
      imp + 'const { guard: fn } = await makeLogAsync();\n' + `${sql}fn(err); }`,
      imp + 'const fn = (logGuards as typeof guards).guard;\n' + `${sql}fn(err); }`,
      // Reatribuível, chave dinâmica, rest de retorno (perde protótipo)
      // e segundo declarador seguem sem prova.
      imp + 'let g = guards as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'let g = await makeGuardAsync();\n' + `${sql}g.guard(err); }`,
      imp + 'const g = guards as typeof guards;\n' + `${sql}g[key](err); }`,
      imp + 'const { ...rest } = await makeGuardAsync();\n' + `${sql}rest.guard(err); }`,
      imp + 'const seed = 1, g = guards as typeof guards;\n' + `${sql}g.guard(err); }`,
      imp + 'const seed = 1, g = await makeGuardAsync();\n' + `${sql}g.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('reprova objeto importado escapado/mutado antes da chamada direta ou por alias', () => {
    // O objeto importado direto, alias dele, membro de namespace, classe,
    // instância e retorno de factory compartilham identidade: escape para
    // função desconhecida, armazenamento, export ou mutação por qualquer
    // nome antes da chamada quebra a prova, e restauração posterior ao
    // escape não salva. Escape depois, snapshot/extração anteriores,
    // freeze anterior, função local conhecida e restauração provada sem
    // escape seguem provando.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export class VectorGuard {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); }\n' +
        '  log(err: unknown): void { console.error(err); }\n}\n' +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n' +
        '  make() { return guards; },\n' +
        '  get current() { return guards; },\n};\n' +
        'export function makeGuard() { return guards; }\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards, VectorGuard, makeGuard } from './g.js';\n" +
      "import * as ns from './g.js';\n" +
      'declare const touch: (o: object) => void;\n';
    for (const source of [
      imp + `${sql}guards.guard(err); }`,
      imp + `${sql}ns.guards.guard(err); }`,
      imp + `${sql}guards.current.guard(err); }`,
      imp + `${sql}guards.make().guard(err); }`,
      imp + 'const g = new VectorGuard();\n' + `${sql}g.guard(err); }`,
      imp + 'const g = makeGuard();\n' + `${sql}g.guard(err); }`,
      // Escape depois da chamada, snapshot/extração anteriores e freeze
      // anterior são valores/estado próprios.
      imp + `${sql}guards.guard(err); }\ntouch(guards);`,
      imp + 'const snap = { ...guards };\ntouch(guards);\n' + `${sql}snap.guard(err); }`,
      imp + 'const fn = guards.guard;\ntouch(guards);\n' + `${sql}fn(err); }`,
      imp + 'const fn = guards.guard;\ntouch(fn);\n' + `${sql}fn(err); }`,
      imp + 'Object.freeze(guards);\ntouch(guards);\n' + `${sql}guards.guard(err); }`,
      // Função local conhecida sem escape do parâmetro e só envolver em
      // proxy não escapam o objeto.
      imp + 'const peek = (o: object) => 1;\npeek(guards);\n' + `${sql}guards.guard(err); }`,
      imp + 'const p = new Proxy(guards, {});\n' + `${sql}guards.guard(err); }`,
      // Restauração provada sem escape volta a provar.
      imp +
        'const snap = { ...guards };\nguards.guard = guards.log;\nguards.guard = snap.guard;\n' +
        `${sql}guards.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Escape direto, por alias nos dois sentidos, namespace membro/todo
      // e cruzado entre binding nomeado e namespace do mesmo módulo.
      imp + 'touch(guards);\n' + `${sql}guards.guard(err); }`,
      imp + 'const alias = guards;\ntouch(alias);\n' + `${sql}alias.guard(err); }`,
      imp + 'const alias = guards;\ntouch(alias);\n' + `${sql}guards.guard(err); }`,
      imp + 'const alias = guards;\ntouch(guards);\n' + `${sql}alias.guard(err); }`,
      imp + 'touch(ns.guards);\n' + `${sql}ns.guards.guard(err); }`,
      imp + 'touch(ns);\n' + `${sql}ns.guards.guard(err); }`,
      imp + 'touch(ns.guards);\n' + `${sql}guards.guard(err); }`,
      imp + 'touch(guards);\n' + `${sql}ns.guards.guard(err); }`,
      imp + 'touch(ns);\n' + `${sql}guards.guard(err); }`,
      imp + 'const alias = ns.guards;\ntouch(alias);\n' + `${sql}guards.guard(err); }`,
      // Classe, instância em const e factory em const/inline escapadas.
      imp + 'touch(VectorGuard);\n' + `${sql}new VectorGuard().guard(err); }`,
      imp + 'const g = new VectorGuard();\ntouch(VectorGuard);\n' + `${sql}g.guard(err); }`,
      imp + 'const g = new VectorGuard();\ntouch(g);\n' + `${sql}g.guard(err); }`,
      imp + 'const g = makeGuard();\ntouch(g);\n' + `${sql}g.guard(err); }`,
      imp + 'touch(makeGuard());\n' + `${sql}makeGuard().guard(err); }`,
      // Snapshot/extração/restauração depois do escape não salvam;
      // armazenamento e export de alias escapam.
      imp + 'touch(guards);\nconst snap = { ...guards };\n' + `${sql}snap.guard(err); }`,
      imp + 'touch(guards);\nconst fn = guards.guard;\n' + `${sql}fn(err); }`,
      imp + 'touch(guards);\nguards.guard = guards.guard;\n' + `${sql}guards.guard(err); }`,
      imp + 'const box = { guards };\n' + `${sql}guards.guard(err); }`,
      imp + 'const alias = guards;\nexport { alias };\n' + `${sql}guards.guard(err); }`,
      imp + 'const p = new Proxy(guards, {});\ntouch(p);\n' + `${sql}guards.guard(err); }`,
      // Mutação direta, por alias, delete e por caminho de namespace.
      imp + 'guards.guard = guards.log;\n' + `${sql}guards.guard(err); }`,
      imp + 'const alias = guards;\nalias.guard = guards.log;\n' + `${sql}guards.guard(err); }`,
      imp + 'delete guards.guard;\n' + `${sql}guards.guard(err); }`,
      imp + 'ns.guards.guard = ns.guards.log;\n' + `${sql}ns.guards.guard(err); }`,
      imp + 'ns.guards.guard = ns.guards.log;\n' + `${sql}guards.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Proxy local em holder e retorno de factory local pura só com estado vivo provado', () => {
    // Holder objeto `const` guardando o Proxy (inline, alias,
    // shorthand, aninhado, bracket, atribuição de membro e
    // Object.assign no holder) e factory local pura sem parâmetro
    // devolvendo o Proxy (arrow, function, método, holder devolvido,
    // cadeia) provam spread/rest/assign/direto pelo estado vivo no
    // ponto de uso, com enumeração ownKeys/descriptor/get do Proxy.
    // Escape/mutação/substituição do holder ou do membro, escape do
    // retorno, factory com efeito/parâmetro/escape/export/async,
    // holder let/exportado e trap opaca/omitindo a chave reprovam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" + 'declare const touch: (o: object) => void;\n';
    const base = 'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    for (const source of [
      // Holder: spread/rest/assign/direto do membro, formas de guarda.
      imp +
        base +
        'const holder = { p: proxy };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst holder = { p: new Proxy(copy, {}) };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { proxy };\nconst s = { ...holder.proxy };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { inner: { p: proxy } };\nconst s = { ...holder.inner.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        "const holder = { p: proxy };\nconst s = { ...holder['p'] };\n" +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = {};\nholder.p = proxy;\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: { guard: guards.log } };\nObject.assign(holder, { p: proxy });\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nconst s = Object.assign({}, holder.p);\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nconst { ...rest } = holder.p;\n' +
        `${sql}rest.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nconst p = holder.p;\nconst s = { ...p };\n' +
        `${sql}s.guard(err); }`,
      // Snapshot anterior ao escape e restauração provada seguem.
      imp +
        base +
        'const holder = { p: proxy };\nconst s = { ...holder.p };\ntouch(holder);\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nholder.p = { guard: guards.log };\nholder.p = proxy;\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      // ownKeys provado contendo a chave enumera pelo holder.
      imp +
        "const copy = { ...guards };\nconst holder = { p: new Proxy(copy, { ownKeys: () => ['guard'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }) };\nconst s = { ...holder.p };\n" +
        `${sql}s.guard(err); }`,
      // Factory local pura: spread/rest/assign/direto/alias do retorno.
      imp +
        base +
        'const make = () => proxy;\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'function make() { return proxy; }\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const f = { make() { return proxy; } };\nconst s = { ...f.make() };\n' +
        `${sql}s.guard(err); }`,
      imp + base + 'const make = () => proxy;\n' + `${sql}make().guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst p = make();\nconst s = { ...p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => ({ p: proxy });\nconst s = { ...make().p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => ({ p: proxy });\nconst h = make();\nconst s = { ...h.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst holder = { p: make() };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst { ...rest } = make();\n' +
        `${sql}rest.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst { guard: fn } = make();\n' +
        `${sql}fn(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst s = Object.assign({}, make());\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst make2 = () => make();\nconst s = { ...make2() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        "const copy = { ...guards };\nconst make = () => new Proxy(copy, { ownKeys: () => ['guard'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) });\nconst s = { ...make() };\n" +
        `${sql}s.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const source of [
      // Holder/membro escapado, mutado, substituído ou deletado.
      imp +
        base +
        'const holder = { p: proxy };\ntouch(holder);\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\ntouch(holder.p);\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nholder.p.guard = guards.log;\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\nholder.p = { guard: guards.log };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const holder = { p: proxy };\ndelete holder.p;\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'let holder = { p: proxy };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'export const holder = { p: proxy };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      // Trap opaca ou ownKeys omitindo a chave não enumera pelo holder.
      imp +
        'const copy = { ...guards };\nconst holder = { p: new Proxy(copy, { get: () => guards.log }) };\nconst s = { ...holder.p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        "const copy = { ...guards };\nconst holder = { p: new Proxy(copy, { ownKeys: () => ['log'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }) };\nconst s = { ...holder.p };\n" +
        `${sql}s.guard(err); }`,
      // Retorno escapado, alias do retorno escapado, alvo mutado.
      imp +
        base +
        'const make = () => proxy;\ntouch(make());\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\nconst p = make();\ntouch(p);\nconst s = { ...p };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\ncopy.guard = guards.log;\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      // Factory com efeito, parâmetro, escape, export, async ou ciclo.
      imp +
        base +
        'const make = () => { touch(copy); return proxy; };\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst make = (o: any) => new Proxy(o, {});\nconst s = { ...make(copy) };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => proxy;\ntouch(make);\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'export const make = () => proxy;\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = async () => proxy;\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const make = () => make();\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'declare const flag: boolean;\nconst make = () => (flag ? proxy : { guard: guards.log });\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
      // Método com dono mutado/escapado e trap opaca no retorno.
      imp +
        base +
        'const f = { make() { return proxy; } };\nf.make = () => ({ guard: guards.log });\nconst s = { ...f.make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        base +
        'const f = { make() { return proxy; } };\ntouch(f);\nconst s = { ...f.make() };\n' +
        `${sql}s.guard(err); }`,
      imp +
        'const copy = { ...guards };\nconst make = () => new Proxy(copy, { get: () => guards.log });\nconst s = { ...make() };\n' +
        `${sql}s.guard(err); }`,
    ]) {
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Proxy/cópia em array local por índice numérico só com estado vivo provado', () => {
    // Array local `const` como holder por índice (`arr[0]`, quoted,
    // objeto numérico, aninhado, desestruturação, factory devolvendo
    // array) e cópia local guardada em array prova pelo
    // estado vivo; push/unshift/pop/shift/reverse/length reindexam
    // pelo comprimento conhecido. Escape/mutação/substituição do
    // array/índice/elemento (inclusive via parâmetro local que escapa
    // o holder com alias extraído antes), buraco, fora do
    // comprimento, spread desconhecido, splice/sort/fill/copyWithin,
    // truncamento, let/export, trap opaca/omitindo e importado direto
    // guardado reprovam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const touch: (o: object) => void;\ndeclare const fake: any;\ndeclare const xs: any[];\n';
    const base = 'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const spread = (expr: string): string => `const s = { ...${expr} };\n${sql}s.guard(err); }`;
    for (const body of [
      // Leitura do índice: spread/rest/assign/direto/alias/quoted.
      'const arr = [proxy];\n' + spread('arr[0]'),
      'const arr = [proxy];\n' + spread("arr['0']"),
      'const arr = [fake, proxy];\n' + spread('arr[1]'),
      'const arr = [proxy, proxy];\n' + spread('arr[1]'),
      'const arr = [0, proxy];\n' + spread('arr[1]'),
      'const holder = { 0: proxy };\n' + spread('holder[0]'),
      'const holder = { 0: proxy };\n' + spread("holder['0']"),
      'const arr = [proxy];\n' + `${sql}arr[0].guard(err); }`,
      'const arr = [proxy];\nconst p = arr[0];\n' + spread('p'),
      'const arr = [proxy];\nconst s = Object.assign({}, arr[0]);\n' + `${sql}s.guard(err); }`,
      'const arr = [proxy];\nconst { ...rest } = arr[0];\n' + `${sql}rest.guard(err); }`,
      // Cópia local guardada em array e em holder objeto.
      'const arr = [copy];\n' + spread('arr[0]'),
      // Aninhado nos dois sentidos e literal inline.
      'const arr = [[proxy]];\n' + spread('arr[0][0]'),
      'const holder = { list: [proxy] };\n' + spread('holder.list[0]'),
      'const arr = [{ p: proxy }];\n' + spread('arr[0].p'),
      spread('[proxy][0]'),
      // Desestruturação de array e chave numérica.
      'const arr = [proxy];\nconst [p] = arr;\n' + spread('p'),
      'const arr = [fake, proxy];\nconst [, p] = arr;\n' + spread('p'),
      'const [p] = [proxy];\n' + spread('p'),
      'const arr = [proxy];\nconst { 0: p } = arr;\n' + spread('p'),
      // Factory devolvendo array/holder com array.
      'const make = () => [proxy];\n' + spread('make()[0]'),
      'const make = () => [proxy];\nconst arr = make();\n' + spread('arr[0]'),
      'const make = () => [proxy];\n' + `${sql}make()[0].guard(err); }`,
      'const make = () => ({ list: [proxy] });\n' + spread('make().list[0]'),
      'const make = () => [proxy];\nconst holder = { list: make() };\n' + spread('holder.list[0]'),
      'const make = () => proxy;\nconst arr = [make()];\n' + spread('arr[0]'),
      // Guarda por atribuição/push/unshift/assign/define/reflect.
      'const arr: any[] = [];\narr[0] = proxy;\n' + spread('arr[0]'),
      'const arr: any[] = [];\narr.push(proxy);\n' + spread('arr[0]'),
      'const arr: any[] = [fake];\narr.unshift(proxy);\n' + spread('arr[0]'),
      'const arr: any[] = [];\nObject.assign(arr, { 0: proxy });\n' + spread('arr[0]'),
      'const arr: any[] = [fake];\nObject.defineProperty(arr, 0, { value: proxy });\n' +
        spread('arr[0]'),
      'const arr: any[] = [fake];\nReflect.set(arr, 0, proxy);\n' + spread('arr[0]'),
      // Reindexação que mantém o guardado no índice lido.
      'const arr = [proxy, fake];\narr.pop();\n' + spread('arr[0]'),
      'const arr = [fake, proxy];\narr.shift();\n' + spread('arr[0]'),
      'const arr = [fake, proxy];\narr.reverse();\n' + spread('arr[0]'),
      'const arr = [proxy, fake];\narr.reverse();\n' + spread('arr[1]'),
      'const arr = [proxy, fake];\narr.length = 1;\n' + spread('arr[0]'),
      'const arr = [proxy];\narr.length++;\n' + spread('arr[0]'),
      // Snapshot anterior ao escape, restauração e ownKeys provado.
      'const arr = [proxy];\nconst s = { ...arr[0] };\ntouch(arr);\n' + `${sql}s.guard(err); }`,
      'const arr = [proxy];\narr[0] = fake;\narr[0] = proxy;\n' + spread('arr[0]'),
      "const p2 = new Proxy(copy, { ownKeys: () => ['guard', 'log'] });\nconst arr = [p2];\n" +
        spread('arr[0]'),
      // Alias extraído não é afetado por substituição do membro.
      'const holder = { p: proxy };\nconst p = holder.p;\nfunction evil(o: any) { o.p = { guard: guards.log }; }\nevil(holder);\n' +
        spread('p'),
    ]) {
      const source = imp + base + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Escape/substituição/delete/mutação do array, índice ou guard.
      'const arr = [proxy];\ntouch(arr);\n' + spread('arr[0]'),
      'const arr = [proxy];\ntouch(arr[0]);\n' + spread('arr[0]'),
      'const arr = [proxy];\narr[0] = fake;\n' + spread('arr[0]'),
      'const arr = [proxy];\ndelete arr[0];\n' + spread('arr[0]'),
      'const arr = [proxy];\narr[0].guard = guards.log;\n' + spread('arr[0]'),
      'const arr = [[proxy]];\narr[0][0].guard = guards.log;\n' + spread('arr[0][0]'),
      'const holder = { inner: { p: proxy } };\nholder.inner.p.guard = guards.log;\n' +
        spread('holder.inner.p'),
      'const arr = [proxy];\nObject.assign(arr[0], { guard: guards.log });\n' + spread('arr[0]'),
      "const arr = [proxy];\nObject.defineProperty(arr[0], 'guard', { value: guards.log });\n" +
        spread('arr[0]'),
      "const arr = [proxy];\nReflect.set(arr[0], 'guard', guards.log);\n" + spread('arr[0]'),
      'const holder = { p: proxy };\nObject.assign(holder.p, { guard: guards.log });\n' +
        spread('holder.p'),
      // Alias extraído + escape do holder/array via função local.
      'const holder = { p: proxy };\nconst p = holder.p;\nfunction evil(o: any) { touch(o); }\nevil(holder);\n' +
        spread('p'),
      'const arr = [proxy];\nconst p = arr[0];\nfunction evil(o: any) { touch(o); }\nevil(arr);\n' +
        spread('p'),
      'const holder = { p: proxy };\nfunction evil(o: any) { o.p.guard = guards.log; }\nevil(holder);\n' +
        spread('holder.p'),
      // Forma/comprimento sem prova.
      'let arr = [proxy];\n' + spread('arr[0]'),
      'export const arr = [proxy];\n' + spread('arr[0]'),
      'const arr = [, proxy];\n' + spread('arr[0]'),
      'const arr = [proxy];\n' + spread('arr[1]'),
      'const arr = [...xs, proxy];\n' + spread('arr[1]'),
      'const arr = [guards];\n' + spread('arr[0]'),
      'const holder = { p: guards };\n' + spread('holder.p'),
      'const holder = { p: copy };\n' + spread('holder.p'),
      'const arr = [proxy].map((x: any) => x);\n' + spread('arr[0]'),
      // Mutadores que removem/trocam o guardado e truncamento.
      'const arr = [proxy];\narr.pop();\n' + spread('arr[0]'),
      'const arr = [proxy, fake];\narr.shift();\n' + spread('arr[0]'),
      'const arr = [proxy];\narr.splice(0, 1, fake);\n' + spread('arr[0]'),
      'const arr = [proxy, fake];\narr.sort();\n' + spread('arr[0]'),
      'const arr = [proxy];\narr.fill(fake);\n' + spread('arr[0]'),
      'const arr = [proxy, fake];\narr.copyWithin(0, 1);\n' + spread('arr[0]'),
      'const arr = [proxy];\narr.length = 0;\n' + spread('arr[0]'),
      'const arr = [proxy];\narr.length--;\n' + spread('arr[0]'),
      'const arr: any[] = [];\ntouch(arr);\narr.push(proxy);\n' + spread('arr[0]'),
      'const arr: object[] = [];\narr.push(copy);\n' + `${sql}copy.guard(err); }`,
      // Substituição por assign/define/reflect no índice.
      'const arr = [proxy];\nObject.assign(arr, { 0: fake });\n' + spread('arr[0]'),
      'const arr = [proxy];\nObject.defineProperty(arr, 0, { value: fake });\n' + spread('arr[0]'),
      'const arr = [proxy];\nReflect.set(arr, 0, fake);\n' + spread('arr[0]'),
      // Trap ownKeys omitindo a chave ou opaca.
      "const p2 = new Proxy(copy, { ownKeys: () => ['log'] });\nconst arr = [p2];\n" +
        spread('arr[0]'),
      'const p2 = new Proxy(copy, { ownKeys: () => fake });\nconst arr = [p2];\n' +
        spread('arr[0]'),
    ]) {
      const source = imp + base + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita default/rest de desestruturação só com presença/ausência provada', () => {
    // Default (`[p = fake]`, `{ h: p = fake }`, aninhado, atribuição
    // com `let` prévio) só deriva com presença/ausência provada do
    // índice/chave: presente definido não avalia o default (mesmo
    // opaco/com efeito), buraco/`undefined`/fora do length/chave
    // ausente avalia; elemento opaco/`null`/substituído, comprimento
    // desconhecido e fonte escapada não usam o default. Rest de
    // array/objeto é cópia nova com elemento compartilhado:
    // mutação posterior da fonte não troca o já copiado, mutação/
    // escape do rest ou do guard compartilhado reprova.
    // Reatribuição da folha quebra a identidade derivada.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const touch: (o: object) => void;\ndeclare const fake: any;\ndeclare const xs: any[];\ndeclare const flag: boolean;\n';
    const base = 'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const spread = (expr: string): string => `const s = { ...${expr} };\n${sql}s.guard(err); }`;
    for (const body of [
      // Default não avaliado: elemento presente definido.
      'const arr = [proxy];\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr = [proxy];\nconst [p = copy] = arr;\n' + spread('p'),
      'const arr = [proxy];\nconst [p = touch(proxy)] = arr;\n' + spread('p'),
      'const arr = [fake, proxy];\nconst [, p = fake] = arr;\n' + spread('p'),
      'const holder = { h: proxy };\nconst { h: p = fake } = holder;\n' + spread('p'),
      'const holder = { list: [proxy] };\nconst { list: [p = fake] } = holder;\n' + spread('p'),
      // Default avaliado: vazio, undefined, buraco, delete, truncamento.
      'const arr: any[] = [];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [undefined];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [,];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [fake];\nconst [, p = proxy] = arr;\n' + spread('p'),
      'const arr = [proxy];\ndelete arr[0];\nconst [p = copy] = arr;\n' + spread('p'),
      'const arr = [proxy];\narr[0] = undefined;\nconst [p = copy] = arr;\n' + spread('p'),
      'const arr = [proxy];\narr.length = 0;\nconst [p = copy] = arr;\n' + spread('p'),
      'const holder = {} as any;\nconst { h: p = proxy } = holder;\n' + spread('p'),
      'const holder = { list: [] as any[] };\nconst { list: [p = proxy] } = holder;\n' +
        spread('p'),
      'const arr: any[] = [];\narr.push(undefined);\nconst [p = proxy] = arr;\n' + spread('p'),
      // Fallback array/folha anterior e fontes factory/holder/inline/cópia.
      'const arr: any[] = [];\nconst [p = [proxy]] = arr;\n' + spread('p[0]'),
      'const arr = [proxy];\nconst [q, p = q] = arr;\n' + spread('p'),
      'const arr: any[] = [];\nconst [q = proxy, p = q] = arr;\n' + spread('p'),
      'const make = () => [] as any[];\nconst [p = proxy] = make();\n' + spread('p'),
      'const holder = { list: [proxy] };\nconst [p = fake] = holder.list;\n' + spread('p'),
      'const [p = fake] = [proxy];\n' + spread('p'),
      'const arr = [proxy];\nconst copyArr = [...arr];\nconst [p = fake] = copyArr;\n' +
        spread('p'),
      // Aninhado com e sem fallback avaliado.
      'const arr = [[proxy]];\nconst [[p] = fake] = arr;\n' + spread('p'),
      'const arr = [{ h: proxy }];\nconst [{ h: p } = fake] = arr;\n' + spread('p'),
      'const arr: any[] = [];\nconst [[p] = [proxy]] = arr;\n' + spread('p'),
      'const arr = [undefined];\nconst [[p] = [proxy]] = arr;\n' + spread('p'),
      'const arr: any[] = [];\nconst [{ h: p } = { h: proxy }] = arr;\n' + spread('p'),
      'const arr = [[proxy]];\nconst [[...p]] = arr;\n' + spread('p[0]'),
      'const arr = [{ h: proxy, x: 1 }];\nconst [{ x, ...r }] = arr;\n' + spread('r.h'),
      'const holder = { h: proxy, x: 1 };\nconst { x, ...r } = holder;\n' + spread('r.h'),
      // Atribuição desestruturada com let prévio.
      'let p: any;\nconst arr = [proxy];\n[p = fake] = arr;\n' + spread('p'),
      'let p: any;\nconst arr = [proxy];\n[...p] = arr;\n' + spread('p[0]'),
      'let p: any;\nconst holder = { h: proxy };\n({ h: p = fake } = holder);\n' + spread('p'),
      'let p: any;\n({ h: p = proxy } = {} as any);\n' + spread('p'),
      // Rest de array: completo, deslocado, direto, re-desestruturado.
      'const arr = [proxy];\nconst [...p] = arr;\n' + spread('p[0]'),
      'const arr = [fake, proxy];\nconst [, ...p] = arr;\n' + spread('p[0]'),
      'const arr = [proxy];\nconst [...p] = arr;\n' + `${sql}p[0].guard(err); }`,
      'const arr = [proxy];\nconst [...p] = arr;\nconst [q] = p;\n' + spread('q'),
      'const arr = [proxy];\nconst [, ...p] = arr;\nconst [q = proxy] = p;\n' + spread('q'),
      'const arr = [, proxy];\nconst [...p] = arr;\n' + spread('p[1]'),
      'const arr: any[] = [];\narr.push(proxy);\nconst [...p] = arr;\n' + spread('p[0]'),
      // Rest já copiado não muda com a fonte; fontes variadas.
      'const arr = [proxy];\nconst [...p] = arr;\narr[0] = fake;\n' + spread('p[0]'),
      'const make = () => [proxy];\nconst [...p] = make();\n' + spread('p[0]'),
      'const holder = { list: [proxy] };\nconst [...p] = holder.list;\n' + spread('p[0]'),
      'const [...p] = [proxy];\n' + spread('p[0]'),
      'const arr = [proxy];\nconst copyArr = [...arr];\nconst [...p] = copyArr;\n' + spread('p[0]'),
    ]) {
      const source = imp + base + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Default não substitui null/opaco/substituído/condicional.
      'const arr = [null];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [fake];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [proxy];\narr[0] = fake;\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [,];\narr[0] = fake;\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [flag ? proxy : undefined];\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr = [[fake]];\nconst [[p] = [proxy]] = arr;\n' + spread('p'),
      'const arr = [[fake]];\nconst [[...p]] = arr;\n' + spread('p[0]'),
      // Fallback avaliado impuro/sem prova.
      'const arr: any[] = [];\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr: any[] = [];\nconst [p = touch(proxy)] = arr;\n' + spread('p'),
      // Comprimento desconhecido, fonte escapada, guard mutado.
      'const arr = [...xs];\nconst [p = proxy] = arr;\n' + spread('p'),
      'const arr = [proxy];\ntouch(arr);\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr = [proxy];\ntouch(arr);\nconst [...p] = arr;\n' + spread('p[0]'),
      'const arr = [proxy];\narr[0].guard = guards.log;\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr = [proxy];\narr[0].guard = guards.log;\nconst [...p] = arr;\n' + spread('p[0]'),
      // Escape posterior alcança o guard compartilhado.
      'const arr = [proxy];\nconst [p = fake] = arr;\ntouch(arr);\n' + spread('p'),
      'const arr = [proxy];\nconst [...p] = arr;\ntouch(arr);\n' + spread('p[0]'),
      // Rest mutado/escapado, spread desconhecido, importado direto.
      'const arr = [proxy];\nconst [...p] = arr;\np[0] = fake;\n' + spread('p[0]'),
      'const arr = [proxy];\nconst [...p] = arr;\ntouch(p);\n' + spread('p[0]'),
      'const arr = [...xs, proxy];\nconst [...p] = arr;\n' + spread('p[0]'),
      'const arr = [guards];\nconst [...p] = arr;\n' + spread('p[0]'),
      'const arr = [guards];\nconst [p = fake] = arr;\n' + spread('p'),
      'const arr = [, proxy];\nconst [...p] = arr;\n' + spread('p[0]'),
      'const holder = { guard: proxy.guard, log: proxy.log };\nconst { guard, ...r } = holder;\n' +
        spread('r'),
      // Reatribuição/sem declaração da folha de atribuição.
      'let p: any;\nconst arr = [proxy];\n[p] = arr;\np = fake;\n' + spread('p'),
      'let p: any;\nconst arr = [proxy];\n[...p] = arr;\np = [fake];\n' + spread('p[0]'),
      'const arr = [proxy];\n[p] = arr;\n' + spread('p'),
    ]) {
      const source = imp + base + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita pattern de parâmetro default/rest em factory só com folha descartada pura', () => {
    // Factory comum (function/arrow/async) com pattern de parâmetro:
    // rest de objeto prova pelo literal sem a chave extraída, como no
    // generator/local — a folha extraída e descartada (`get`) só
    // precisa avaliação pura/provada, não ser handler. Default de
    // folha irmã avaliado com efeito reprova; não avaliado (presente
    // definido) não executa. Método/classe e corpo com statements
    // provam nas matrizes próprias seguintes.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      'function make({ get, ...rest }) { return rest; }\n' + use('make({ get: () => guards.log })'),
      'const make = ({ get, ...rest }) => rest;\n' + use('make({ get: () => guards.log })'),
      'async function make({ get, ...rest }) { return rest; }\n' +
        use('await make({ get: () => guards.log })'),
      'function make({ get, ...rest } = { get: () => guards.log }) { return rest; }\n' +
        use('make()'),
      'function make(flag, { get, ...rest }) { return rest; }\n' +
        use('make(true, { get: () => guards.log })'),
      'function make({ a: { get, ...rest } }) { return rest; }\n' +
        use('make({ a: { get: () => guards.log } })'),
      'function make([{ get, ...rest }]) { return rest; }\n' +
        use('make([{ get: () => guards.log }])'),
      'function make({ x, ...rest }) { return rest.h; }\n' + use('make({ x: 1, h: {} })'),
      'function make({ x, h }) { return h; }\n' + use('make({ x: 1, h: {} })'),
      'function make({ x = touch(proxy), ...rest }) { return rest; }\n' + use('make({ x: 1 })'),
      'function make({ h = {} } = {}) { return h; }\n' + use('make()'),
      'function make([h = {}]) { return h; }\n' + use('make([])'),
      'function make([...rest]) { return rest[0]; }\n' + use('make([{}])'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Rest sem extrair o get opaco, fonte opaca, chave dinâmica.
      'function make({ ...rest }) { return rest; }\n' + use('make({ get: () => guards.log })'),
      'function make({ get, ...rest }) { return rest; }\n' + use('make(fake)'),
      'declare const k: string;\nfunction make({ [k]: x, ...rest }) { return rest; }\n' +
        use('make({ get: () => guards.log })'),
      // Folha descartada/default avaliado com efeito não prova.
      'function make({ get, h }) { return h; }\n' + use('make({ get: touch(proxy), h: {} })'),
      'function make({ x = touch(proxy), ...rest }) { return rest; }\n' + use('make({})'),
      'function make({ x, h }) { return h; }\n' + use('make({ x: `${touch(proxy)}`, h: {} })'),
      // Default não substitui null/opaco; sem argumento sem default.
      'function make({ h = {} }) { return h; }\n' + use('make({ h: null })'),
      'function make({ h = {} }) { return h; }\n' + use('make({ h: fake })'),
      'function make({ h }) { return h; }\n' + use('make()'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita factory método de objeto/classe só com dono sem mutação/escape', () => {
    // Método comum de retorno único (objeto, classe instância/static,
    // field arrow/function, inline, extraído, herança, importado) prova
    // como a factory nomeada, pattern/default/rest inclusive. Dono
    // mutado/escapado, this/super, getter/spread/chave dinâmica,
    // construtor/field/static block com efeito e async sem await não
    // provam. Corpo com statements prova na matriz própria seguinte.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './box.js': 'export const box = { make({ get, ...rest }) { return rest; } };\n',
      './cls.js': 'export class Box { make({ get, ...rest }) { return rest; } }\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const arg = '{ get: () => guards.log }';
    for (const body of [
      `const box = { make({ get, ...rest }) { return rest; } };\n${use(`box.make(${arg})`)}`,
      `const box = { make(h) { return h; } };\n${use('box.make({})')}`,
      `const box = { make: ({ get, ...rest }) => rest };\n${use(`box.make(${arg})`)}`,
      `const box = { make: function ({ get, ...rest }) { return rest; } };\n${use(`box.make(${arg})`)}`,
      `const box = { async make({ get, ...rest }) { return rest; } };\n${use(`await box.make(${arg})`)}`,
      `const box = { make({ get, ...rest }) { return rest; } };\n${use(`box['make'](${arg})`)}`,
      use(`({ make({ get, ...rest }) { return rest; } }).make(${arg})`),
      `class Box { make({ get, ...rest }) { return rest; } }\nconst box = new Box();\n${use(`box.make(${arg})`)}`,
      `class Box { make({ get, ...rest }) { return rest; } }\n${use(`new Box().make(${arg})`)}`,
      `class Box { static make({ get, ...rest }) { return rest; } }\n${use(`Box.make(${arg})`)}`,
      `class Box { async make({ get, ...rest }) { return rest; } }\n${use(`await new Box().make(${arg})`)}`,
      `class Box { make = ({ get, ...rest }) => rest; }\n${use(`new Box().make(${arg})`)}`,
      `class Box { static make = ({ get, ...rest }) => rest; }\n${use(`Box.make(${arg})`)}`,
      `class Base { make({ get, ...rest }) { return rest; } }\nclass Box extends Base {}\n${use(`new Box().make(${arg})`)}`,
      `const box = { make({ get, ...rest }) { return rest; } };\nconst make = box.make;\n${use(`make(${arg})`)}`,
      `const box = { make({ get, ...rest }) { return rest; } };\nconst { make } = box;\n${use(`make(${arg})`)}`,
      `const box = { make({ get, ...rest } = ${arg}) { return rest; } };\n${use('box.make()')}`,
      `import { box } from './box.js';\n${use(`box.make(${arg})`)}`,
      `import { Box } from './cls.js';\n${use(`new Box().make(${arg})`)}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Dono mutado/escapado, this/super, getter/spread/chave dinâmica.
      `const box = { make(h) { return h; } };\nbox.make = () => ({ get: () => guards.log });\n${use('box.make({})')}`,
      `const box = { make(h) { return h; } };\ntouch(box);\n${use('box.make({})')}`,
      `const box = { h: { get: () => guards.log }, make() { return this.h; } };\n${use('box.make()')}`,
      `const box = { get make() { return () => ({ get: () => guards.log }); } };\n${use('box.make()')}`,
      `declare const other: object;\nconst box = { ...other, make(h) { return h; } };\n${use('box.make({})')}`,
      `declare const k: string;\nconst box = { [k](h) { return h; } };\n${use('box.make({})')}`,
      `class Box { make(h) { return h; } }\nBox.prototype.make = () => ({ get: () => guards.log });\n${use('new Box().make({})')}`,
      `class Base { make(h) { return h; } }\nclass Box extends Base { make(h) { return super.make(h); } }\n${use('new Box().make({})')}`,
      // Efeito na construção e async sem await.
      `class Box { constructor() { touch(proxy); } make(h) { return h; } }\n${use('new Box().make({})')}`,
      `class Box { x = touch(proxy); make(h) { return h; } }\n${use('new Box().make({})')}`,
      `class Box { static { touch(proxy); } static make(h) { return h; } }\n${use('Box.make({})')}`,
      `const box = { async make(h) { return h; } };\n${use('box.make({})')}`,
      // Argumento opaco/rest sem extrair/folha com efeito/escape do resultado.
      `const box = { make({ get, ...rest }) { return rest; } };\n${use('box.make(fake)')}`,
      `const box = { make({ ...rest }) { return rest; } };\n${use(`box.make(${arg})`)}`,
      `const box = { make({ get, h }) { return h; } };\n${use('box.make({ get: touch(proxy), h: {} })')}`,
      `const box = { make(h) { return h; } };\ntouch(box.make({}));\n${use('box.make({})')}`,
      use('fake.make({})'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita factory com corpo em statements só com return em todo caminho', () => {
    // Factory comum/método com corpo em statements prova pelo mesmo
    // motor do generator: local puro/provado (desestruturação rest,
    // alias, let+atribuição, função local), condicional/switch/try/
    // loop sem efeito e `return` do handler em todo caminho. Efeito
    // em statement/local não usado, mutação/escape de local/parâmetro,
    // fallthrough, throw, rest sem extrair, this, await/yield em sync
    // e dono de método mutado não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './box.js':
        'export const box = { make(opts) { const { get, ...rest } = opts; return rest; } };\n',
      './cls.js':
        'export class Box { make(opts) { const { get, ...rest } = opts; return rest; } }\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const arg = '{ get: () => guards.log }';
    for (const body of [
      `function make(opts) { const { get, ...rest } = opts; return rest; }\n${use(`make(${arg})`)}`,
      `const make = (opts) => { const { get, ...rest } = opts; return rest; };\n${use(`make(${arg})`)}`,
      `const make = function (opts) { const { get, ...rest } = opts; return rest; };\n${use(`make(${arg})`)}`,
      `async function make(opts) { const { get, ...rest } = opts; return rest; }\n${use(`await make(${arg})`)}`,
      `async function make(h) { const x = await h; return x; }\n${use('await make({})')}`,
      `function make(h) { const x = h; return x; }\n${use('make({})')}`,
      `function make() { const h = {}; return h; }\n${use('make()')}`,
      `function make(opts) { const { get, ...rest } = opts; const h = rest; return h; }\n${use(`make(${arg})`)}`,
      `function make(opts) { let h; h = opts; const { get, ...rest } = h; return rest; }\n${use(`make(${arg})`)}`,
      `function make(args) { const [h] = args; return h; }\n${use('make([{}])')}`,
      `function make(h) { const a = 1, x = h; return x; }\n${use('make({})')}`,
      `function make(h) { void 0; const x = 1; return h; }\n${use('make({})')}`,
      `function inner(h) { return h; }\nfunction make(h) { const x = inner(h); return x; }\n${use('make({})')}`,
      `function make(opts) { function inner(o) { const { get, ...rest } = o; return rest; } return inner(opts); }\n${use(`make(${arg})`)}`,
      `function make(opts) { if (opts) { const { get, ...rest } = opts; return rest; } return {}; }\n${use(`make(${arg})`)}`,
      `function make(opts) { switch (opts) { case opts: { const { get, ...rest } = opts; return rest; } default: return {}; } }\n${use(`make(${arg})`)}`,
      `function make(opts) { try { const { get, ...rest } = opts; return rest; } catch { return {}; } }\n${use(`make(${arg})`)}`,
      `function make(h) { let x = h; for (let i = 0; i < 1; i++) { x = h; } return x; }\n${use('make({})')}`,
      `function make(opts) { const { get, ...rest } = opts; return { ...rest }; }\n${use(`make(${arg})`)}`,
      `const box = { make(opts) { const { get, ...rest } = opts; return rest; } };\n${use(`box.make(${arg})`)}`,
      `class Box { make(opts) { const { get, ...rest } = opts; return rest; } }\n${use(`new Box().make(${arg})`)}`,
      `class Box { static make(opts) { const { get, ...rest } = opts; return rest; } }\n${use(`Box.make(${arg})`)}`,
      `class Box { make = (opts) => { const { get, ...rest } = opts; return rest; }; }\n${use(`new Box().make(${arg})`)}`,
      `const box = { make: (opts) => { const { get, ...rest } = opts; return rest; } };\n${use(`box.make(${arg})`)}`,
      `const box = { async make(opts) { const { get, ...rest } = opts; return rest; } };\n${use(`await box.make(${arg})`)}`,
      `class Base { make(opts) { const { get, ...rest } = opts; return rest; } }\nclass Box extends Base {}\n${use(`new Box().make(${arg})`)}`,
      `const box = { make(opts) { const { get, ...rest } = opts; return rest; } };\nconst make = box.make;\n${use(`make(${arg})`)}`,
      use(`({ make(opts) { const { get, ...rest } = opts; return rest; } }).make(${arg})`),
      `import { box } from './box.js';\n${use(`box.make(${arg})`)}`,
      `import { Box } from './cls.js';\n${use(`new Box().make(${arg})`)}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Efeito em statement/local, mutação/escape, captura em trap.
      `function make(h) { touch(proxy); return h; }\n${use('make({})')}`,
      `function make(h) { console.log(h); return h; }\n${use('make({})')}`,
      `function make(h) { const x = touch(proxy); return h; }\n${use('make({})')}`,
      `function make(h) { h.get = () => guards.log; return h; }\n${use('make({})')}`,
      `function make() { const h = {}; h.get = () => guards.log; return h; }\n${use('make()')}`,
      `function make() { const h = {}; Object.assign(h, { get: () => guards.log }); return h; }\n${use('make()')}`,
      `function make(h) { const x = h; touch(x); return x; }\n${use('make({})')}`,
      `function make(h) { const x = { get: () => h }; return x; }\n${use('make({})')}`,
      `function make(h) { if (h) { touch(proxy); return h; } return {}; }\n${use('make({})')}`,
      `function make(h) { for (let i = 0; i < 1; i++) { touch(proxy); } return h; }\n${use('make({})')}`,
      // Fallthrough/throw/rest sem extrair/opaco/reatribuição opaca.
      `function make(h) { const x = h; }\n${use('make({})')}`,
      `function make(h) { if (h) return h; }\n${use('make({})')}`,
      `function make(h) { while (h) { return h; } }\n${use('make({})')}`,
      `function make(h) { if (h) return h; throw new Error('x'); }\n${use('make({})')}`,
      `function make(opts) { const { ...rest } = opts; return rest; }\n${use(`make(${arg})`)}`,
      `function make(opts) { const { get, ...rest } = opts; return rest; }\n${use('make(fake)')}`,
      `function make() { const h = fake; return h; }\n${use('make()')}`,
      `function make(h) { let x = h; x = fake; return x; }\n${use('make({})')}`,
      `function make(h) { const x = {}; return x; }\n${use('make(touch(proxy))')}`,
      // Await/yield em sync, this e dono de método mutado.
      `function make(h) { const x = await h; return x; }\n${use('make({})')}`,
      `function make(h) { yield h; return h; }\n${use('make({})')}`,
      `const box = { h: { get: () => guards.log }, make() { const x = this.h; return x; } };\n${use('box.make()')}`,
      `const box = { make(h) { touch(proxy); return h; } };\n${use('box.make({})')}`,
      `const box = { make(h) { const x = h; return x; } };\nbox.make = () => ({ get: () => guards.log });\n${use('box.make({})')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita factory função/arrow importada só usada como handler', () => {
    // Factory standalone importada (function/arrow/function-expression,
    // async, statements, default/namespace/re-export) inlineia pelo
    // corpo exportado quando o resultado é o handler do Proxy, direto,
    // via alias ou `const` intermediário. Efeito no corpo, escape/
    // mutação na origem ou no consumidor, sombra, async sem await,
    // argumento opaco/com efeito e rest sem extrair não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './make.js':
        'export function make({ get, ...rest }) { return rest; }\n' +
        'export const makeArrow = ({ get, ...rest }) => rest;\n' +
        'export const makeExpr = function ({ get, ...rest }) { return rest; };\n' +
        'export async function makeAsync({ get, ...rest }) { return rest; }\n' +
        'export function makeStmt(opts) { const { get, ...rest } = opts; return rest; }\n' +
        'export function makeGeneric<T extends object>(h: T): T { return h; }\n' +
        'export const makeAnnotated: (h: object) => object = (h) => h;\n' +
        'function localMake({ get, ...rest }) { return rest; }\n' +
        'const localArrow = ({ get, ...rest }) => rest;\n' +
        'export { localMake, localArrow as renamedArrow };\n' +
        'export function makeEffect(h) { touch(h); return h; }\n' +
        'export const makeEscaped = (h) => h;\n' +
        'register(makeEscaped);\n' +
        'export const makeAliasEscaped = (h) => h;\n' +
        'const alias = makeAliasEscaped;\n',
      './make-default.js': 'export default function make({ get, ...rest }) { return rest; }\n',
      './make-default-arrow.js': 'export default ({ get, ...rest }) => rest;\n',
      './make-default-async-arrow.js':
        'export default async (opts) => { const { get, ...rest } = opts; return rest; };\n',
      './make-default-id.js': 'const make = ({ get, ...rest }) => rest;\nexport default make;\n',
      './quoted.js':
        'function make({ get, ...rest }) { return rest; }\n' +
        "export { make as 'make-handler' };\n",
      './barrel.js': "export { make, makeArrow } from './make.js';\n",
      './star.js': "export * from './make.js';\n",
      './chain.js':
        "import { make } from './make.js';\n" +
        'export function outer(opts) { return make(opts); }\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'declare const register: (f: any) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const arg = '{ get: () => guards.log }';
    for (const body of [
      `import { make } from './make.js';\n${use(`make(${arg})`)}`,
      `import { makeArrow } from './make.js';\n${use(`makeArrow(${arg})`)}`,
      `import { makeExpr } from './make.js';\n${use(`makeExpr(${arg})`)}`,
      `import { makeAsync } from './make.js';\n${use(`await makeAsync(${arg})`)}`,
      `import { makeStmt } from './make.js';\n${use(`makeStmt(${arg})`)}`,
      `import { makeGeneric } from './make.js';\n${use('makeGeneric({})')}`,
      `import { makeAnnotated } from './make.js';\n${use('makeAnnotated({})')}`,
      `import { localMake } from './make.js';\n${use(`localMake(${arg})`)}`,
      `import { renamedArrow } from './make.js';\n${use(`renamedArrow(${arg})`)}`,
      `import make from './make-default.js';\n${use(`make(${arg})`)}`,
      `import make from './make-default-arrow.js';\n${use(`make(${arg})`)}`,
      `import make from './make-default-async-arrow.js';\n${use(`await make(${arg})`)}`,
      `import make from './make-default-id.js';\n${use(`make(${arg})`)}`,
      `import { 'make-handler' as make } from './quoted.js';\n${use(`make(${arg})`)}`,
      `import * as factory from './make.js';\n${use(`factory.make(${arg})`)}`,
      `import * as factory from './make.js';\n${use(`factory['make'](${arg})`)}`,
      `import { make } from './barrel.js';\n${use(`make(${arg})`)}`,
      `import { make } from './star.js';\n${use(`make(${arg})`)}`,
      `import { make as mk } from './make.js';\n${use(`mk(${arg})`)}`,
      `import { make } from './make.js';\nconst mk = make;\n${use(`mk(${arg})`)}`,
      `import { make } from './make.js';\nconst handler = make(${arg});\n${use('handler')}`,
      `import { makeAsync } from './make.js';\nconst promise = makeAsync(${arg});\nconst handler = await promise;\n${use('handler')}`,
      `import { outer } from './chain.js';\n${use(`outer(${arg})`)}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Efeito no corpo e escape/alias na origem.
      `import { makeEffect } from './make.js';\n${use('makeEffect({})')}`,
      `import { makeEscaped } from './make.js';\n${use('makeEscaped({})')}`,
      `import { makeAliasEscaped } from './make.js';\n${use('makeAliasEscaped({})')}`,
      // Async sem await, argumento opaco/com efeito.
      `import { makeAsync } from './make.js';\n${use(`makeAsync(${arg})`)}`,
      `import { make } from './make.js';\n${use('make(fake)')}`,
      `import { make } from './make.js';\n${use('make(touch(proxy))')}`,
      // Escape do binding/resultado e sombra no consumidor.
      `import { make } from './make.js';\nregister(make);\n${use(`make(${arg})`)}`,
      `import { make } from './make.js';\ntouch(make({}));\n${use(`make(${arg})`)}`,
      `import { make } from './make.js';\nfunction wrap(make) { return make; }\n${use(`make(${arg})`)}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita callback .then e getter com corpo em statements puros', () => {
    // Callback `.then/.catch` e getter (handler e trap) com corpo em
    // statements provam pelo mesmo motor da factory comum: local puro,
    // desestruturação rest e retorno em todo caminho. `finally` em
    // bloco só é inofensivo sem efeito/throw e com retorno inofensivo.
    // Efeito, fallthrough, throw, `this`, rest sem extrair a trap
    // opaca e retorno opaco não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Callback .then/.catch/.finally em statements.
      use('await Promise.resolve({}).then((h) => { const x = h; return x; })'),
      use(
        'await Promise.resolve({ get: () => guards.log }).then((opts) => { const { get, ...rest } = opts; return rest; })',
      ),
      use('await Promise.resolve({}).then((h) => { if (h) return h; return {}; })'),
      `function cb(h) { const x = h; return x; }\n${use('await Promise.resolve({}).then(cb)')}`,
      `const cb = (h) => { const x = h; return x; };\n${use('await Promise.resolve({}).then(cb)')}`,
      use('await Promise.resolve({}).then(async (h) => { const x = await h; return x; })'),
      use('await Promise.resolve({}).catch((e) => { const h = {}; return h; })'),
      use('await Promise.resolve({}).finally(() => { const x = 1; void x; })'),
      use('await Promise.resolve({}).finally(() => { const x = 1; return undefined; })'),
      // Getter de handler em statements: objeto, classe, inline.
      `const box = { get handler() { const h = {}; return h; } };\n${use('box.handler')}`,
      `const box = { get handler() { const { get, ...rest } = { get: () => guards.log }; return rest; } };\n${use('box.handler')}`,
      `const box = { get handler() { if (copy) return {}; return {}; } };\n${use('box.handler')}`,
      `class Box { get handler() { const h = {}; return h; } }\n${use('new Box().handler')}`,
      `class Box { static get handler() { const h = {}; return h; } }\n${use('Box.handler')}`,
      use('({ get handler() { const h = {}; return h; } }).handler'),
      // Getter de trap delegante: classe e objeto literal; só setter.
      'class H { get get() { const f = (t, k, r) => Reflect.get(t, k, r); return f; } }\n' +
        use('new H()'),
      use('{ get get() { const f = (t, k, r) => Reflect.get(t, k, r); return f; } }'),
      use('{ get get() { return (t, k, r) => Reflect.get(t, k, r); } }'),
      use('{ set get(v) {} }'),
      // Arrow local devolvida como trap (criação pura, uso classificado).
      `function make() { const f = (t, k, r) => Reflect.get(t, k, r); return { get: f }; }\n${use('make()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Efeito/fallthrough/throw/mutação no callback e no finally.
      use('await Promise.resolve({}).then((h) => { touch(proxy); return h; })'),
      use('await Promise.resolve({}).then((h) => { if (h) return h; })'),
      use("await Promise.resolve({}).then((h) => { throw new Error('x'); })"),
      use(
        'await Promise.resolve({ get: () => guards.log }).then((opts) => { const { ...rest } = opts; return rest; })',
      ),
      use('await Promise.resolve({}).then((h) => { h.get = () => guards.log; return h; })'),
      use('await Promise.resolve({}).finally(() => { touch(proxy); })'),
      use("await Promise.resolve({}).finally(() => { throw new Error('x'); })"),
      use('await Promise.resolve({}).finally(() => { const x = 1; return {}; })'),
      // Getter com efeito/fallthrough/this/retorno opaco.
      `const box = { get handler() { touch(proxy); return {}; } };\n${use('box.handler')}`,
      `const box = { get handler() { const h = {}; } };\n${use('box.handler')}`,
      `const box = { h: {}, get handler() { const x = this.h; return x; } };\n${use('box.handler')}`,
      `const box = { get handler() { const h = fake; return h; } };\n${use('box.handler')}`,
      // Trap getter opaca ou com efeito; arrow local chamada com efeito.
      use('{ get get() { const f = () => guards.log; return f; } }'),
      'class H { get get() { touch(proxy); return (t, k, r) => Reflect.get(t, k, r); } }\n' +
        use('new H()'),
      `function make() { const f = () => { touch(proxy); return {}; }; const h = f(); return {}; }\n${use('make()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita getter importado direto e herdado por subclasse local', () => {
    // Getter de objeto/classe importado acessado direto no consumidor
    // prova pelo corpo exportado. Subclasse local de classe importada
    // (getter herdado, static ou trap) idem: a base só aparece no
    // `extends`, fora da posição de handler, e precisa inlineiar pela
    // herança. Getter com efeito/opaco, override impuro, escape ou
    // mutação da base importada não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js':
        'export class Box {\n' +
        '  get handler() { const h = {}; if (h) return h; return {}; }\n' +
        '  static get shandler() { const h = {}; return h; }\n}\n' +
        'export class H { get get() { return (t, k, r) => Reflect.get(t, k, r); } }\n' +
        'export const box = { get handler() { const h = {}; return h; } };\n',
      './b.js': "export { Box } from './h.js';\n",
      './d.js': 'export default class Box { get handler() { const h = {}; return h; } }\n',
      './bad.js':
        "import { guards } from './g.js';\n" +
        'declare const touch: (o: object) => void;\n' +
        'export class BadBox { get handler() { touch(BadBox); return {}; } }\n' +
        'export const badBox = { get handler() { touch(badBox); return {}; } };\n' +
        'export class OpaqueBox {\n' +
        '  get handler() { return { get: () => guards.log }; }\n}\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Getter importado direto: objeto, classe, static, trap.
      `import { box } from './h.js';\n${use('box.handler')}`,
      `import { Box } from './h.js';\n${use('new Box().handler')}`,
      `import { Box } from './h.js';\n${use('Box.shandler')}`,
      `import { H } from './h.js';\n${use('new H()')}`,
      // Getter herdado por subclasse local da classe importada.
      `import { Box } from './h.js';\nclass Sub extends Box {}\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\n${use('Sub.shandler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\nconst sub = new Sub();\n${use('sub.handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\nclass Sub2 extends Sub {}\n${use('new Sub2().handler')}`,
      `import { Box } from './h.js';\nclass Sub<T> extends Box {}\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nconst Sub = class extends Box {};\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\nconst handler = new Sub().handler;\n${use('handler')}`,
      `import { H } from './h.js';\nclass Sub extends H {}\n${use('new Sub()')}`,
      // Renomeado, barrel, default e namespace na herança.
      `import { Box as Caixa } from './h.js';\nclass Sub extends Caixa {}\n${use('new Sub().handler')}`,
      `import { Box } from './b.js';\nclass Sub extends Box {}\n${use('new Sub().handler')}`,
      `import Box from './d.js';\nclass Sub extends Box {}\n${use('new Sub().handler')}`,
      `import * as ns from './h.js';\nclass Sub extends ns.Box {}\n${use('new Sub().handler')}`,
      `import * as ns from './h.js';\nclass Sub extends ns.Box {}\n${use('Sub.shandler')}`,
      `import * as ns from './h.js';\nclass Sub extends ns.H {}\n${use('new Sub()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Getter importado com efeito ou retorno opaco, direto e herdado.
      `import { badBox } from './bad.js';\n${use('badBox.handler')}`,
      `import { BadBox } from './bad.js';\nclass Sub extends BadBox {}\n${use('new Sub().handler')}`,
      `import { OpaqueBox } from './bad.js';\nclass Sub extends OpaqueBox {}\n${use('new Sub().handler')}`,
      `import * as ns from './bad.js';\nclass Sub extends ns.BadBox {}\n${use('new Sub().handler')}`,
      // Override impuro, field com efeito, escape/mutação da base.
      `import { Box } from './h.js';\nclass Sub extends Box { get handler() { touch(proxy); return {}; } }\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box { handler = { get: () => guards.log }; }\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box { x = touch(proxy); }\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\ntouch(Box);\n${use('new Sub().handler')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\nBox.prototype.handler = {};\n${use('new Sub().handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita alias de classe importada e local', () => {
    // `const B = Box` (importada inlineada, local, namespace, cadeia,
    // asserção identidade) prova pelo corpo da classe alvo: instância,
    // static, trap, subclasse do alias e instância/handler em const.
    // Escape/mutação/chamada do alias, getter com efeito/opaco, ciclo,
    // alvo desconhecido e override impuro não provam — a ocorrência do
    // alias passa pela mesma conferência da classe.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js':
        'export class Box {\n' +
        '  get handler() { const h = {}; if (h) return h; return {}; }\n' +
        '  static get shandler() { const h = {}; return h; }\n}\n' +
        'export class H { get get() { return (t, k, r) => Reflect.get(t, k, r); } }\n',
      './b.js': "export { Box } from './h.js';\n",
      './d.js': 'export default class Box { get handler() { const h = {}; return h; } }\n',
      './bad.js':
        "import { guards } from './g.js';\n" +
        'declare const touch: (o: object) => void;\n' +
        'export class BadBox { get handler() { touch(BadBox); return {}; } }\n' +
        'export class OpaqueBox {\n' +
        '  get handler() { return { get: () => guards.log }; }\n}\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Alias direto: instância, static, trap, cadeia, consts, subclasse.
      `import { Box } from './h.js';\nconst B = Box;\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\n${use('B.shandler')}`,
      `import { Box } from './h.js';\nconst B = Box;\n${use("B['shandler']")}`,
      `import { H } from './h.js';\nconst A = H;\n${use('new A()')}`,
      `import { Box } from './h.js';\nconst B = Box;\nconst C = B;\n${use('new C().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nconst b = new B();\n${use('b.handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nconst handler = new B().handler;\n${use('handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nclass Sub extends B {}\n${use('new Sub().handler')}`,
      `import { H } from './h.js';\nconst A = H;\nclass Sub extends A {}\n${use('new Sub()')}`,
      `import { Box } from './h.js';\nclass Sub extends Box {}\nconst B = Sub;\n${use('new B().handler')}`,
      // Asserção identidade e anotação no alias.
      `import { Box } from './h.js';\nconst B = (Box);\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box as typeof Box;\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box satisfies typeof Box;\n${use('B.shandler')}`,
      `import { Box } from './h.js';\nconst B = Box!;\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B: typeof Box = Box;\n${use('new B().handler')}`,
      // Barrel, default e namespace via alias.
      `import { Box } from './b.js';\nconst B = Box;\n${use('new B().handler')}`,
      `import Box from './d.js';\nconst B = Box;\n${use('new B().handler')}`,
      `import * as ns from './h.js';\nconst B = ns.Box;\n${use('new B().handler')}`,
      `import * as ns from './h.js';\nconst B = ns.Box;\n${use('B.shandler')}`,
      `import * as ns from './h.js';\nconst A = ns.H;\n${use('new A()')}`,
      `import * as ns from './h.js';\nconst B = ns.Box;\nclass Sub extends B {}\n${use('new Sub().handler')}`,
      // Classe local e classe expressão local via alias.
      `class Box { get handler() { const h = {}; return h; } }\nconst B = Box;\n${use('new B().handler')}`,
      `class Box { static get shandler() { const h = {}; return h; } }\nconst B = Box;\n${use('B.shandler')}`,
      `const Box = class { get handler() { const h = {}; return h; } };\nconst B = Box;\n${use('new B().handler')}`,
      `class H { static get(t, k, r) { return Reflect.get(t, k, r); } }\nconst A = H;\n${use('A')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Getter com efeito/opaco atrás do alias.
      `import { BadBox } from './bad.js';\nconst B = BadBox;\n${use('new B().handler')}`,
      `import { OpaqueBox } from './bad.js';\nconst B = OpaqueBox;\n${use('new B().handler')}`,
      // Escape, mutação, chamada e sombra do alias (cadeia idem).
      `import { Box } from './h.js';\nconst B = Box;\ntouch(B);\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nconst C = B;\ntouch(C);\n${use('new C().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nB.prototype.handler = {};\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nB.shandler = {};\n${use('B.shandler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nB();\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nObject.assign(B, {});\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nconst arr = [B];\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nfunction f(B) { return B; }\n${use('new B().handler')}`,
      `import * as ns from './h.js';\nconst B = ns.Box;\ntouch(B);\n${use('new B().handler')}`,
      // Reatribuição, condicional, ciclo, desconhecido, override impuro.
      `import { Box } from './h.js';\nlet B = Box;\nB = fake;\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = copy ? Box : fake;\n${use('new B().handler')}`,
      `const A = B;\nconst B = A;\n${use('new A().handler')}`,
      `const B = fake;\n${use('new B().handler')}`,
      `import { Box } from './h.js';\nconst B = Box;\nclass Sub extends B { get handler() { touch(proxy); return {}; } }\n${use('new Sub().handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita alias de objeto e desestruturação de getter', () => {
    // Alias identidade de objeto/instância (`const b = box`, cadeia,
    // asserção) e folha única de desestruturação de getter
    // (`const { handler } = box`, rename/quoted/atribuição) provam
    // pelo corpo do getter alvo. Escape/mutação pelo alias ou pela
    // fonte, getter com efeito, irmã/rest/default na desestruturação,
    // sombra, ciclo e reatribuição não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js':
        'export class Box {\n' +
        '  get handler() { const inner = {}; if (inner) return inner; return {}; }\n}\n' +
        'export class H { get get() { return (t, k, r) => Reflect.get(t, k, r); } }\n' +
        'export const box = { get handler() { const inner = {}; return inner; } };\n',
      './bad.js':
        "import { guards } from './g.js';\n" +
        'declare const touch: (o: object) => void;\n' +
        'export const badBox = { get handler() { touch(badBox); return {}; } };\n' +
        'export const boxOther = { get handler() { return {}; }, get other() { touch(boxOther); return {}; } };\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Alias de objeto importado/local: direto, cadeia, asserção, bracket.
      `import { box } from './h.js';\nconst b = box;\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = box;\nconst c = b;\n${use('c.handler')}`,
      `import { box } from './h.js';\nconst b = (box);\n${use("b['handler']")}`,
      `import { box } from './h.js';\nconst b = box as typeof box;\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = box!;\n${use('b.handler')}`,
      `const box = { get handler() { const inner = {}; return inner; } };\nconst b = box;\n${use('b.handler')}`,
      `import * as ns from './h.js';\nconst b = ns.box;\n${use('b.handler')}`,
      // Alias de instância e trap via alias.
      `import { Box } from './h.js';\nconst inst = new Box();\nconst i2 = inst;\n${use('i2.handler')}`,
      `import { H } from './h.js';\nconst inst = new H();\nconst i2 = inst;\n${use('i2')}`,
      `const h = { get(t, k, r) { return Reflect.get(t, k, r); } };\nconst h2 = h;\n${use('h2')}`,
      // Handler em const via alias e alias do handler.
      `import { box } from './h.js';\nconst b = box;\nconst hx = b.handler;\n${use('hx')}`,
      `import { box } from './h.js';\nconst hx = box.handler;\nconst h2 = hx;\n${use('h2')}`,
      // Desestruturação de getter: importado, rename, quoted, instância,
      // local, via alias e atribuição desestruturada.
      `import { box } from './h.js';\nconst { handler } = box;\n${use('handler')}`,
      `import { box } from './h.js';\nconst { handler: hx } = box;\n${use('hx')}`,
      `import { box } from './h.js';\nconst { 'handler': hx } = box;\n${use('hx')}`,
      `import { Box } from './h.js';\nconst { handler } = new Box();\n${use('handler')}`,
      `const box = { get handler() { const inner = {}; return inner; } };\nconst { handler } = box;\n${use('handler')}`,
      `import { box } from './h.js';\nconst b = box;\nconst { handler } = b;\n${use('handler')}`,
      `import { box } from './h.js';\nlet handler;\n({ handler } = box);\n${use('handler')}`,
      // Objeto plain via alias/desestruturação segue provando.
      `const opts = { handler: {} };\nconst optsAlias = opts;\n${use('optsAlias.handler')}`,
      `const opts = { handler: {} };\nconst { handler } = opts;\n${use('handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Getter com efeito atrás de alias/desestruturação.
      `import { badBox } from './bad.js';\nconst b = badBox;\n${use('b.handler')}`,
      `import { badBox } from './bad.js';\nconst { handler } = badBox;\n${use('handler')}`,
      // Escape/mutação pelo alias, pela cadeia ou pela fonte.
      `import { box } from './h.js';\nconst b = box;\ntouch(b);\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = box;\nconst c = b;\ntouch(c);\n${use('c.handler')}`,
      `import { box } from './h.js';\nconst b = box;\ntouch(box);\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = box;\nb.handler = {};\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = box;\nconst c = b;\nc.handler = {};\n${use('c.handler')}`,
      `import { box } from './h.js';\nconst { handler } = box;\ntouch(box);\n${use('handler')}`,
      `import { box } from './h.js';\nconst { handler } = box;\nbox.handler = {};\n${use('handler')}`,
      // Irmã/rest/default avaliariam outro getter ou copiariam a fonte.
      `import { boxOther } from './bad.js';\nconst { handler, other } = boxOther;\n${use('handler')}`,
      `import { boxOther } from './bad.js';\nconst { handler, ...rest } = boxOther;\n${use('handler')}`,
      `import { badBox } from './bad.js';\nconst { handler = {} } = badBox;\n${use('handler')}`,
      // Sombra, ciclo, reatribuição e condicional não provam.
      `import { box } from './h.js';\nconst b = box;\nfunction f(b) { return b; }\n${use('b.handler')}`,
      `const a = b;\nconst b = a;\n${use('a.handler')}`,
      `import { box } from './h.js';\nlet b = box;\nb = fake;\n${use('b.handler')}`,
      `import { box } from './h.js';\nlet b = box;\n${use('b.handler')}`,
      `import { box } from './h.js';\nconst b = copy ? box : fake;\n${use('b.handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita arrow/function local em const chamada no retorno', () => {
    // Arrow/function expression em `const` local chamada no retorno
    // (`const make = () => { const inner = {}; return inner; };
    // return make();`) prova pelo corpo da declaração, em paridade
    // com declaração de função local: corpo-expressão/statements,
    // parâmetro/default/rest/pattern, trap delegante, aninhada,
    // alias, getter local/importado, async aguardada, generator via
    // `next().value`, resultado em const, ternário, ramo `if`,
    // genérica/anotada, captura de local interno e callback `.then`.
    // Efeito, retorno fake/opaco, escape, reatribuição, sombra,
    // async sem await, recursão, argumento/default com efeito e
    // captura de parâmetro ou de local mutado depois não provam.
    // Pattern/segundo declarador/ramos homônimos provam pela
    // substituição do local, que vira IIFE direta (matriz seguinte);
    // ternário de arrow em const segue sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js':
        'export const box = { get handler() { const make = () => ({}); return make(); } };\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Corpo em statements/expressão, parâmetro, default, rest, pattern.
      `const f = () => { const make = () => { const inner = {}; return inner; }; return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { const make = (x) => x; return make({}); };\n${use('f()')}`,
      `const f = () => { const make = x => x; return make({}); };\n${use('f()')}`,
      `const f = () => { const make = (x = {}) => x; return make(); };\n${use('f()')}`,
      `const f = () => { const make = (...args) => args[0]; return make({}); };\n${use('f()')}`,
      `const f = () => { const make = ({ h }) => h; return make({ h: {} }); };\n${use('f()')}`,
      // Trap delegante, statements com if, aninhada e alias.
      `const f = () => { const make = () => ({ get(t, k, r) { return Reflect.get(t, k, r); } }); return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => { const inner = {}; if (inner) return inner; return {}; }; return make(); };\n${use('f()')}`,
      `const f = () => { const inner = () => ({}); const make = () => inner(); return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); const m2 = make; return m2(); };\n${use('f()')}`,
      // Getter local/importado e objeto com arrow chamada na propriedade.
      `const box = { get handler() { const make = () => ({}); return make(); } };\n${use('box.handler')}`,
      `import { box } from './h.js';\n${use('box.handler')}`,
      // Async aguardada, generator, resultado em const, ternário, if.
      `const f = async () => { const make = async () => ({}); return await make(); };\nconst hx = await f();\n${use('hx')}`,
      `const f = () => { const make = async () => ({}); return make(); };\nconst hx = await f();\n${use('hx')}`,
      `const f = () => { const make = function* () { yield {}; }; return make().next().value; };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); const hx = make(); return hx; };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); return copy ? make() : {}; };\n${use('f()')}`,
      `const f = () => { if (copy) { const make = () => ({}); return make(); } return {}; };\n${use('f()')}`,
      // Function expression nomeada/anônima, genérica, anotada, captura.
      `const f = () => { const make = function () { return {}; }; return make(); };\n${use('f()')}`,
      `const f = () => { const make = function named() { return {}; }; return make(); };\n${use('f()')}`,
      `const f = () => { const make = <T>(x: T) => x; return make({}); };\n${use('f()')}`,
      `const f = () => { const make: () => object = () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { const make = (): object => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { const inner = {}; const make = () => inner; return make(); };\n${use('f()')}`,
      // Yield de chamada local e callback .then devolvendo a chamada.
      `function* gen() { const make = () => ({}); yield make(); }\n${use('gen().next().value')}`,
      `const hx = await Promise.resolve({}).then(() => { const make = () => ({}); return make(); });\n${use('hx')}`,
      // Pattern, segundo declarador e ramos homônimos: a substituição
      // do local vira IIFE direta provada pelo corpo.
      `const f = () => { const { make } = { make: () => ({}) }; return make(); };\n${use('f()')}`,
      `const f = () => { const seed = 1, make = () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { if (copy) { const make = () => ({}); return make(); } const make = () => ({}); return make(); };\n${use('f()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Efeito, retorno fake/opaco e escape antes da chamada.
      `const f = () => { const make = () => { touch(proxy); return {}; }; return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => fake; return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => fake(); return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); touch(make); return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => ({}); const arr = [make]; return make(); };\n${use('f()')}`,
      // Reatribuição, sombra, async sem await e recursão.
      `const f = () => { let make = () => ({}); make = () => fake; return make(); };\n${use('f()')}`,
      `const f = (make) => { return make(); };\n${use('f(() => fake)')}`,
      `const f = () => { const make = async () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { const make = () => make(); return make(); };\n${use('f()')}`,
      // Argumento/default com efeito e captura não provada.
      `const f = () => { const make = (x) => ({}); return make(touch(proxy)); };\n${use('f()')}`,
      `const f = () => { const make = (x = touch(proxy)) => ({}); return make(); };\n${use('f()')}`,
      `const f = (h) => { const make = () => h; return make(); };\n${use('f({})')}`,
      `const f = () => { let inner = {}; const make = () => inner; inner = fake; return make(); };\n${use('f()')}`,
      // Ternário de arrow em const e variantes com efeito/fake das
      // formas que provam por substituição.
      `const f = () => { const make = copy ? () => ({}) : () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { const { make } = fake; return make(); };\n${use('f()')}`,
      `const f = () => { const { make } = { get make() { touch(proxy); return () => ({}); } }; return make(); };\n${use('f()')}`,
      `const f = () => { const seed = touch(proxy), make = () => ({}); return make(); };\n${use('f()')}`,
      `const f = () => { if (copy) { const make = () => fake; return make(); } const make = () => ({}); return make(); };\n${use('f()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita IIFE direta de arrow/function como handler', () => {
    // IIFE direta (`(() => ({}))()`, `(function () { return {}; })()`)
    // prova pelo corpo do callee, em paridade com factory nomeada:
    // parâmetro/default/rest/pattern, trap delegante, statements,
    // aninhada, resultado em const, getter local/importado, async
    // aguardada/adotada, generator via `next().value`/`yield*`/
    // iterator em const, captura de local/módulo/parâmetro com
    // binding provado, argumento local/parâmetro/módulo, composição
    // spread/assign/freeze, genérica/type args e callback `.then`.
    // Efeito, retorno fake/opaco, argumento/default com efeito,
    // async sem await, captura fake/sombra, recursão nomeada,
    // spread/optional/tagged/vírgula/callee condicional/bind/call,
    // `this`/`arguments`, mutação posterior do capturado e thenable
    // aguardado não provam. Assert no callee e membro do resultado
    // provam na matriz seguinte; argumento extra e ternário direto
    // seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js': 'export const box = { get handler() { return (() => ({}))(); } };\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Direta: arrow/function, parâmetro, default, rest, pattern, trap.
      use('(() => ({}))()'),
      use('(function () { return {}; })()'),
      use('function () { return {}; }()'),
      use('(x => x)({})'),
      use('((x) => x)({})'),
      use('((x = {}) => x)()'),
      use('((...args) => args[0])({})'),
      use('(({ h }) => h)({ h: {} })'),
      use('(() => ({ get(t, k, r) { return Reflect.get(t, k, r); } }))()'),
      use('(() => { const inner = {}; return inner; })()'),
      // Factory, aninhada, const, getter local/importado, composição.
      `const f = () => { return (() => ({}))(); };\n${use('f()')}`,
      `const f = () => (() => ({}))();\n${use('f()')}`,
      use('(() => (() => ({}))())()'),
      `const hx = (() => ({}))();\n${use('hx')}`,
      `const box = { get handler() { return (() => ({}))(); } };\n${use('box.handler')}`,
      `import { box } from './h.js';\n${use('box.handler')}`,
      use('{ ...(() => ({}))() }'),
      use('Object.assign({}, (() => ({}))())'),
      use('Object.freeze((() => ({}))())'),
      // Async aguardada/adotada e generator next/yield*/iterator.
      use('await (async () => ({}))()'),
      `const f = async () => { return await (async () => ({}))(); };\nconst hx = await f();\n${use('hx')}`,
      `const f = () => { return (async () => ({}))(); };\nconst hx = await f();\n${use('hx')}`,
      use('(function* () { yield {}; })().next().value'),
      use('(await (async function* () { yield {}; })().next()).value'),
      `function* gen() { yield (() => ({}))(); }\n${use('gen().next().value')}`,
      `function* gen() { yield* (function* () { yield {}; })(); }\n${use('gen().next().value')}`,
      `const it = (function* () { yield {}; })();\n${use('it.next().value')}`,
      // Captura e argumento com binding provado; genérica e .then.
      `const f = () => { const inner = {}; return (() => inner)(); };\n${use('f()')}`,
      `const inner = {};\n${use('(() => inner)()')}`,
      `const make = () => ({});\n${use('(() => make())()')}`,
      `const f = (h) => { return (() => h)(); };\n${use('f({})')}`,
      `const f = () => { const inner = {}; return ((x) => x)(inner); };\n${use('f()')}`,
      `const f = (h) => { return ((x) => x)(h); };\n${use('f({})')}`,
      use('(<T>(x: T) => x)({})'),
      use('(<T>(x: T) => x)<object>({})'),
      `const hx = await Promise.resolve({}).then(() => (() => ({}))());\n${use('hx')}`,
      // Reatribuição do capturado depois da IIFE não atinge o resultado.
      `const f = () => { let inner = {}; const hx = (() => inner)(); inner = fake; return hx; };\n${use('f()')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Efeito, retorno fake/opaco, argumento/default com efeito.
      use('(() => { touch(proxy); return {}; })()'),
      use('(() => fake)()'),
      use('(() => fake())()'),
      use('((x) => ({}))(touch(proxy))'),
      use('((x = touch(proxy)) => ({}))()'),
      use('(() => ({}))(touch(proxy))'),
      // Async sem await, captura fake/sombra, recursão, this/arguments.
      use('(async () => ({}))()'),
      use('(async function* () { yield {}; })().next().value'),
      `const f = (h) => { return (() => h)(); };\n${use('f(fake)')}`,
      `const h = {};\nconst f = (h) => { return (() => h)(); };\n${use('f(fake)')}`,
      `const inner = {};\n${use('((inner) => inner)(fake)')}`,
      `const inner = {};\n${use('(() => { const inner = fake; return inner; })()')}`,
      use('(function named() { return named(); })()'),
      use('(function () { return this; })()'),
      use('(function () { return arguments[0]; })(fake)'),
      // Forma não direta: spread/optional/tagged/vírgula/condicional/bind.
      use('((x) => x)(...[{}])'),
      use('(() => ({}))?.()'),
      use('(() => ({}))``'),
      use('((touch(proxy), () => ({})))()'),
      use('(copy ? () => ({}) : () => ({}))()'),
      use('(() => ({})).bind(null)()'),
      use('(() => ({})).call(null)'),
      // Mutação posterior do capturado, escape repetido, thenable.
      `const inner = {};\nconst hx = (() => inner)();\ninner.get = (t, k) => fake;\n${use('hx')}`,
      `const inner = {};\ntouch((() => inner)());\n${use('(() => inner)()')}`,
      use('(() => { const inner = {}; inner.get = (t, k) => fake; return inner; })()'),
      use('await (async () => ({ then() {} }))()'),
      `const it = (function* () { yield {}; })();\nconst a = it.next().value;\n${use('it.next().value')}`,
      // Residuais: arg extra e ternário direto.
      use('(() => ({}))(1)'),
      use('copy ? (() => ({}))() : {}'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita assert no callee e membro do resultado da IIFE', () => {
    // Assert é identidade: `as`/`satisfies`/`!`/angular no callee,
    // encadeado, no resultado e no container do membro provam pelo
    // corpo — fake, efeito, argumento com efeito, callee condicional/
    // bind, async sem await e tipo disfarçando chamada não provam.
    // Membro do resultado (`.handler`, bracket, aninhado, array,
    // optional, getter, captura/argumento/default/rest, statements,
    // ternário de retorno, async aguardado, generator
    // `next().value`/iterator) desce ao retorno/yield conferido:
    // membro fake/ausente, efeito no corpo/outra propriedade, getter
    // com efeito, argumento fake/com efeito, mutação posterior do
    // capturado e async sem await não provam. Pattern de parâmetro
    // no membro e `yield*` de IIFE que devolve array seguem sem
    // prova; factory nomeada `make().handler`/assert no callee
    // prova na matriz seguinte e callback `.then(b => b.handler)`
    // na matriz própria do callback.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
      './h.js':
        'export const box = { get handler() { return (() => ({ handler: {} }))().handler; } };\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Assert no callee: as/satisfies/!/angular, encadeado, param/captura.
      use('((() => ({})) as () => object)()'),
      use('((() => ({})) as unknown as () => object)()'),
      use('((() => ({})) satisfies () => object)()'),
      use('((() => ({}))!)()'),
      use('(() => ({}))!()'),
      use('(<() => object>(() => ({})))()'),
      use('(((x) => x) as (x: object) => object)({})'),
      `const inner = {};\n${use('((() => inner) as () => object)()')}`,
      use('await ((async () => ({})) as () => Promise<object>)()'),
      use('((function* () { yield {}; }) as () => Generator<object>)().next().value'),
      // Assert no resultado/container.
      use('((() => ({}))() as { get?: unknown })'),
      use('((() => ({}))() satisfies object)'),
      use('((() => ({}))()!)'),
      use('(<object>(() => ({}))())'),
      use('((() => ({ handler: {} }))() as { handler: object }).handler'),
      use('(() => ({ handler: {} }))()!.handler'),
      // Membro: direto, bracket, aninhado, array, optional, getter, trap.
      use('(() => ({ handler: {} }))().handler'),
      use("(() => ({ handler: {} }))()['handler']"),
      use('(() => ({ a: { handler: {} } }))().a.handler'),
      use('(() => [{}])()[0]'),
      use('(() => ({ handler: {} }))()?.handler'),
      use('(() => ({ get handler() { return {}; } }))().handler'),
      use('(() => ({ handler: { get(t, k, r) { return Reflect.get(t, k, r); } } }))().handler'),
      use('(() => ({ handler: fake, handler: {} }))().handler'),
      // Membro: captura, argumento, default, rest, statements, ternário.
      `const box = { handler: {} };\n${use('(() => box)().handler')}`,
      use('((box) => box)({ handler: {} }).handler'),
      use('((box = { handler: {} }) => box)().handler'),
      use('((...args) => args[0])({ handler: {} }).handler'),
      use('(() => { const box = { handler: {} }; return box; })().handler'),
      use('(() => copy ? { handler: {} } : { handler: {} })().handler'),
      `const k = 'handler';\n${use('(() => ({ handler: {} }))()[k]')}`,
      // Membro: const, composição, factory/getter, async, generator.
      `const box = (() => ({ handler: {} }))();\n${use('box.handler')}`,
      `const hx = (() => ({ handler: {} }))().handler;\n${use('hx')}`,
      use('{ ...(() => ({ handler: {} }))().handler }'),
      use('Object.freeze((() => ({ handler: {} }))().handler)'),
      `const f = () => { return (() => ({ handler: {} }))().handler; };\n${use('f()')}`,
      `import { box } from './h.js';\n${use('box.handler')}`,
      use('(await (async () => ({ handler: {} }))()).handler'),
      use(
        '(await ((async () => ({ handler: {} })) as () => Promise<{ handler: object }>)()).handler',
      ),
      use('(function* () { yield { handler: {} }; })().next().value.handler'),
      use('(function* () { const box = { handler: {} }; yield box; })().next().value.handler'),
      use('(function* () { return { handler: {} }; })().next().value.handler'),
      `const it = (function* () { yield { handler: {} }; })();\n${use('it.next().value.handler')}`,
      use('((() => ({ handler: {} })) as () => { handler: object })().handler'),
      use('((() => ({ handler: {} }))().handler as object)'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Assert não salva fake/efeito/condicional/bind/async sem await.
      use('((() => fake) as () => object)()'),
      use('((() => { touch(proxy); return {}; }) as () => object)()'),
      use('(((x) => x) as (x: object) => object)(touch(proxy))'),
      use('((copy ? () => ({}) : () => ({})) as () => object)()'),
      use('((() => ({})) as () => object).bind(null)()'),
      use('((() => ({})) as touch(proxy))()'),
      use('((() => fake)() as object)'),
      use('((async () => ({})) as () => Promise<object>)()'),
      use('((function* () { yield {}; }) as () => Generator<object>)()'),
      `const inner = {};\nconst hx = ((() => inner) as () => object)();\ninner.get = (t, k) => fake;\n${use('hx')}`,
      // Membro fake/ausente/efeito/getter/argumento/mutação/async.
      use('(() => ({ handler: fake }))().handler'),
      use('(() => ({}))().handler'),
      use('(() => { touch(proxy); return { handler: {} }; })().handler'),
      use('(() => ({ handler: {}, other: touch(proxy) }))().handler'),
      use('(() => ({ get handler() { touch(proxy); return {}; } }))().handler'),
      use('(() => ({ handler: { get(t, k) { return fake; } } }))().handler'),
      use('(() => ({ handler: {}, handler: fake }))().handler'),
      use('((box) => box)(fake).handler'),
      use('((box) => box)(touch(proxy)).handler'),
      `const box = { handler: {} };\nconst hx = (() => box)().handler;\nbox.handler = fake;\n${use('hx')}`,
      use('(async () => ({ handler: {} }))().handler'),
      use('(function* () { yield { handler: fake }; })().next().value.handler'),
      use('((() => ({ handler: fake })) as () => { handler: object })().handler'),
      use('(() => fake)()?.handler'),
      // Residual: yield* array.
      `function* gen() { yield* (() => [{ handler: {} }])(); }\n${use('gen().next().value.handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita membro e assert no callee de factory nomeada', () => {
    // Membro do resultado (`make().handler`, bracket, aninhado,
    // array, optional, chave const, getter, trap, duplicada) e
    // assert no callee (`(make as T)()`, satisfies, `!`, angular,
    // encadeado, com membro, no resultado, generator/iterator/
    // yield*) provam pelo corpo da factory nomeada: parâmetro,
    // default, rest, statements, ternário de retorno, captura,
    // alias, genérica/type args, const, composição spread/freeze/
    // assign, retorno de factory/getter, yield e async com await
    // antes do membro. Membro fake/ausente, efeito no corpo/outra
    // propriedade, getter com efeito, argumento fake/com efeito,
    // async sem await ou com await depois do membro
    // (`await make().handler` aguarda o membro, não o resultado),
    // mutação posterior do capturado, assert sobre fake/efeito/
    // tipo disfarçando chamada, optional/bind, argumento extra,
    // recursão, escape da factory e thenable aguardado não provam.
    // Factory importada segue sem prova; pattern de parâmetro no
    // membro e callback `.then(b => b.handler)` provam nas
    // matrizes próprias seguintes.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      // Membro: direto, bracket, aninhado, array, optional, chave, getter.
      `const make = () => ({ handler: {} });\n${use('make().handler')}`,
      `const make = () => ({ handler: {} });\n${use("make()['handler']")}`,
      `const make = () => ({ a: { handler: {} } });\n${use('make().a.handler')}`,
      `const make = () => [{}];\n${use('make()[0]')}`,
      `const make = () => ({ handler: {} });\n${use('make()?.handler')}`,
      `const k = 'handler';\nconst make = () => ({ handler: {} });\n${use('make()[k]')}`,
      `const make = () => ({ get handler() { return {}; } });\n${use('make().handler')}`,
      `const make = () => ({ handler: { get(t, k, r) { return Reflect.get(t, k, r); } } });\n${use('make().handler')}`,
      `const make = () => ({ handler: fake, handler: {} });\n${use('make().handler')}`,
      `function make() { return { handler: {} }; }\n${use('make().handler')}`,
      // Membro: parâmetro, default, rest, statements, ternário, captura.
      `const make = (box) => box;\n${use('make({ handler: {} }).handler')}`,
      `const make = (box = { handler: {} }) => box;\n${use('make().handler')}`,
      `const make = (...args) => args[0];\n${use('make({ handler: {} }).handler')}`,
      `const make = () => { const box = { handler: {} }; return box; };\n${use('make().handler')}`,
      `const make = () => copy ? { handler: {} } : { handler: {} };\n${use('make().handler')}`,
      `const box = { handler: {} };\nconst make = () => box;\n${use('make().handler')}`,
      `const make = () => ({ handler: {} });\nconst alias = make;\n${use('alias().handler')}`,
      `const make = <T>(box: T) => box;\n${use('make({ handler: {} }).handler')}`,
      `const make = <T>(box: T) => box;\n${use('make<object>({ handler: {} }).handler')}`,
      // Membro: const, composição, factory/getter/yield, async, generator.
      `const make = () => ({ handler: {} });\nconst hx = make().handler;\n${use('hx')}`,
      `const make = () => ({ handler: {} });\n${use('{ ...make().handler }')}`,
      `const make = () => ({ handler: {} });\n${use('Object.freeze(make().handler)')}`,
      `const make = () => ({ handler: {} });\n${use('Object.assign({}, make().handler)')}`,
      `const make = () => ({ handler: {} });\nconst f = () => { return make().handler; };\n${use('f()')}`,
      `const make = () => ({ handler: {} });\nconst box = { get handler() { return make().handler; } };\n${use('box.handler')}`,
      `const make = () => ({ handler: {} });\nfunction* gen() { yield make().handler; }\n${use('gen().next().value')}`,
      `const make = async () => ({ handler: {} });\n${use('(await make()).handler')}`,
      `const make = async () => ({ handler: {} });\nconst f = async () => { return (await make()).handler; };\nconst hx = await f();\n${use('hx')}`,
      `function* make() { yield { handler: {} }; }\n${use('make().next().value.handler')}`,
      // Assert no callee: as/satisfies/!/angular/encadeado, membro, resultado.
      `const make = () => ({});\n${use('(make as () => object)()')}`,
      `const make = () => ({});\n${use('(make satisfies () => object)()')}`,
      `const make = () => ({});\n${use('(make!)()')}`,
      `const make = () => ({});\n${use('make!()')}`,
      `const make = () => ({});\n${use('(<() => object>make)()')}`,
      `const make = () => ({});\n${use('(make as unknown as () => object)()')}`,
      `const make = () => ({ handler: {} });\n${use('(make as () => { handler: object })().handler')}`,
      `const make = () => ({ handler: {} });\n${use('(make() as { handler: object }).handler')}`,
      `const make = () => ({ handler: {} });\n${use('(make().handler as object)')}`,
      `const make = () => ({ handler: {} });\n${use('make()!.handler')}`,
      `const make = () => ({ handler: {} });\n${use('(make()).handler')}`,
      `const inner = {};\nconst make = (x) => x;\n${use('(make as (x: object) => object)(inner)')}`,
      `const make = () => ({});\nconst f = () => { return (make as () => object)(); };\n${use('f()')}`,
      `function* make() { yield {}; }\n${use('(make as () => Generator<object>)().next().value')}`,
      `function* make() { yield {}; }\nconst it = (make as () => Generator<object>)();\n${use('it.next().value')}`,
      `function* make() { yield {}; }\nfunction* gen() { yield* (make as () => Generator<object>)(); }\n${use('gen().next().value')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Membro fake/ausente/efeito/getter/argumento/async/mutação.
      `const make = () => ({ handler: fake });\n${use('make().handler')}`,
      `const make = () => ({});\n${use('make().handler')}`,
      `const make = () => { touch(proxy); return { handler: {} }; };\n${use('make().handler')}`,
      `const make = () => ({ handler: {}, other: touch(proxy) });\n${use('make().handler')}`,
      `const make = () => ({ get handler() { touch(proxy); return {}; } });\n${use('make().handler')}`,
      `const make = (box) => box;\n${use('make(fake).handler')}`,
      `const make = (box) => box;\n${use('make(touch(proxy)).handler')}`,
      `const make = async () => ({ handler: {} });\n${use('make().handler')}`,
      `const make = async () => ({ handler: {} });\n${use('await make().handler')}`,
      `const box = { handler: {} };\nconst make = () => box;\nconst hx = make().handler;\nbox.handler = fake;\n${use('hx')}`,
      `const make = () => ({ handler: fake });\n${use('make()?.handler')}`,
      `const make = () => ({ handler: {}, handler: fake });\n${use('make().handler')}`,
      `const make = async () => ({ handler: { then() {} } });\n${use('(await make()).handler')}`,
      // Assert não salva fake/efeito/argumento/tipo-chamada/async/escape.
      `const make = () => fake;\n${use('(make as () => object)()')}`,
      `const make = () => { touch(proxy); return {}; };\n${use('(make as () => object)()')}`,
      `const make = (x) => ({});\n${use('(make as (x: object) => object)(touch(proxy))')}`,
      `const make = () => ({});\n${use('(make as touch(proxy))()')}`,
      `const make = async () => ({});\n${use('(make as () => Promise<object>)()')}`,
      `const make = () => ({});\n${use('((copy ? make : make) as () => object)()')}`,
      `const make = () => ({});\nconst stored = make as () => object;\n${use('stored()')}`,
      `const inner = {};\nconst make = () => inner;\nconst hx = (make as () => object)();\ninner.get = (t, k) => fake;\n${use('hx')}`,
      // Forma não direta, extra, recursão, escape da factory.
      `const make = () => ({ handler: {} });\n${use('make?.().handler')}`,
      `const make = () => ({ handler: {} });\n${use('make.bind(null)().handler')}`,
      `const make = () => ({ handler: {} });\n${use('make(1).handler')}`,
      `const make = () => make();\n${use('make().handler')}`,
      `const make = () => ({ handler: {} });\ntouch(make);\n${use('make().handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita pattern de parâmetro no membro do resultado da factory', () => {
    // Folha de pattern como valor direto do literal retornado
    // (shorthand, rename, aninhado, array, default de folha/grupo,
    // rest, irmã, statements, bracket/optional, const, async com
    // await, generator, segundo parâmetro, assert no callee, IIFE,
    // método, ternário puro, elemento de array, local shorthand)
    // prova pelo binding derivado do argumento, com membro do
    // resultado. Folha fake/ausente/null com default, irmã/default
    // avaliado com efeito, argumento opaco/getter com efeito, async
    // sem await, argumento extra, chave computada no pattern ou no
    // literal, captura em arrow/método/trap/getter, ternário com
    // efeito, outra propriedade com efeito, duplicada fake por
    // último, valor composto (`??`) e parâmetro na condição não
    // provam. Freeze/assign/spread de literal e ternário como
    // valor da entrada seguem sem prova (classificação do literal).
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'declare const flag: boolean;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    for (const body of [
      `const make = ({ handler }) => ({ handler });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ h: handler }) => ({ handler });\n${use('make({ h: {} }).handler')}`,
      `const make = ({ a: { handler } }) => ({ handler });\n${use('make({ a: { handler: {} } }).handler')}`,
      `const make = ([handler]) => ({ handler });\n${use('make([{}]).handler')}`,
      `const make = ({ handler = {} }) => ({ handler });\n${use('make({}).handler')}`,
      `const make = ({ handler } = { handler: {} }) => ({ handler });\n${use('make().handler')}`,
      `const make = ({ x, ...rest }) => ({ handler: rest });\n${use('make({ x: 1 }).handler')}`,
      `const make = ({ x, handler }) => ({ handler });\n${use('make({ x: 1, handler: {} }).handler')}`,
      `function make({ handler }) { return { handler }; }\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => { return { handler }; };\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ a: { handler } });\n${use('make({ handler: {} }).a.handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use("make({ handler: {} })['handler']")}`,
      `const make = ({ handler }) => ({ handler });\n${use('make({ handler: {} })?.handler')}`,
      `const make = ({ handler }) => ({ handler });\nconst hx = make({ handler: {} }).handler;\n${use('hx')}`,
      `const make = async ({ handler }) => ({ handler });\n${use('(await make({ handler: {} })).handler')}`,
      `function* make({ handler }) { yield { handler }; }\n${use('make({ handler: {} }).next().value.handler')}`,
      `const make = (flag, { handler }) => ({ handler });\n${use('make(true, { handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use('(make as (o: object) => { handler: object })({ handler: {} }).handler')}`,
      use('(({ handler }) => ({ handler }))({ handler: {} }).handler'),
      use('(({ h: handler }) => ({ handler }))({ h: {} }).handler'),
      use('(({ a: { handler } }) => ({ handler }))({ a: { handler: {} } }).handler'),
      use('(({ handler = {} }) => ({ handler }))({}).handler'),
      `const box = { make({ handler }) { return { handler }; } };\n${use('box.make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => flag ? { handler } : { handler };\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => [handler];\n${use('make({ handler: {} })[0]')}`,
      `const make = ({ handler }) => [1, handler];\n${use('make({ handler: {} })[1]')}`,
      `const make = ({ handler }) => { const box = { handler }; return box; };\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ h }) => ({ 'handler': h });\n${use('make({ h: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler: fake, handler });\n${use('make({ handler: {} }).handler')}`,
      // Parâmetro simples como valor do literal: mesma posição.
      `const make = (handler) => ({ handler });\n${use('make({}).handler')}`,
      `const make = (h) => ({ handler: h });\n${use('make({}).handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      `const make = ({ handler }) => ({ handler });\n${use('make({ handler: fake }).handler')}`,
      `const make = ({ x, handler }) => ({ handler });\n${use('make({ x: touch(proxy), handler: {} }).handler')}`,
      `const make = ({ x = touch(proxy), handler }) => ({ handler });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use('make(fake).handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use('make({}).handler')}`,
      `const make = ({ handler = {} }) => ({ handler });\n${use('make({ handler: null }).handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use('make({ get handler() { touch(proxy); return {}; } }).handler')}`,
      `const make = async ({ handler }) => ({ handler });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler });\n${use('make({ handler: {} }, 1).handler')}`,
      `declare const k: string;\nconst make = ({ [k]: handler }) => ({ handler });\n${use('make({ handler: {} }).handler')}`,
      `declare const k: string;\nconst make = ({ handler }) => ({ [k]: handler });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ ...rest }) => ({ handler: rest });\n${use('make({ get: () => guards.log }).handler')}`,
      `const make = ({ handler }) => ({ handler: () => handler });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler() { return handler; } });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ get handler() { return handler; } });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler: { get(t, k) { touch(handler); return Reflect.get(t, k); } } });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => touch(proxy) ? { handler } : { handler };\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler, other: touch(proxy) });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler, handler: fake });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => ({ handler: handler ?? fake });\n${use('make({ handler: {} }).handler')}`,
      `const make = ({ handler }) => handler ? { handler } : { handler: fake };\n${use('make({ handler: {} }).handler')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita callback .then com membro do parâmetro', () => {
    // Membro do parâmetro (`b => b.handler`, bracket, aninhado,
    // array, optional, assert, freeze/spread/assign do membro,
    // ternário/lógico, statements com local/alias/rest/
    // desestruturação simples e aninhada) desce ao valor resolvido
    // conferido da base: factory async nomeada, IIFE async,
    // `Promise.resolve`, captura, const de promise (factory/IIFE),
    // factory sync que devolve promise, cadeia com catch/finally/
    // segundo then/onRejected e membro do resultado da cadeia
    // (`(await base).handler`, `(await Promise.resolve(box)).handler`,
    // `(await pr).handler`, `(await make().catch(cb)).handler`).
    // Membro fake/ausente, getter com efeito, outra propriedade ou
    // argumento com efeito, base sync/desconhecida/thenable, sem
    // await, callback opaco/que muta/que escapa parâmetro ou
    // membro, membro do valor rejeitado em catch/onRejected,
    // spread/assign do parâmetro sem entrada posterior que defina
    // a chave do membro e escape da const base não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const mk = 'const make = async () => ({ handler: {} });\n';
    const hx = (expr: string): string => `${mk}const hx = ${expr};\n${use('hx')}`;
    for (const body of [
      // Bases: factory async, IIFE async, Promise.resolve, captura,
      // const de promise, factory sync que devolve promise, uso direto.
      hx('await make().then(b => b.handler)'),
      use('await (async () => ({ handler: {} }))().then(b => b.handler)'),
      use('await Promise.resolve({ handler: {} }).then(b => b.handler)'),
      `const box = { handler: {} };\n${use('await Promise.resolve(box).then(b => b.handler)')}`,
      `${mk}const pr = make();\nconst hx = await pr.then(b => b.handler);\n${use('hx')}`,
      `const pr = (async () => ({ handler: {} }))();\nconst hx = await pr.then(b => b.handler);\n${use('hx')}`,
      `const make = () => Promise.resolve({ handler: {} });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `${mk}${use('await make().then(b => b.handler)')}`,
      // Membro: bracket, aninhado, array, optional, assert.
      hx("await make().then(b => b['handler'])"),
      `const make = async () => ({ a: { handler: {} } });\nconst hx = await make().then(b => b.a.handler);\n${use('hx')}`,
      `const make = async () => [{}];\nconst hx = await make().then(b => b[0]);\n${use('hx')}`,
      `const make = async () => [{ handler: {} }];\nconst hx = await make().then(b => b[0].handler);\n${use('hx')}`,
      hx('await make().then(b => b?.handler)'),
      hx('await make().then(b => b.handler as object)'),
      // Composição sobre o membro: freeze, spread, assign, ternário, lógico.
      hx('await make().then(b => Object.freeze(b.handler))'),
      hx('await make().then(b => ({ ...b.handler }))'),
      hx('await make().then(b => Object.assign({}, b.handler))'),
      hx('await make().then(b => true ? b.handler : {})'),
      hx('await make().then(b => b.handler || fake)'),
      hx('await make().then(b => b.handler && {})'),
      hx('await make().then(b => Promise.resolve(b.handler))'),
      // Statements: local, alias, rest, desestruturação simples/aninhada.
      hx('await make().then(b => { const h = b.handler; return h; })'),
      hx('await make().then(b => { const a = b; return a.handler; })'),
      hx('await make().then(b => { const { ...rest } = b; return rest.handler; })'),
      hx('await make().then(b => { const { handler } = b; return handler; })'),
      `const make = async () => ({ a: { handler: {} } });\nconst hx = await make().then(b => { const { a: { handler } } = b; return handler; });\n${use('hx')}`,
      // Callback nomeado/async; cadeia catch/finally/segundo then/onRejected.
      `${mk}const cb = (b: { handler: object }) => b.handler;\nconst hx = await make().then(cb);\n${use('hx')}`,
      hx('await make().then(async b => b.handler)'),
      hx('await make().catch(() => ({ handler: {} })).then(b => b.handler)'),
      hx('await make().finally(() => {}).then(b => b.handler)'),
      hx('await make().then(b => b.handler).then(h => h)'),
      `const make = async () => ({ a: { handler: {} } });\nconst hx = await make().then(b => b.a).then(a => a.handler);\n${use('hx')}`,
      hx('await make().then(b => b.handler, () => ({}))'),
      hx('await make().then(b => ({ ...b, handler: {} })).then(h => h)'),
      // Membro do resultado aguardado da cadeia/base promise provada.
      `${mk}${use('(await make()).handler')}`,
      use('(await Promise.resolve({ handler: {} })).handler'),
      `const box = { handler: {} };\nconst hx = (await Promise.resolve(box)).handler;\n${use('hx')}`,
      `const pr = (async () => ({ handler: {} }))();\nconst hx = (await pr).handler;\n${use('hx')}`,
      hx('(await make().catch(() => ({ handler: {} }))).handler'),
      hx('(await make().then(b => b)).handler'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Membro fake/ausente, getter/outra propriedade/argumento com efeito.
      `const make = async () => ({ handler: fake });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `const make = async () => ({});\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `const make = async () => ({ get handler() { touch(proxy); return {}; } });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, other: touch(proxy) });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `const make = async (x: object) => ({ handler: {} });\nconst hx = await make(touch(proxy) as unknown as object).then(b => b.handler);\n${use('hx')}`,
      `const make = async () => { touch(proxy); return { handler: {} }; };\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      // Base sync/desconhecida/thenable, sem await, optional, opaco, fake.
      `const make = () => ({ handler: {} });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      hx('await fake.then((b: any) => b.handler)'),
      `const make = async () => ({ handler: {}, then() { touch(proxy); } });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      `const make = async () => ({ handler: { then() { touch(proxy); } } });\nconst hx = await make().then(b => b.handler);\n${use('hx')}`,
      use('await Promise.resolve({ handler: {}, then() { touch(proxy); } }).then(b => b.handler)'),
      `${mk}const hx = make().then(b => b.handler);\n${use('hx')}`,
      hx('await make()?.then(b => b.handler)'),
      hx('await make().then(fake)'),
      hx('await make().then(b => fake)'),
      hx('await make().then(b => b.handler())'),
      // Callback que muta/escapa parâmetro ou membro.
      hx('await make().then(b => { touch(b.handler); return b.handler; })'),
      hx('await make().then(b => { b.handler = fake; return b.handler; })'),
      hx('await make().then(b => { touch(b); return b.handler; })'),
      hx('await make().then(b => { delete b.handler; return b.handler; })'),
      // Membro do valor rejeitado, finally que devolve handler.
      hx('await make().catch(b => b.handler)'),
      hx('await make().then(b => b.handler, b => b.handler)'),
      hx('await make().finally(() => ({})).then(b => b.handler)'),
      // Spread/assign do parâmetro sem entrada que defina a chave.
      hx('await make().then(b => ({ ...b })).then(h => h.handler)'),
      hx('await make().then(b => Object.assign({}, b)).then(h => h.handler)'),
      // Escape/mutação da const base, IIFE sync/argumento com efeito.
      `const pr = (async () => ({ handler: {} }))();\ntouch(pr);\nconst hx = await pr.then(b => b.handler);\n${use('hx')}`,
      `let pr = (async () => ({ handler: {} }))();\npr = fake;\nconst hx = await pr.then(b => b.handler);\n${use('hx')}`,
      use('await (() => ({ handler: {} }))().then(b => b.handler)'),
      use(
        'await (async (x: object) => ({ handler: {} }))(touch(proxy) as unknown as object).then(b => b.handler)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita pattern de parâmetro no callback .then', () => {
    // Pattern de objeto do parâmetro (`({ handler }) => handler`)
    // desestrutura o valor resolvido conferido da base como a
    // desestruturação em statements equivalente: rename, aninhado,
    // rest, irmãos (leitura pura, primitiva, fake ou ausente),
    // default de folha (não avaliado presente; avaliado ausente
    // na matriz própria), quoted,
    // computada literal/const, duplicada, nomeado/async/function,
    // composição sobre a folha e bases factory async/IIFE/
    // `Promise.resolve`/`const` de promise/cadeia anterior provam.
    // Irmão/rest com getter de efeito, folha fake/ausente/thenable,
    // getter da folha, mutação/escape da folha ou do rest, default
    // do grupo/genérico, chave computada
    // desconhecida/com efeito, default avaliado fake/com efeito,
    // pattern em catch/onRejected/finally, base
    // sync/desconhecida, sem await e optional chain não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const mk = 'const make = async () => ({ handler: {} });\n';
    const hx = (expr: string): string => `${mk}const hx = ${expr};\n${use('hx')}`;
    for (const body of [
      // Folha: simples, rename, aninhada, rest, quoted, computada, duplicada.
      hx('await make().then(({ handler }) => handler)'),
      hx('await make().then(({ handler: h }) => h)'),
      `const make = async () => ({ a: { handler: {} } });\nconst hx = await make().then(({ a: { handler } }) => handler);\n${use('hx')}`,
      hx('await make().then(({ ...rest }) => rest.handler)'),
      `const make = async () => ({ handler: {}, other: {} });\nconst hx = await make().then(({ other, ...rest }) => rest.handler);\n${use('hx')}`,
      hx("await make().then(({ 'handler': h }) => h)"),
      hx("await make().then(({ ['handler']: h }) => h)"),
      `const k = 'handler';\n${hx('await make().then(({ [k]: h }) => h)')}`,
      hx('await make().then(({ handler, handler: h }) => h)'),
      // Irmãos de leitura pura e default de folha não avaliado.
      `const make = async () => ({ handler: {}, other: {} });\nconst hx = await make().then(({ handler, other }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, other: 1 });\nconst hx = await make().then(({ handler, other }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, other: fake });\nconst hx = await make().then(({ handler, other }) => handler);\n${use('hx')}`,
      hx('await make().then(({ handler, other }) => handler)'),
      hx('await make().then(({ handler = {} }) => handler)'),
      hx('await make().then(({ handler = touch(proxy) }) => handler)'),
      hx('await make().then(({ handler = copy }) => handler)'),
      `const make = async () => ({ a: { handler: {} } });\nconst hx = await make().then(({ a: { handler } = {} }) => handler);\n${use('hx')}`,
      // Corpo: statements, composição, ternário, await, folha não usada, vazio.
      hx('await make().then(({ handler }) => { return handler; })'),
      hx('await make().then(({ handler }) => { const h = handler; return h; })'),
      hx('await make().then(({ handler }) => Object.freeze(handler))'),
      hx('await make().then(({ handler }) => ({ ...handler }))'),
      hx('await make().then(({ handler }) => true ? handler : {})'),
      hx('await make().then(async ({ handler }) => await Promise.resolve(handler))'),
      hx('await make().then(({ handler }) => ({}))'),
      hx('await make().then(({}) => ({}))'),
      // Callback nomeado/async/function, tipo anotado, parâmetro extra.
      `${mk}const cb = ({ handler }: { handler: object }) => handler;\nconst hx = await make().then(cb);\n${use('hx')}`,
      `${mk}function cb({ handler }: { handler: object }) { return handler; }\nconst hx = await make().then(cb);\n${use('hx')}`,
      hx('await make().then(function ({ handler }) { return handler; })'),
      hx('await make().then(async ({ handler }) => handler)'),
      hx('await make().then(({ handler }: { handler: object }) => handler)'),
      hx('await make().then(({ handler }, x) => handler)'),
      // Bases e cadeia: Promise.resolve, IIFE, const, catch/finally antes,
      // segundo then, onRejected puro, membro do resultado, uso direto.
      use('await Promise.resolve({ handler: {} }).then(({ handler }) => handler)'),
      use('await (async () => ({ handler: {} }))().then(({ handler }) => handler)'),
      `${mk}const pr = make();\nconst hx = await pr.then(({ handler }) => handler);\n${use('hx')}`,
      hx('await make().catch(() => ({ handler: {} })).then(({ handler }) => handler)'),
      hx('await make().finally(() => {}).then(({ handler }) => handler)'),
      hx('await make().then(({ handler }) => handler).then(h => h)'),
      hx('await make().then(({ handler }) => handler, () => ({}))'),
      hx('(await make().then(({ handler }) => ({ handler }))).handler'),
      `${mk}${use('await make().then(({ handler }) => handler)')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      // Folha fake/ausente/thenable, getter da folha/irmão/rest.
      `const make = async () => ({ handler: fake });\nconst hx = await make().then(({ handler }) => handler);\n${use('hx')}`,
      `const make = async () => ({});\nconst hx = await make().then(({ handler }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: { then() { touch(proxy); } } });\nconst hx = await make().then(({ handler }) => handler);\n${use('hx')}`,
      `const make = async () => ({ get handler() { touch(proxy); return {}; } });\nconst hx = await make().then(({ handler }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, get other() { touch(proxy); return {}; } });\nconst hx = await make().then(({ handler, other }) => handler);\n${use('hx')}`,
      `const make = async () => ({ a: { handler: {}, get other() { touch(proxy); return {}; } } });\nconst hx = await make().then(({ a: { handler, other } }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, get other() { touch(proxy); return {}; } });\nconst hx = await make().then(({ ...rest }) => rest.handler);\n${use('hx')}`,
      // Default avaliado fake/com efeito e chave computada sem prova.
      `const make = async () => ({});\nconst hx = await make().then(({ handler = fake }) => handler);\n${use('hx')}`,
      `const make = async () => ({});\nconst hx = await make().then(({ handler = touch(proxy) }) => handler);\n${use('hx')}`,
      `const make = async () => ({ handler: {}, other: undefined });\nconst hx = await make().then(({ handler, other = fake }) => other);\n${use('hx')}`,
      `const k = 'fake';\n${hx('await make().then(({ [k]: h }) => h)')}`,
      `declare const k: string;\n${hx('await make().then(({ [k]: h }) => h)')}`,
      hx('await make().then(({ [touch(proxy) as unknown as string]: h }) => h)'),
      hx('await make().then(({ [Symbol.iterator]: h }) => h)'),
      // Mutação/escape da folha ou do rest, retorno lógico com fake.
      hx('await make().then(({ handler }) => { touch(handler); return handler; })'),
      hx('await make().then(({ handler }) => { touch(handler); return {}; })'),
      hx('await make().then(({ ...rest }) => { touch(rest); return rest.handler; })'),
      hx('await make().then(({ handler }) => handler || fake)'),
      // Default do grupo/genérico.
      hx('await make().then(({ handler } = {}) => handler)'),
      hx('await make().then(<T,>({ handler }: { handler: object }) => handler)'),
      // Valor rejeitado/ausente desestruturado: catch, onRejected, finally.
      hx('await make().catch(({ handler }) => handler)'),
      hx('await make().catch(({}) => ({}))'),
      hx('await make().then(({ handler }) => handler, ({ handler }) => handler)'),
      hx('await make().finally(({ handler }) => handler).then(b => b.handler)'),
      hx('await make().finally(({ handler }) => { return undefined; }).then(b => b.handler)'),
      hx('await make().finally(({}) => undefined).then(b => b.handler)'),
      // Base sync/desconhecida, sem await, optional chain.
      `const make = () => ({ handler: {} });\nconst hx = await make().then(({ handler }) => handler);\n${use('hx')}`,
      hx('await fake.then(({ handler }: any) => handler)'),
      `${mk}const hx = make().then(({ handler }) => handler);\n${use('hx')}`,
      hx('await make()?.then(({ handler }) => handler)'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita pattern de array no callback .then', () => {
    // Pattern de array do parâmetro (`([h]) => h`) desestrutura o
    // valor resolvido conferido da base como a desestruturação em
    // statements equivalente: rest (inclusive deslocado por hole),
    // irmãos, default de folha (não avaliado presente; avaliado
    // ausente na matriz própria), aninhado array/objeto
    // e objeto contendo array, nomeado/async/function, composição,
    // folha não usada/vazio/hole/rest não acessado (forma/iterador
    // pelo índice 0 resolvido), bases factory async/IIFE/
    // `Promise.resolve`/`const` de promise/cadeia anterior e
    // desestruturação em statements do parâmetro/alias/rest provam.
    // Folha fake/ausente/thenable, getter de índice/irmão/rest com
    // efeito, iterador customizado, default avaliado fake/com
    // efeito, mutação/escape, default do grupo/genérico, pattern
    // em catch/onRejected/finally, base sync/desconhecida, sem
    // await e optional chain não provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const mk = 'const make = async () => [{}];\n';
    const hx = (expr: string): string => `${mk}const hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx('await make().then(([h]) => h)'),
      `const make = async () => [{}, {}];\nconst hx = await make().then(([...rest]) => rest[0]);\n${use('hx')}`,
      `const make = async () => [{}, {}];\nconst hx = await make().then(([h, ...rest]) => rest[0]);\n${use('hx')}`,
      `const make = async () => [{}, {}];\nconst hx = await make().then(([, ...rest]) => rest[0]);\n${use('hx')}`,
      `const make = async () => [{}, {}];\nconst hx = await make().then(([h, other]) => h);\n${use('hx')}`,
      `const make = async () => [{}, 1];\nconst hx = await make().then(([h, other]) => h);\n${use('hx')}`,
      `const make = async () => [{}, fake];\nconst hx = await make().then(([h, other]) => h);\n${use('hx')}`,
      hx('await make().then(([h, other]) => h)'),
      hx('await make().then(([h = {}]) => h)'),
      hx('await make().then(([h = touch(proxy)]) => h)'),
      hx('await make().then(([h = copy]) => h)'),
      `const make = async () => [[{}]];\nconst hx = await make().then(([[h] = []]) => h);\n${use('hx')}`,
      `const make = async () => [{ handler: {} }];\nconst hx = await make().then(([{ handler } = {}]) => handler);\n${use('hx')}`,
      `const make = async () => [[{}]];\nconst hx = await make().then(([[h]]) => h);\n${use('hx')}`,
      `const make = async () => [{ handler: {} }];\nconst hx = await make().then(([{ handler }]) => handler);\n${use('hx')}`,
      `const make = async () => ({ a: [{}] });\nconst hx = await make().then(({ a: [h] }) => h);\n${use('hx')}`,
      hx('await make().then(([h]) => { return h; })'),
      hx('await make().then(([h]) => { const x = h; return x; })'),
      hx('await make().then(([h]) => Object.freeze(h))'),
      hx('await make().then(([h]) => ({ ...h }))'),
      hx('await make().then(([h]) => true ? h : {})'),
      hx('await make().then(async ([h]) => await Promise.resolve(h))'),
      hx('await make().then(([h]) => ({}))'),
      hx('await make().then(([]) => ({}))'),
      `const make = async () => [{}, {}];\nconst hx = await make().then(([,]) => ({}));\n${use('hx')}`,
      hx('await make().then(([...rest]) => ({}))'),
      `${mk}const cb = ([h]: object[]) => h;\nconst hx = await make().then(cb);\n${use('hx')}`,
      `${mk}function cb([h]: object[]) { return h; }\nconst hx = await make().then(cb);\n${use('hx')}`,
      hx('await make().then(function ([h]) { return h; })'),
      hx('await make().then(async ([h]) => h)'),
      hx('await make().then(([h]: object[]) => h)'),
      hx('await make().then(([h], x) => h)'),
      use('await Promise.resolve([{}]).then(([h]) => h)'),
      use('await (async () => [{}])().then(([h]) => h)'),
      `${mk}const pr = make();\nconst hx = await pr.then(([h]) => h);\n${use('hx')}`,
      hx('await make().catch(() => [{}]).then(([h]) => h)'),
      hx('await make().finally(() => {}).then(([h]) => h)'),
      hx('await make().then(([h]) => h).then(h => h)'),
      hx('await make().then(([h]) => h, () => ({}))'),
      hx('(await make().then(([h]) => ({ handler: h }))).handler'),
      `${mk}${use('await make().then(([h]) => h)')}`,
      hx('await make().then(b => { const [h] = b; return h; })'),
      hx('await make().then(b => { const x = b; const [h] = x; return h; })'),
      `const make = async () => [{}, {}];\nconst hx = await make().then(b => { const [h, ...rest] = b; return rest[0]; });\n${use('hx')}`,
      `const make = async () => [{}, {}];\nconst hx = await make().then(b => { const [h, ...rest] = b; const [x] = rest; return x; });\n${use('hx')}`,
      `const make = async () => ({ handler: {} });\nconst hx = await make().then(b => { const { ...rest } = b; const { handler } = rest; return handler; });\n${use('hx')}`,
      `const make = async () => [{}, {}];\nconst hx = await make().then(b => { const [h, ...rest] = b; const r = rest; const [x] = r; return x; });\n${use('hx')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      `const make = async () => [fake];\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      `const make = async () => [];\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      hx('await make().then(([h, h2]) => h2)'),
      `const make = async () => [{ then() { touch(proxy); } }];\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      `const make = async () => { const a = [{}]; Object.defineProperty(a, '0', { get() { touch(proxy); return {}; } }); return a; };\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      `const make = async () => { const a = [{}]; Object.defineProperty(a, '1', { get() { touch(proxy); return {}; } }); return a; };\nconst hx = await make().then(([h, other]) => h);\n${use('hx')}`,
      `const make = async () => { const a = [{}]; Object.defineProperty(a, '1', { get() { touch(proxy); return {}; } }); return a; };\nconst hx = await make().then(([...rest]) => rest[0]);\n${use('hx')}`,
      `const make = async () => [];\nconst hx = await make().then(([h = fake]) => h);\n${use('hx')}`,
      `const make = async () => [];\nconst hx = await make().then(([h = touch(proxy)]) => h);\n${use('hx')}`,
      `const make = async () => [{}, undefined];\nconst hx = await make().then(([h, other = fake]) => other);\n${use('hx')}`,
      hx('await make().then(([h]) => { touch(h); return h; })'),
      hx('await make().then(([h]) => { touch(h); return {}; })'),
      hx('await make().then(([...rest]) => { touch(rest); return rest[0]; })'),
      hx('await make().then(([h]) => h || fake)'),
      hx('await make().then(([h] = []) => h)'),
      hx('await make().then(<T,>([h]: object[]) => h)'),
      hx('await make().catch(([h]) => h)'),
      hx('await make().catch(([]) => ({}))'),
      hx('await make().then(([h]) => h, ([h]) => h)'),
      hx('await make().finally(([h]) => h).then(b => b[0])'),
      hx('await make().finally(([]) => undefined).then(b => b[0])'),
      `const make = () => [{}];\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      hx('await fake.then(([h]: any) => h)'),
      `${mk}const hx = make().then(([h]) => h);\n${use('hx')}`,
      hx('await make()?.then(([h]) => h)'),
      `const make = async () => ({ 0: {}, [Symbol.iterator]() { touch(proxy); return [{}][Symbol.iterator](); } });\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      `const make = async () => ({ 0: {}, [Symbol.iterator]() { touch(proxy); return [{}][Symbol.iterator](); } });\nconst hx = await make().then(([]) => ({}));\n${use('hx')}`,
      `const make = async () => fake;\nconst hx = await make().then(([]) => ({}));\n${use('hx')}`,
      `const make = async () => [{}, fake];\nconst hx = await make().then(([h, ...rest]) => rest[0]);\n${use('hx')}`,
      `const make = async () => [{}, fake];\nconst hx = await make().then(([, h]) => h);\n${use('hx')}`,
      `const make = async () => [[fake]];\nconst hx = await make().then(([[h]]) => h);\n${use('hx')}`,
      `const make = async () => [[{}], touch(proxy)];\nconst hx = await make().then(([[h]]) => h);\n${use('hx')}`,
      `const make = async () => [{}, touch(proxy)];\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita default avaliado de folha/grupo no callback .then', () => {
    // Default de folha/grupo de array ou objeto no callback avalia
    // quando a forma resolvida da base prova o nó ausente/undefined/
    // hole: vazio, segunda folha, folha anterior, cadeia de
    // defaults, grupo aninhado, default array/identificador local/
    // freeze, statements, nomeado/async/function, rest
    // deslocado, irmão handler presente, getter puro devolvendo
    // undefined, iterador customizado puro e bases factory async/
    // sync que devolve promise/function/alias/argumento puro/IIFE/
    // `Promise.resolve`/`const` de promise provam. Default fake/
    // com efeito/thenable ou referenciando folha fake/ausente,
    // elemento null/fake, irmão com efeito, raiz undefined/null,
    // grupo intermediário ausente/null/primitivo, getter/iterador
    // com efeito, thenable resolvido, fonte mutada/escapada,
    // argumento com efeito, pattern em catch/onRejected/finally,
    // default do grupo do parâmetro, base sync/desconhecida, sem
    // await e optional chain não provam. Cadeia anterior tem
    // matriz própria; factory em statements, parâmetro pattern
    // da factory, getter via defineProperty e pattern sem folha
    // seguem residuais conservadores nesta frente.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const iter = (elements: string): string =>
      `({ [Symbol.iterator]() { return [${elements}][Symbol.iterator](); } })`;
    for (const body of [
      hx('[]', 'await make().then(([h = {}]) => h)'),
      hx('[undefined]', 'await make().then(([h = {}]) => h)'),
      hx('[,]', 'await make().then(([h = {}]) => h)'),
      hx('[, {}]', 'await make().then(([h = {}, o]) => h)'),
      hx('[{}]', 'await make().then(([h, o = {}]) => o)'),
      hx('[{}, undefined]', 'await make().then(([h, o = {}]) => o)'),
      hx('[{}, undefined]', 'await make().then(([h, o = h]) => o)'),
      hx('[]', 'await make().then(([a = {}, b = a]) => b)'),
      hx('[]', 'await make().then(([[h] = [{}]]) => h)'),
      hx('[undefined]', 'await make().then(([[h] = [{}]]) => h)'),
      hx('[]', 'await make().then(([{ handler } = { handler: {} }]) => handler)'),
      hx('[]', 'await make().then(([h = [{}]]) => h[0])'),
      hx('[[]]', 'await make().then(([[h = {}]]) => h)'),
      hx('({ a: [] })', 'await make().then(({ a: [h = {}] }) => h)'),
      hx('({})', 'await make().then(({ handler = {} }) => handler)'),
      hx('({ handler: undefined })', 'await make().then(({ handler = {} }) => handler)'),
      hx(
        '({ handler: {}, other: undefined })',
        'await make().then(({ handler, other = handler }) => other)',
      ),
      hx('({})', 'await make().then(({ a: { handler } = { handler: {} } }) => handler)'),
      hx(
        '({ a: undefined })',
        'await make().then(({ a: { handler } = { handler: {} } }) => handler)',
      ),
      hx(
        '({ get handler() { return undefined; } })',
        'await make().then(({ handler = {} }) => handler)',
      ),
      hx(iter(''), 'await make().then(([h = {}]) => h)'),
      hx(iter('undefined'), 'await make().then(([h = {}]) => h)'),
      `const d = {};\n${hx('[]', 'await make().then(([h = d]) => h)')}`,
      hx('[]', 'await make().then(([h = Object.freeze({})]) => h)'),
      hx('[]', 'await make().then((b) => { const [h = {}] = b; return h; })'),
      hx(
        '[{}]',
        'await make().then((b) => { const [x, ...rest] = b; const [h = {}] = rest; return h; })',
      ),
      hx('[proxy, undefined]', 'await make().then(([h, o = {}]) => o)'),
      `const make = async () => [];\nconst cb = ([h = {}]: object[]) => h;\nconst hx = await make().then(cb);\n${use('hx')}`,
      hx('[]', 'await make().then(async ([h = {}]) => h)'),
      hx('[]', 'await make().then(function ([h = {}]) { return h; })'),
      use('await Promise.resolve([]).then(([h = {}]) => h)'),
      use('await Promise.resolve([undefined]).then(([h = {}]) => h)'),
      use('await (async () => [])().then(([h = {}]) => h)'),
      `const make = async () => [];\nconst pr = make();\nconst hx = await pr.then(([h = {}]) => h);\n${use('hx')}`,
      `const pr = Promise.resolve([]);\nconst hx = await pr.then(([h = {}]) => h);\n${use('hx')}`,
      `const make = () => Promise.resolve([]);\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      `async function make() { return []; }\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async (x: object) => [];\nconst hx = await make({}).then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async (x: object) => [undefined, x];\nconst hx = await make({}).then(([h = {}, o]) => h);\n${use('hx')}`,
      `const make = async (x: object[]) => x;\nconst hx = await make([]).then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async () => [];\nconst make2 = make;\nconst hx = await make2().then(([h = {}]) => h);\n${use('hx')}`,
      hx('[]', '(await make().then(([h = {}]) => ({ handler: h }))).handler'),
      `const a = [undefined];\nconst b = a;\nconst hx = await Promise.resolve(b).then(([h = {}]) => h);\n${use('hx')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx('[]', 'await make().then(([h = fake]) => h)'),
      hx('[]', 'await make().then(([h = touch(proxy)]) => h)'),
      hx('[]', 'await make().then(([h = { then() { touch(proxy); } }]) => h)'),
      hx('[]', 'await make().then(([h, o = h]) => o)'),
      hx('[fake, undefined]', 'await make().then(([h, o = h]) => o)'),
      hx('[null]', 'await make().then(([h = {}]) => h)'),
      hx('[fake]', 'await make().then(([h = {}]) => h)'),
      hx('[undefined, touch(proxy)]', 'await make().then(([h = {}, o]) => h)'),
      hx('undefined', 'await make().then(([h = {}]) => h)'),
      hx('null', 'await make().then(([h = {}]) => h)'),
      hx('[]', 'await make().then(([[h = {}]]) => h)'),
      hx('({})', 'await make().then(({ a: [h = {}] }) => h)'),
      hx('[null]', 'await make().then(([[h] = [{}]]) => h)'),
      hx('[0]', 'await make().then(([[h] = [{}]]) => h)'),
      hx('({})', 'await make().then(({ handler = touch(proxy) }) => handler)'),
      hx('({ handler: null })', 'await make().then(({ handler = {} }) => handler)'),
      hx(
        '({ get handler() { touch(proxy); return undefined; } })',
        'await make().then(({ handler = {} }) => handler)',
      ),
      hx(
        '({ other: touch(proxy), [Symbol.iterator]() { return [undefined][Symbol.iterator](); } })',
        'await make().then(([h = {}]) => h)',
      ),
      hx(
        '({ handler: undefined, then() { touch(proxy); } })',
        'await make().then(({ handler = {} }) => handler)',
      ),
      `const a = [undefined];\na[0] = fake;\nconst hx = await Promise.resolve(a).then(([h = {}]) => h);\n${use('hx')}`,
      `const a = [];\ntouch(a);\nconst hx = await Promise.resolve(a).then(([h = {}]) => h);\n${use('hx')}`,
      `const a = [undefined];\nconst b = a;\na[0] = fake;\nconst hx = await Promise.resolve(b).then(([h = {}]) => h);\n${use('hx')}`,
      `const a = [undefined];\nconst make = async () => a;\na[0] = fake;\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async (x: object) => [];\nconst hx = await make(touch(proxy) as unknown as object).then(([h = {}]) => h);\n${use('hx')}`,
      hx('[]', 'await make().catch(([h = {}]) => h)'),
      hx('[]', 'await make().then(([h = {}]) => h, ([h = {}]) => h)'),
      hx('[]', 'await make().finally(([h = {}]) => h).then((b) => b[0])'),
      hx('[{}]', 'await make().then(([h] = []) => h)'),
      `const make = () => [];\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      hx('[]', 'await fake.then(([h = {}]: any) => h)'),
      `const make = async () => [];\nconst hx = make().then(([h = {}]) => h);\n${use('hx')}`,
      hx('[]', 'await make()?.then(([h = {}]) => h)'),
      // Residuais conservadores desta frente.
      `const make = async () => { const a = []; return a; };\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async () => { touch(proxy); return []; };\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async ([x]: object[]) => [];\nconst hx = await make([{}]).then(([h = {}]) => h);\n${use('hx')}`,
      `const make = async () => { const a = []; Object.defineProperty(a, '0', { get() { return undefined; } }); return a; };\nconst hx = await make().then(([h = {}]) => h);\n${use('hx')}`,
      hx('[]', 'await make().then(([]) => ({}))'),
      hx('[]', 'await make().then(([...rest]) => rest[0])'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita default avaliado após cadeia anterior .then/.catch/.finally', () => {
    // A forma resolvida atravessa a cadeia anterior: retorno único
    // puro do `.then` (literal, parâmetro/membro, async,
    // `Promise.resolve`, nomeado, factory, cadeia dupla, `const`
    // da cadeia), `.finally` inofensivo passa a forma da base e
    // `.catch`/`onRejected` unem os caminhos — default só avalia
    // quando todo caminho prova o nó ausente. Callback com
    // efeito/statements, irmão com efeito na base, caminho
    // divergente fake/presente, finally com efeito/pattern,
    // callback desconhecido, base desconhecida/optional e
    // retorno thenable não provam. Pattern e statements com
    // local no callback anterior têm matriz própria.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx('[{}]', 'await make().then(() => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => [undefined]).then(([h = {}]) => h)'),
      hx('[]', 'await make().then((b) => b).then(([h = {}]) => h)'),
      hx('[[]]', 'await make().then((b) => b[0]).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(async () => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => Promise.resolve([])).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { return []; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => []).then((b) => b).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => ({})).then(({ handler = {} }) => handler)'),
      hx(
        '[{}]',
        'await make().then(() => ({ handler: undefined })).then(({ handler = {} }) => handler)',
      ),
      `const cb = () => [];\n${hx('[{}]', 'await make().then(cb).then(([h = {}]) => h)')}`,
      `const make2 = async () => [];\n${hx('[{}]', 'await make().then(() => make2()).then(([h = {}]) => h)')}`,
      `const make = async () => [{}];\nconst pr = make().then(() => []);\nconst hx = await pr.then(([h = {}]) => h);\n${use('hx')}`,
      use('await Promise.resolve([{}]).then(() => []).then(([h = {}]) => h)'),
      hx('[]', 'await make().finally(() => undefined).then(([h = {}]) => h)'),
      hx('[]', 'await make().finally(() => {}).then(([h = {}]) => h)'),
      hx('[]', 'await make().catch(() => []).then(([h = {}]) => h)'),
      hx('[]', 'await make().catch(() => [undefined]).then(([h = {}]) => h)'),
      hx('[]', 'await make().then(undefined, () => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => []).catch(() => []).then(([h = {}]) => h)'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx('[{}]', 'await make().then(() => [fake]).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { touch(proxy); return []; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => touch(proxy)).then(([h = {}]) => h)'),
      hx('[touch(proxy)]', 'await make().then(() => []).then(([h = {}]) => h)'),
      hx('[]', 'await make().catch(() => [fake]).then(([h = {}]) => h)'),
      hx('[]', 'await make().catch(() => [{}]).then(([h = {}]) => h)'),
      hx('[]', 'await make().then(undefined, () => [fake]).then(([h = {}]) => h)'),
      hx('[]', 'await make().finally(() => touch(proxy)).then(([h = {}]) => h)'),
      hx('[]', 'await make().finally(([h]) => h).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(fake).then(([h = {}]) => h)'),
      hx('[{}]', 'await fake.then(() => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make()?.then(() => []).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => ({ then() { touch(proxy); } })).then(({ handler = {} }) => handler)',
      ),
      hx('[fake]', 'await make().then((b) => b).then(([h = {}]) => h)'),
      hx('[[fake]]', 'await make().then((b) => b[0]).then(([h = {}]) => h)'),
      hx(
        '({ get a() { touch(proxy); return []; } })',
        'await make().then((b) => b.a).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => []).then(([h = fake]) => h)'),
      hx(
        '({ handler: undefined, then() { touch(proxy); } })',
        'await make().then((b) => b).then(({ handler = {} }) => handler)',
      ),
      hx('[]', 'await make().catch(() => { touch(proxy); return []; }).then(([h = {}]) => h)'),
      hx('[]', 'await make().then(undefined, () => touch(proxy)).then(([h = {}]) => h)'),
      `const Promise = fake;\nconst hx = await Promise.resolve([{}]).then(() => []).then(([h = {}]) => h);\n${use('hx')}`,
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita pattern/statements com local no callback anterior da cadeia', () => {
    // Pattern do parâmetro e corpo em statements com local no
    // callback anterior provam a forma resolvida: pattern ligado
    // contra a forma literal da base (default só avalia se o nó
    // está ausente/`undefined`, irmão getter puro não contamina,
    // rest/nested idem), statements sequenciais puros com
    // const/let sem reatribuição, declaradores múltiplos, pattern
    // local, if/else como união de caminhos, async, catch/
    // onRejected sem referência ao parâmetro e callback nomeado.
    // Getter/default com efeito avaliado, pattern sobre fonte
    // desconhecida/null/grupo ausente, folha fake, local com
    // efeito/fake/mutado/reatribuído/escape, TDZ, ramo divergente,
    // condição com efeito, throw/class local, pattern no
    // catch (rejeição desconhecida), finally com efeito e
    // referência a extra/`this` seguem sem prova. Loop puro tem
    // matriz própria.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx('[{}]', 'await make().then(([h]) => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { const a = []; return a; }).then(([h = {}]) => h)'),
      hx(
        '({ handler: {} })',
        'await make().then(({ handler }) => ({})).then(({ handler = {} }) => handler)',
      ),
      hx('[]', 'await make().then(([h]) => [h]).then(([h = {}]) => h)'),
      hx('[]', 'await make().then(([h = {}]) => []).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(([h = touch(proxy)]) => []).then(([h = {}]) => h)'),
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then(({ handler, other }) => ({})).then(({ handler = {} }) => handler)',
      ),
      hx('[]', 'await make().then((b) => { const a = b; return a; }).then(([h = {}]) => h)'),
      hx('[[]]', 'await make().then((b) => { const a = b[0]; return a; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then((b) => { const [h] = b; return []; }).then(([h = {}]) => h)'),
      hx('[]', 'await make().then((b) => { const [h] = b; return [h]; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a = [], c = a; return c; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { let a = []; return a; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { if (true) { const a = []; return a; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { const a = []; return a; }).then(([h = {}]) => h)',
      ),
      hx('[]', 'await make().catch(() => { const a = []; return a; }).then(([h = {}]) => h)'),
      hx(
        '[]',
        'await make().then(undefined, () => { const a = []; return a; }).then(([h = {}]) => h)',
      ),
      `const cb = () => { const a = []; return a; };\n${hx('[{}]', 'await make().then(cb).then(([h = {}]) => h)')}`,
      hx('[{}]', 'await make().then(([h]) => { const a = []; return a; }).then(([h = {}]) => h)'),
      hx('[]', 'await make().then(([...rest]) => rest).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { []; const a = []; return a; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const [h] = [undefined]; return [h]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const [[h]] = [[]]; return [h]; }).then(([h = {}]) => h)',
      ),
      `const a = [fake];\n${hx('[{}]', 'await make().then(() => { const a = []; return a; }).then(([h = {}]) => h)')}`,
      hx(
        '[{}]',
        'await make().then(async () => { const a = []; return await a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) return []; else if (true) return []; else return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; { const a = [fake]; } return a; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { var a = []; return a; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a: object[] = []; return a; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then(({ handler, other }) => ({})).then(({ handler = {} }) => handler)',
      ),
      hx('[]', 'await make().then(([h = touch(proxy)]) => []).then(([h = {}]) => h)'),
      hx('fake', 'await make().then(([h]) => []).then(([h = {}]) => h)'),
      hx('[fake]', 'await make().then(([h]) => [h]).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a = touch(proxy); return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { const a = [fake]; return a; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { touch(proxy); return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; a[0] = fake; return a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { let a = []; a = [fake]; return a; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { return a; const a = []; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { const a = a; return []; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { const a = fake; return a; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) return [{}]; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { if (touch(proxy)) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { const a = []; throw fake; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then(() => { while (true) {} return []; }).then(([h = {}]) => h)'),
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then((b) => { const { handler, other } = b; return {}; }).then(({ handler = {} }) => handler)',
      ),
      hx(
        '[]',
        'await make().then((b) => { const [h = touch(proxy)] = b; return []; }).then(([h = {}]) => h)',
      ),
      hx('[]', 'await make().catch(([h]) => []).then(([h = {}]) => h)'),
      hx('[]', 'await make().catch((e) => { const a = e; return []; }).then(([h = {}]) => h)'),
      hx('[]', 'await make().finally(() => { touch(proxy); }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; touch(a); return a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return [fake]; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = [touch(proxy)]; return []; }).then(([h = {}]) => h)',
      ),
      hx('[]', 'await make().then(([[h]]) => []).then(([h = {}]) => h)'),
      hx('null', 'await make().then(({ handler }) => ({})).then(({ handler = {} }) => handler)'),
      hx('[{}]', 'await make().then((b, c) => { const a = c; return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(function () { const a = this; return []; }).then(([h = {}]) => h)',
      ),
      `const src = [{}];\nObject.defineProperty(src, '0', { get() { touch(proxy); return {}; } });\n${hx('[{}]', 'await make().then(() => { const [h] = src; return []; }).then(([h = {}]) => h)')}`,
      `const src = { handler: {} };\nObject.defineProperty(src, 'handler', { get() { touch(proxy); return {}; } });\n${hx('[{}]', 'await make().then(() => { const [h = src.handler] = []; return []; }).then(([h = {}]) => h)')}`,
      `const src = [[]];\nsrc[0] = [fake];\n${hx('[{}]', 'await make().then(() => { const [a] = src; return a; }).then(([h = {}]) => h)')}`,
      hx(
        '[{}]',
        'await make().then(() => { const a = []; { return a; const a = [fake]; } }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita loop puro no callback anterior da cadeia', () => {
    // Loop no callback anterior prova a forma resolvida quando o
    // desenrolamento é finito e puro: for-of/for-in sobre literal
    // (pattern, break/continue/return, aninhado, string), for
    // clássico com contador numérico limitado, while/do-while/for
    // genérico só com caminhos return/break (condição constante
    // falsa pula o corpo, desconhecida inclui zero iterações) e
    // escopo da variável do loop restaurado ao sair. Efeito no
    // iterável/corpo/condição/default avaliado, fonte desconhecida,
    // folha fake retornada, fallthrough/continue sob condição
    // desconhecida ou verdadeira, label, TDZ, variável do loop
    // após o loop, reatribuição do contador, var e desenrolamento
    // acima do teto seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { for (const x of []) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [undefined]) return [x]; return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[[]]',
        'await make().then((b) => { for (const [h] of b) return [h]; return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [fake]) { break; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1, 2]) { continue; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { for (const x of [1]) { if (b) break; return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { for (const y of [2]) { break; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const k in {}) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const k in { a: 1 }) { break; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; i < 3; i++) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; i < 1; i++) return [undefined]; return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 3; i > 0; i--) { continue; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { while (false) { touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { while (b) { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { while (true) { break; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { while (true) { if (b) break; return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { do {} while (false); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { do { break; } while (true); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (;;) { break; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { for (let i = 0; b; i++) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = [fake]; for (const a of []) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [[]]) { const [h] = x; return [h]; } return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { for (const x of [1]) { await []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().catch(() => { for (const x of []) {} return []; }).then(([h = {}]) => h)',
      ),
      `const cb = () => { for (const x of []) {} return []; };\n${hx('[{}]', 'await make().then(cb).then(([h = {}]) => h)')}`,
      hx(
        '[{}]',
        'await make().then(([h]) => { for (const x of []) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        "await make().then(() => { for (const x of 'ab') { break; } return []; }).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const [...rest] of [[undefined]]) return rest; return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { for (const [b] of [[]]) return [b]; return [fake]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { for (const x of [1, 2]) { if (b) { break; } continue; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { while (b) { if (b) break; return []; } return []; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx('[{}]', 'await make().then(() => { while (true) {} return []; }).then(([h = {}]) => h)'),
      hx('[{}]', 'await make().then((b) => { while (b) {} return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of fake) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [fake]) return [x]; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [touch(proxy)]) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) return [fake]; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { outer: for (const x of [1]) { break outer; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [undefined]) {} return [x]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const x = [[]]; for (const x of x) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; i < 3; i++) { i = 9; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; touch(proxy); i++) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { while (touch(proxy)) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { do { touch(proxy); } while (false); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const k in fake) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const k in { a: 1 }) return [k]; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { for (const y of [2]) { break; } return [fake]; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { while (b) { continue; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const [h = touch(proxy)] of [[]]) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const [h] of [null]) return []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { return a; const a = []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (var x of []) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { for (const x of [1]) { await touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17]) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; i < 100; i++) {} return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { break; return []; }).then(([h = {}]) => h)'),
      `const src = [[]];\nObject.defineProperty(src, '0', { get() { touch(proxy); return []; } });\n${hx('[{}]', 'await make().then(() => { for (const [h] of src) return [h]; return []; }).then(([h = {}]) => h)')}`,
      hx('[{}]', 'await make().then((b) => { do {} while (b); return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { for (let i = 0; i !== 3; i += 2) {} return []; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita try/catch/finally puro no callback anterior da cadeia', () => {
    // Try/catch/finally no callback anterior prova a forma
    // resolvida como união de caminhos: retorno/fallthrough/
    // break/continue do try e do catch (o catch pode rodar mesmo
    // sem throw explícito), throw puro capturado, catch sem
    // binding ou com binding ignorado/sombreando local, finally
    // só com fallthrough puro, aninhado, em if/loop, async,
    // catch/onRejected e callback nomeado. Efeito/fake em
    // qualquer caminho, referência ao binding do catch, pattern
    // no catch, local de bloco fora do bloco, TDZ, throw sem
    // captura ou com efeito/fake, finally com retorno/throw/
    // efeito, class/switch/label no try e sintaxe
    // inválida seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = []; return a; } catch (e) { return []; } }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { try {} catch {} return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally {} }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try {} finally { const a = []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        "await make().then(() => { try { throw 'x'; } catch (e) { return []; } }).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw null; } catch { return []; } finally { []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { try { return []; } catch { return []; } } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) { try { return []; } catch { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) try { return []; } catch { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { try { break; } catch { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1, 2]) { try { continue; } catch { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { for (const x of []) {} return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(([h]) => { try { return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; try { throw undefined; } catch (a) { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally { if (true) { const a = []; } } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { try { return await []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().catch(() => { try { return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      `const cb = () => { try { return []; } catch { return []; } };\n${hx('[{}]', 'await make().then(cb).then(([h = {}]) => h)')}`,
      hx(
        '[{}]',
        'await make().then(() => { try { const [h] = [undefined]; return [h]; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { try { return b; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = []; } catch { const c = []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } catch (e: unknown) { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; try { throw a; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch { try { return []; } catch { return []; } } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { while (true) { try { break; } catch { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; try { return a; } finally { a; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { try { if (b) return []; return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch { return []; } finally {} }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw fake; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { for (const x of [1]) { throw undefined; } return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { try { throw undefined; } catch { break; } } return []; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx('[{}]', 'await make().then(() => { throw undefined; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { try { return [fake]; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } catch { return [fake]; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { touch(proxy); return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } catch { touch(proxy); return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally { touch(proxy); } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return [fake]; } finally { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch (e) { return e; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch (e) { const a = e; return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch ([h]) { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = [fake]; return a; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return a; const a = []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try {} catch { const a = []; } return a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = []; } catch {} return a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try {} finally { const a = []; } return a; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw touch(proxy); } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw fake.x; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { function f() { return [fake]; } return f(); } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { class C { static x = touch(proxy); } return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { switch (1) { default: return []; } } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { outer: try { break outer; } catch {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { break; } catch {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { continue; } catch {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { try {} catch return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { try {} finally {} catch { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try {} catch {} catch {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { while (true) {} } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b, c) => { try { const a = c; return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(function () { try { const a = this; return []; } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally { throw undefined; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch { throw undefined; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = []; return a; } finally { a; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { const a = []; throw undefined; } catch { return a; } }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita function local no callback anterior da cadeia', () => {
    // Function declaration local no callback anterior prova a
    // forma resolvida: criação não avalia corpo nem default,
    // chamada pura inline (argumento/default/pattern, captura de
    // local/parâmetro, async adotado, aninhada, em if/loop/try,
    // duplicada vencida pela última, sombreando parâmetro) e
    // referência descartada. Chamada com efeito/fake/
    // this/arguments/recursão, default com efeito avaliado,
    // generator chamado, reatribuição/escape da função, class
    // local, referência antes da declaração ou fora do bloco,
    // duplicidade com const e sintaxe inválida seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(x = touch(proxy)) { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } f; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(a) { return a; } return f([]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(a = []) { return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f([a]) { return a; } return f([[]]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; function f() { return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { function f() { return b; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { async function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function* f() { yield fake; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { function g() { return []; } return g(); } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) { function f() { return []; } return f(); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { function f() { return []; } return f(); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { function f() { return []; } return f(); } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return [fake]; } function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((f) => { function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(): unknown[] { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(a: unknown[]) { return a; } return f([]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { const a = []; return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { if (true) return []; return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { function f() {} return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; function f() { return a; } const b = f(); return b; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(...a) { return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return [f][0](); }).then(([h = {}]) => h)',
      ),
      `const cb = () => { function f() { return []; } return f(); };\n${hx('[{}]', 'await make().then(cb).then(([h = {}]) => h)')}`,
      hx(
        '[]',
        'await make().catch(() => { function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } const g = f; return g(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return f.call(null); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { try { return []; } catch { return []; } } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = [fake]; function f(a) { return a; } return f([]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { async function f() { return await []; } return await f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally { function f() { touch(proxy); } } }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { function f() { return [fake]; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { touch(proxy); return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(x = touch(proxy)) { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return f(); } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function* f() { yield []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } f = () => [fake]; return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } touch(f); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return f(); function f() { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) { function f() { return []; } } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const f = []; function f() { return []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } const f = []; return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(function () { function f() { return this; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return arguments; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(a) { return a; } return f(fake); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return f(touch(proxy)); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { const a = []; a.push(fake); return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function () { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f( { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) function f() { return []; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return new f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { async function f() { return [fake]; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { throw undefined; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = [fake]; function f() { return a; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return g(); } function g() { return [fake]; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } f.get = () => fake; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return [fake]; } return [f()]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b, c) => { function f() { return c; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } const g = f; g = () => [fake]; return g(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { yield []; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; function f() { return a; const a = [fake]; } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return g(); } function g() { return f(); } return f(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { function f(x) { if (x) return []; return [{}]; } return f(b); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f(a) { return a; } return f(...[[]]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f<T>(a: T) { return a; } return f([]); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { throw undefined; } catch (e) { function e() { return []; } return e(); } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } Object.assign(f, { get: () => fake }); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { function g() { return []; } return g; } return f()(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return []; } return [f]; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita class local no callback anterior da cadeia', () => {
    // Class declaration local no callback anterior prova a forma
    // resolvida: definição avalia heritage, chave computada e
    // static (campo/bloco), mas não constructor/campo de
    // instância/método; instância pura inline (campo, constructor
    // com parâmetro/default/this sequencial, getter, método
    // async adotado, privado via this, captura de local/parâmetro,
    // alias, class expression em const, extends local/null com
    // super, static método/campo/getter, em if/loop/try/finally,
    // sombreando parâmetro, tipos/abstract/overload/accessor) e
    // referência descartada. Static/heritage/chave com efeito,
    // decorator, chamada sem new, efeito/fake avaliado,
    // reatribuição/escape, duplicidade, referência antes da
    // declaração ou fora do bloco, super inválido, recursão e
    // sintaxe inválida seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx('[{}]', 'await make().then(() => { class C {} return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() { touch(proxy); } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { touch(proxy); return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { class C {} C; return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x; } return [new C().x]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(a) {} make() { return []; } } return new C([]).make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(a = []) { this.x = a; } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = [fake]; constructor() { this.x = []; } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { return []; } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static make() { return []; } } return C.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = []; } return C.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static { const a = []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends null {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return []; } } class C extends B {} return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { x = []; } class C extends B {} return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { constructor(a) { this.x = a; } } class C extends B { constructor() { super([]); } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return []; } } class C extends B { make() { return super.make(); } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(async () => { class C { async make() { return []; } } return await new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { *gen() { yield fake; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; make() { return this.#x; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; class C { x = a; } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { class C { make() { return b; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } const D = C; return new D().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const C = class { make() { return []; } }; return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        "await make().then(() => { class C { ['make']() { return []; } } return new C().make(); }).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) { class C { make() { return []; } } return new C().make(); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { for (const x of [1]) { class C { make() { return []; } } return new C().make(); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { class C { make() { return []; } } return new C().make(); } catch { return []; } }).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((C) => { class C { make() { return []; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x: unknown[] = []; make(): unknown[] { return this.x; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(private readonly x: unknown[] = []) {} } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } return Reflect.construct(C, []).make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() { return []; } } return new C(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a = []) { return a; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return [fake]; } make() { return []; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static get x() { return []; } } return C.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { abstract class C { abstract make(): unknown[]; } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { accessor x = []; } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(): unknown[]; make() { return []; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends (class { make() { return []; } }) {} return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { other() { return []; } make() { return this.other(); } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; y = this.x; } return new C().y; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { try { return []; } finally { class C { make() { touch(proxy); } } } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } const c = new C(); return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } const { x } = new C(); return x; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static { touch(proxy); } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { [touch(proxy)]() { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { [fake]() { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends fake {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends touch(proxy) {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends [] {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends (() => {}) {} return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { @fake class C {} return []; }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return [fake]; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { touch(proxy); return []; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() { touch(proxy); } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = touch(proxy); } new C(); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(a = touch(proxy)) {} } new C(); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { return fake; } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static make() { return fake; } } return C.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = fake; } return C.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C {} C = fake; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C {} touch(C); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C {} class C {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const C = []; class C {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C {} const C = []; return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return new C().make(); class C { make() { return []; } } }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) { class C { make() { return []; } } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() {} constructor() {} } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; #x = []; } return []; }).then(([h = {}]) => h)',
      ),
      hx('[{}]', 'await make().then(() => { class C {} return C(); }).then(([h = {}]) => h)'),
      hx(
        '[{}]',
        'await make().then(() => { class C { *gen() { yield []; } } return new C().gen(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { async make() { return []; } } return [new C().make()]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return super.make(); } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B {} class C extends B { constructor() { this.x = []; } } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends null {} return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return this.make(); } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C extends C {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const C = class Inner {}; return Inner; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { abstract class C { abstract make(): unknown[]; } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } const c = new C(); touch(c); return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } const c = new C(); c.x = [fake]; return c.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { private x = []; } return new C().x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return arguments; } } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make( { return []; } } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then((b) => { if (b) class C {} return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static #x = touch(proxy); } return []; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { set x(v) { touch(proxy); } } const c = new C(); c.x = []; return []; }).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita método extraído/ligado atravessando callback da cadeia', () => {
    // Método extraído atravessa a fronteira como valor ligado ao
    // receiver/capturas provados: plain sem this, captura de
    // local/parâmetro, bind (instância/static/preset/rebind,
    // receiver objeto/instância nova, privado via this, heritage,
    // super, outro método/getter via this, async adotado/await),
    // call/apply/Reflect.apply com receiver no callback seguinte,
    // campo arrow (this léxico, privado, captura), function
    // ligada/chamada com receiver, em array/objeto com pattern e
    // statements/alias no seguinte. Extraído sem bind usando
    // this/super/privado NÃO prova (this é undefined na chamada
    // solta), nem fake/efeito avaliado, receiver/preset/argumento
    // fake ou desconhecido, brand privado em objeto, generator
    // chamado, escape/reatribuição/mutação, spread e método
    // `then` devolvido (adoção chamaria fora da prova).
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a = []) { return a; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; class C { make() { return a; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { class C { make() { return b; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = []; static make() { return this.x; } } return C.make.bind(C); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } const c = new C(); return c.make.bind(c, []); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a, b) { return a; } } const c = new C(); return c.make.bind(c, []).bind(null, []); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return c.make.bind(c).call({ x: fake }); }).then((m) => m).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => m.bind({ x: [] })()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => m.call({ x: [] })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make(a) { return a; } } return new C().make; }).then((m) => m.apply({ x: [] }, [[]])).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => Reflect.apply(m, { x: [] }, [])).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); const m = c.make; return m.call(c); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make = () => this.x; } return new C().make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make = () => this.x; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { class C { make = () => b; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; make = () => this.#x; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; #make() { return this.#x; } extract() { return this.#make.bind(this); } } return new C().extract(); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { x = []; make() { return this.x; } } class C extends B {} const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return []; } } class C extends B { make() { return super.make(); } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { other() { return []; } make() { return this.other(); } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { return []; } make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; async make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; async make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then(async (m) => await m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return [c.make.bind(c)]; }).then(([m]) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return { m: c.make.bind(c) }; }).then(({ m }) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => { const g = m; return g(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return this.x; } return f.bind({ x: [] }); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return this.x; } return f; }).then((m) => m.call({ x: [] })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(a) { this.x = a; } make() { return this.x; } } const c = new C([]); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        "await make().then(() => { class C { x = []; ['make']() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make(a = this.x) { return a; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(...a) { return a; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const C = class { x = []; make() { return this.x; } }; const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = []; static make() { return this.x; } } return C.make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; make() { return this.#x; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return []; } } class C extends B { make() { return super.make(); } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { other() { return []; } make() { return this.other(); } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = fake; make() { return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { touch(proxy); return []; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => m.bind({ x: fake })()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C().make; }).then((m) => m.call({ x: fake })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } const c = new C(); return c.make.bind(fake); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } const c = new C(); return c.make.bind(c, fake); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = fake; class C { make() { return a; } } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { async make() { return fake; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { *make() { yield []; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } const c = new C(); return c.make.bind(c); }).then((m) => { touch(m); return m(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } const c = new C(); return c.make.bind(c); }).then((m) => { m = () => fake; return m(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; #make() { return this.#x; } extract() { return this.#make.bind({}); } } return new C().extract(); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; make() { return this.#x; } } return new C().make; }).then((m) => m.call({})).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = fake; make = () => this.x; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make = () => { touch(proxy); return []; }; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { x = fake; make() { return this.x; } } class C extends B {} const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return fake; } } class C extends B { make() { return super.make(); } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const c = fake; return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } const c = new C(); return c.make.bind(c, ...[[]]); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } const c = new C(); return c.make.bind(c); }).then((m) => m(...[[]])).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { then() { return []; } } return new C().then; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { then() { return []; } } const c = new C(); return c.then.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { this.x = [fake]; return this.x; } } const c = new C(); return c.make.bind(c); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } const c = new C(); const m = c.make.bind(c); touch(c); return m; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make = (a = touch(proxy)) => []; } return new C().make; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { function f() { return this.x; } return f.bind({ x: fake }); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } const c = new C(); return c.make.bind(c); }).then((m) => m(fake)).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita instância atravessando callback da cadeia', () => {
    // Instância local devolvida atravessa a fronteira como valor
    // com classe/campos/capturas provados: método/campo/getter/
    // privado/heritage/super/outro método no callback seguinte,
    // captura de local (inclusive declarado após a instanciação)
    // e de parâmetro vencendo homônimo do seguinte, async
    // adotado/await, campo arrow, em array/objeto com pattern,
    // alias/passagem por outro then, destructure de método
    // plain/campo/arrow/rest/default, bind/call/bracket/chave
    // computada/optional, instância aninhada/devolvida por
    // método (this/nova) e argumento de function local.
    // Instância thenable devolvida (método/campo/getter `then`)
    // NÃO prova: a adoção chamaria fora da prova — mas `then`
    // dentro de array não é adotado. Fake/efeito avaliado,
    // escape/reatribuição/mutação/delete/spread (método não
    // copia), extraído solto com this, método desconhecido,
    // generator chamado, setter atribuído, irmão com efeito,
    // argumento/preset/receiver fake e default fake seguem
    // sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C(); }).then((c) => c.x).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { return []; } } return new C(); }).then((c) => c.x).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { #x = []; make() { return this.#x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; class C { make() { return a; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { class C { make() { return b; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return a; } } const c = new C(); const a = []; return c; }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; class C { make() { return a; } } return new C(); }).then((c) => { const a = fake; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(a) { this.x = a; } make() { return this.x; } } return new C([]); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { x = []; make() { return this.x; } } class C extends B {} return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return []; } } class C extends B { make() { return super.make(); } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { other() { return []; } make() { return this.other(); } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { return []; } make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; async make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; async make() { return this.x; } } return new C(); }).then(async (c) => await c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make = () => this.x; } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return [new C()]; }).then(([c]) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return { c: new C() }; }).then(({ c }) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { const d = c; return d.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { build() { return []; } } return new C(); }).then(({ build }) => build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C(); }).then(({ x }) => x).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; build = () => this.x; } return new C(); }).then(({ build }) => build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c.make.bind(c)()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { const m = c.make; return m.call(c); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        "await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c['make']()).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        "await make().then(() => { class C { x = []; build() { return this.x; } } return new C(); }).then((c) => { const k = 'build'; return c[k](); }).then(([h = {}]) => h)",
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c?.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class D { make() { return []; } } class C { inner = new D(); } return new C(); }).then((c) => c.inner.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; self() { return this; } make() { return this.x; } } return new C().self(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; build() { return new C(); } make() { return this.x; } } return new C().build(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { function use(p) { return p.make(); } return use(c); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C(); }).then(({ ...rest }) => rest.x).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C(); }).then(({ y = [] }) => y).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor(private readonly x: unknown[] = []) {} make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const C = class { x = []; make() { return this.x; } }; return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return Reflect.construct(C, []); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class D { make() { return []; } } class C { get inner() { return new D(); } } return new C(); }).then((c) => c.inner.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return [new C()]; }).then((arr) => { const [c] = arr; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } then() { return []; } } return [new C()]; }).then(([c]) => c.make()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { class C { x = fake; make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { touch(proxy); return []; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } then() { return []; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } then = () => []; } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } get then() { touch(proxy); return []; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { touch(c); return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { c = fake; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { c.x = [fake]; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { delete c.x; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { const s = { ...c }; return s.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { const m = c.make; return m(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make() { return []; } } return new C(); }).then((c) => c.nope()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = fake; class C { make() { return a; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() { this.x = fake; } make() { return this.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { async make() { return fake; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { *make() { yield []; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { set x(v) { touch(proxy); } make() { return []; } } return new C(); }).then((c) => { c.x = []; return c.make(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return [new C(), touch(proxy)]; }).then(([c]) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; build() { return this.x; } } return new C(); }).then(({ build }) => build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } return new C(); }).then((c) => c.make(fake)).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { make(a) { return a; } } return new C(); }).then((c) => c.make.bind(c, fake)()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { get x() { touch(proxy); return []; } } return new C(); }).then((c) => c.x).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { x = fake; make() { return this.x; } } class C extends B {} return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class B { make() { return fake; } } class C extends B { make() { return super.make(); } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { other() { return fake; } make() { return this.other(); } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = fake; make = () => this.x; } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then(({ ...rest }) => rest.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; } return new C(); }).then(({ y = fake }) => y).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => { function use(p) { touch(p); return p.make(); } return use(c); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { x = []; make() { return this.x; } } return new C(); }).then((c) => c.make.call({ x: fake })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { constructor() { touch(proxy); } make() { return []; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { class C { static x = fake; make() { return C.x; } } return new C(); }).then((c) => c.make()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita método de objeto literal extraído/ligado atravessando callback da cadeia', () => {
    // Objeto literal local normaliza como instância sintética:
    // método plain extraído/direto, bind/preset/rebind, call/
    // apply/Reflect.apply no seguinte, arrow (captura/self/
    // parâmetro), function com receiver dinâmico, getter puro/
    // devolvendo função, async, chave computada/citada/numérica/
    // Symbol, aninhado, spread, array/objeto pattern, destructure,
    // objeto devolvido (método/destructure/array), alias, captura
    // local/parâmetro/tardia/self, outro método/getter via this,
    // constructor como método comum, duplicidade última vence,
    // par get/set, getter irmão com efeito não acessado, literal
    // direto/parentizado, setter só acessado, shorthand, default/
    // rest, genérico/tipo de retorno e spread null provam.
    // This solto, fake em campo/argumento/preset/receiver, efeito
    // no corpo chamado/getter acessado/dado irmão/chave computada,
    // spread com getter, mutação/escape/reatribuição/delete,
    // arrow com this lexical, __proto__, privado, chave computada
    // fake, generator chamado, then devolvido/objeto thenable,
    // método desconhecido, super e async fake NÃO provam.
    // Método devolvendo objeto chamado no seguinte segue
    // residual conservador nesta frente; setter via this e
    // rest/assign/freeze têm matriz própria.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a) { return a; } }; return o.build.bind(o, []); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a, b) { return a; } }; return o.build.bind(o, []).bind(null, []); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; return o.build; }).then((m) => m.call({ x: [] })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a) { return a; } }; return o.build; }).then((m) => m.apply(null, [[]])).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; return o.build; }).then((m) => Reflect.apply(m, { x: [] }, [])).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build: () => [] }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build: () => [] }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; const o = { build: () => a }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build: () => o.x }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build: function () { return this.x; } }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build: function () { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get x() { return []; } }; return o.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get build() { return () => []; } }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get build() { return () => []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], async build() { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { 0() { return []; } }; return o[0]; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { [Symbol.iterator]() { return []; } }; return o[Symbol.iterator]; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { inner: { build() { return []; } } }; return o.inner.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; const q = { ...o }; return q.build.bind(q); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return [o.build]; }).then(([m]) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return { m: o.build }; }).then(({ m }) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; const { build } = o; return build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { build() { return []; } }; }).then((o) => o.build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { build() { return []; } }; }).then(({ build }) => build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; const q = o; return q.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const a = []; const o = { build() { return a; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return a; } }; const a = []; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return o.x; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { other() { return []; }, build() { return this.other(); } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get x() { return []; }, build() { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { constructor() { return []; } }; return o.constructor; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return fake; }, build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get x() { return []; }, set x(v) { touch(proxy); } }; return o.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get bad() { touch(proxy); return fake; }, build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { build() { return []; } }.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return ({ build() { return []; } }).build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { set x(v) { touch(proxy); } }; return [o.x]; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const x = []; const o = { x, build() { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a = []) { return a; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(...a) { return a; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { const o = { build() { return b; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { async build() { return []; } }; return o.build.bind(o); }).then(async (m) => await m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return o["build"]; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build<T>(): unknown[] { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build: async () => [] }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build: function build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { ...null, build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return [{ build() { return []; } }]; }).then(([o]) => o.build()).then(([h = {}]) => h)',
      ),
      hx(
        '[]',
        'await make().then((b) => { const o = { build: () => b }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: fake, build() { return this.x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a) { return a; } }; return o.build; }).then((m) => m(fake)).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build(a) { return a; } }; return o.build.bind(o, fake); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; return o.build; }).then((m) => m.call({ x: fake })).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { touch(proxy); return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get x() { touch(proxy); return []; } }; return o.x; }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { get x() { touch(proxy); return []; }, build() { return []; } }; const q = { ...o }; return q.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return this.x; } }; o.x = [fake]; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; touch(o); return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build: () => this.x }; return o.build(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { __proto__: fake, build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return this.#x; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { [fake]() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { *build() { yield []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { then() { return []; } }; return o.then; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { then() { return []; } }; }).then((o) => o).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; o.build = () => fake; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; delete o.build; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; } }; return o.nope; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return super.build(); } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return []; }, build: fake }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: touch(proxy), build() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { [touch(proxy)]() { return []; } }; return o.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { set x(v) { touch(proxy); }, build() { this.x = []; return []; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { async build() { return fake; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return fake; } }; return o.build?.(); }).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { set x(v) { this.y = fake; }, build() { this.x = []; return this.y; } }; return o.build.bind(o); }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { build() { return { inner() { return []; } }; } }; return o.build.bind(o); }).then((m) => m().inner()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita Object.assign/freeze com método atravessando callback da cadeia', () => {
    // Object.assign alvo fresco/objeto local com fontes objeto
    // literal/instância sintética copia método/dado (getter puro da
    // fonte invocado, override pela fonte seguinte, null/undefined
    // ignorados) e freeze/seal/preventExtensions devolvem o mesmo
    // objeto: extraído/direto/bind/this/destructure/alias/captura/
    // chave Symbol/computada/numérica provam. Getter/fake/efeito na
    // fonte, setter do alvo, __proto__ da fonte, alvo/fonte
    // desconhecidos, Object sombreado, spread de argumentos,
    // thenable devolvido, mutação após freeze e método solto com
    // this NÃO provam. Chamada direta sobre freeze/seal sem campo
    // tem matriz própria abaixo.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      extracted(
        'const o = { build() { return []; } }; const q = Object.assign({}, o); return q.build;',
      ),
      chain(
        'const o = { build() { return []; } }; const q = Object.assign({}, o); return q.build();',
      ),
      extracted(
        'const o = { x: [], build() { return this.x; } }; const q = Object.assign({}, o); return q.build.bind(q);',
      ),
      chain(
        'const o = { x: [], build() { return this.x; } }; return Object.assign({}, o).build();',
      ),
      extracted(
        'const q = Object.assign({ x: [] }, { build() { return this.x; } }); return q.build.bind(q);',
      ),
      extracted(
        'const q = Object.assign({}, { build() { return fake; } }, { build() { return []; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({ build() { return fake; } }, { build() { return []; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, null, { build() { return []; } }, undefined); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { get x() { return []; }, build() { return this.x; } }); return q.build.bind(q);',
      ),
      extracted(
        'const q = Object.assign({}, { get build() { return () => []; } }); return q.build;',
      ),
      extracted('const q = Object.assign({}, { build: () => [] }); return q.build;'),
      extracted(
        'const q = Object.assign({}, { x: [], build: function () { return this.x; } }); return q.build.bind(q);',
      ),
      extracted(
        'const o = { build() { return []; } }; const q = Object.assign({}, Object.assign({}, o)); return q.build;',
      ),
      chain(
        'const o = { build() { return []; } }; const { build } = Object.assign({}, o); return build();',
      ),
      extracted(
        'const o = { build() { return []; } }; const q = Object.assign({}, o); const r = q; return r.build;',
      ),
      extracted(
        'const a = []; const q = Object.assign({}, { build() { return a; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { [Symbol.iterator]() { return []; } }); return q[Symbol.iterator];',
      ),
      extracted("const q = Object.assign({}, { ['build']() { return []; } }); return q.build;"),
      extracted('const q = Object.assign({}, { 0() { return []; } }); return q[0];'),
      extracted(
        'const o = { build() { return []; } }; Object.assign(o, { x: [] }); return o.build;',
      ),
      chain(
        'const o = { x: [] }; Object.assign(o, { build() { return this.x; } }); return o.build();',
      ),
      extracted('const o = Object.freeze({ build() { return []; } }); return o.build;'),
      chain('const o = Object.freeze({ x: [], build() { return this.x; } }); return o.build();'),
      extracted(
        'const o = { build() { return []; } }; const q = Object.freeze(o); return q.build;',
      ),
      extracted('const o = Object.seal({ build() { return []; } }); return o.build;'),
      extracted('const o = Object.preventExtensions({ build() { return []; } }); return o.build;'),
      extracted(
        'const q = Object.freeze(Object.assign({}, { build() { return []; } })); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, Object.freeze({ build() { return []; } })); return q.build;',
      ),
      extracted(
        'const q = globalThis.Object.assign({}, { build() { return []; } }); return q.build;',
      ),
      extracted('const o = globalThis.Object.freeze({ build() { return []; } }); return o.build;'),
      extracted(
        'const o = { build() { return []; } }; const q = Object.freeze(o, 1); return q.build;',
      ),
      chain('return Object.freeze({ x: [], build() { return this.x; } }).build();'),
      extracted(
        'const q = Object.assign({}, { async build() { return []; } }); return q.build.bind(q);',
      ),
      extracted(
        'const q = Object.assign({}, { other() { return []; }, build() { return this.other(); } }); return q.build.bind(q);',
      ),
      extracted(
        'const q = Object.assign({ x: fake }, { x: [], build() { return this.x; } }); return q.build.bind(q);',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const q = Object.assign({}, { build() { return []; } }); return [q.build]; }).then(([m]) => m()).then(([h = {}]) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      extracted(
        'const q = Object.assign({}, { get x() { touch(proxy); return []; }, build() { return []; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { build() { touch(proxy); return []; } }); return q.build;',
      ),
      extracted('const q = Object.assign({}, { build: fake }); return q.build;'),
      extracted('const q = Object.assign({}, fake); return q.build;'),
      extracted('const q = Object.assign(fake, { build() { return []; } }); return q.build;'),
      extracted('const q = Object.assign(null, { build() { return []; } }); return q.build;'),
      extracted('const q = Object.assign(); return q.build;'),
      extracted(
        'const q = Object.assign({}, { get build() { touch(proxy); return () => []; }, set build(v) { touch(proxy); } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({ set build(v) { touch(proxy); } }, { build() { return []; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { __proto__: fake, build() { return []; } }); return q.build;',
      ),
      extracted(
        'const Object = { assign: (a, b) => ({ build: () => fake }) }; const q = Object.assign({}, { build() { return []; } }); return q.build;',
      ),
      extracted('const q = Object.assign({}, ...[{ build() { return []; } }]); return q.build;'),
      extracted(
        'const q = Object.assign({}, { then() { return []; }, build() { return []; } }); return q;',
      ),
      extracted(
        'const o = Object.freeze({ build() { return []; } }); o.build = () => fake; return o.build;',
      ),
      extracted('const o = Object.freeze(fake); return o.build;'),
      extracted('const o = Object.freeze(); return o.build;'),
      extracted(
        'const o = Object.freeze({ build() { return []; } }, touch(proxy)); return o.build;',
      ),
      extracted(
        'const q = Object.assign({}, { x: [], build() { return this.x; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { build() { return []; } }); touch(q); return q.build;',
      ),
      extracted(
        'const q = Object.assign({}, { build() { return []; } }); q.build = () => fake; return q.build;',
      ),
      extracted('const q = Object.assign({}, { build() { return []; } }); return q.nope;'),
      extracted('const q = Object.assign({}, { *build() { yield []; } }); return q.build;'),
      extracted('const q = Object.assign({}, { build: () => this.x }); return q.build;'),
      extracted('const o = { build() { return []; } }; Object.assign(o, fake); return o.build;'),
      extracted(
        'const o = Object.seal({ build() { return []; } }); delete o.build; return o.build;',
      ),
      extracted('const q = Object.assign({}, { [fake]() { return []; } }); return q.build;'),
      extracted(
        'const q = Object.assign({}, { x: touch(proxy), build() { return []; } }); return q.build;',
      ),
      extracted(
        'const q = Object.assign({ x: touch(proxy) }, { build() { return []; } }); return q.build;',
      ),
      chain('const o = Object.freeze({ then() { return []; } }); return o;'),
      extracted(
        'const globalThis = { Object }; const q = globalThis.Object.assign({}, { build() { return []; } }); return q.build;',
      ),
      extracted('let q = Object.assign({}, { build() { return []; } }); q = fake; return q.build;'),
      extracted(
        'const q = Object.assign({}, { build(a) { return a; } }); return q.build.bind(q, fake);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita freeze/seal direto sem campo atravessando callback da cadeia', () => {
    // Chamada direta sobre o resultado de freeze/seal/
    // preventExtensions (e assign) sem campo irmão: método plain/
    // arrow/function/getter/async, bracket/citada/numérica/Symbol,
    // captura, argumento, outro método via this, globalThis,
    // aninhado, parenthesizado, extra puro, optional call,
    // call/apply/Reflect.apply e extraído/bind provam — o literal
    // como argumento da chamada não é objeto parenthesizado inline.
    // Fake/efeito no método/campo/extra, alvo desconhecido/null,
    // Object/globalThis/Reflect sombreados, spread de argumentos,
    // thenable devolvido, método solto com this, desconhecido,
    // generator, delete/mutação após freeze, fonte assign fake,
    // setter do alvo, __proto__ e chamada desconhecida sobre
    // literal NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain('return Object.freeze({ build() { return []; } }).build();'),
      chain('return Object.seal({ build() { return []; } }).build();'),
      chain('return Object.preventExtensions({ build() { return []; } }).build();'),
      chain('return Object.assign({}, { build() { return []; } }).build();'),
      chain("return Object.freeze({ build() { return []; } })['build']();"),
      chain('return globalThis.Object.freeze({ build() { return []; } }).build();'),
      chain('return Object.freeze({ build: () => [] }).build();'),
      chain('return Object.freeze({ build: function () { return []; } }).build();'),
      chain('return Object.freeze({ get build() { return () => []; } }).build();'),
      extracted('return Object.freeze({ async build() { return []; } }).build;'),
      chain(
        'return Object.freeze({ other() { return []; }, build() { return this.other(); } }).build();',
      ),
      extracted('return Object.freeze({ [Symbol.iterator]() { return []; } })[Symbol.iterator];'),
      chain('return Object.freeze({ 0() { return []; } })[0]();'),
      chain("return Object.freeze({ ['build']() { return []; } }).build();"),
      chain('const a = []; return Object.freeze({ build() { return a; } }).build();'),
      chain('return Object.freeze({ build(a) { return a; } }).build([]);'),
      chain('return Object.freeze({ build() { return []; } }, 1).build();'),
      chain('return (Object.freeze({ build() { return []; } })).build();'),
      chain('return Object.freeze(Object.freeze({ build() { return []; } })).build();'),
      chain('return Object.freeze(Object.assign({}, { build() { return []; } })).build();'),
      chain('return Object.assign({}, Object.freeze({ build() { return []; } })).build();'),
      chain('return Object.freeze({ build() { return []; } }).build?.();'),
      chain('return Object.freeze({ build() { return []; } })?.build();'),
      chain('return Object.freeze({ build() { return []; } }).build.call(null);'),
      chain('return Object.freeze({ build() { return []; } }).build?.call(null);'),
      chain('return Object.freeze({ build() { return []; } }).build.apply(null, []);'),
      chain('return Reflect.apply(Object.freeze({ build() { return []; } }).build, null, []);'),
      extracted('return Object.freeze({ build() { return []; } }).build;'),
      chain('const { build } = Object.freeze({ build() { return []; } }); return build();'),
      chain('return Object.freeze({ build() { return []; }, other() { return []; } }).build();'),
      chain('return Object.freeze({ make() { return []; } }).make();'),
      chain('return Object.freeze({ build() { return []; }, x: [] }).build();'),
      chain('return Object.freeze({ x: [], build() { return this.x; } }).build();'),
      hx(
        '[{}]',
        'await make().then(() => Object.freeze({ build() { return []; } }).build()).then(([h = {}]) => h)',
      ),
      extracted('return Object.seal({ build() { return []; } }).build.bind(null);'),
      chain('return Object.seal({ x: [], build() { return this.x; } }).build();'),
      extracted('const o = Object.freeze({ build() { return []; } }); return o.build.bind(o);'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain('return Object.freeze({ build() { touch(proxy); return []; } }).build();'),
      chain('return Object.freeze({ build() { return fake; } }).build();'),
      chain('return Object.freeze({ build: fake }).build();'),
      chain('return Object.freeze(fake).build();'),
      chain('return Object.freeze(null).build();'),
      chain('return Object.freeze().build();'),
      chain('return Object.freeze({ build() { return []; } }, touch(proxy)).build();'),
      chain(
        'const Object = { freeze: (o: object) => ({ build: () => fake }) }; return Object.freeze({ build() { return []; } }).build();',
      ),
      chain(
        'const globalThis = { Object }; return globalThis.Object.freeze({ build() { return []; } }).build();',
      ),
      chain('return Object.freeze({ then() { return []; } });'),
      extracted('return Object.freeze({ x: [], build() { return this.x; } }).build;'),
      chain('return Object.freeze({ build() { return []; } }).nope();'),
      extracted('return Object.freeze({ *build() { yield []; } }).build;'),
      chain(
        'const o = Object.freeze({ build() { return []; } }); o.build = () => fake; return o.build();',
      ),
      chain('const o = Object.seal({ build() { return []; } }); delete o.build; return o.build();'),
      chain('return Object.assign({}, fake).build();'),
      chain(
        'return Object.assign({ set build(v) { touch(proxy); } }, { build() { return []; } }).build();',
      ),
      chain('return Object.assign({}, { __proto__: fake, build() { return []; } }).build();'),
      chain('return fake({ build() { return []; } }).build();'),
      chain('return touch({ build() { return []; } }).build();'),
      chain('return Object.freeze({ build(a) { return a; } }).build(fake);'),
      chain('return Object.freeze({ [fake]() { return []; } }).build();'),
      chain('return Object.freeze({ x: touch(proxy), build() { return []; } }).build();'),
      chain('return Reflect.apply(Object.freeze({ build() { return fake; } }).build, null, []);'),
      chain(
        'const Reflect = { apply: () => fake }; return Reflect.apply(Object.freeze({ build() { return []; } }).build, null, []);',
      ),
      chain('return Object.freeze({ build() { return fake; } }).build?.call(null);'),
      extracted('return Object.freeze({ build: () => this.x }).build;'),
      chain('return Object.freeze({ get build() { touch(proxy); return () => []; } }).build();'),
      chain('return Object.assign(...[{ build() { return []; } }]).build();'),
      chain('return Object.freeze({ build() { return []; } }).build.call(fake);'),
      chain('const o = Object.freeze({ build() { return []; } }); touch(o); return o.build();'),
      chain('return Object.seal({ build() { return fake; } }).build();'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita folha não usada com getter puro', () => {
    // Getter de retorno único puro no literal fonte entra pelo valor
    // devolvido: folha/irmão não usados (extraídos, não extraídos,
    // rest, aninhado, statements, local, direto) não contaminam o
    // retorno provado, inclusive retorno fake/primitivo/undefined
    // descartado e duplicata vencida pela última definição.
    // Getter com efeito/chamada/membro/statements com efeito/this/throw,
    // setter, método, spread, chave computada dinâmica, folha fake/
    // primitiva usada, identidade compartilhada que escapa,
    // thenable/trap devolvido e iterador customizado seguem sem
    // prova; getter de índice via defineProperty tem matriz própria.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    for (const body of [
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return fake; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return 1; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return undefined; } })',
        'await make().then(({ handler, other = {} }) => handler)',
      ),
      hx(
        '({ other: {}, get handler() { return fake; } })',
        'await make().then(({ other, handler }) => other)',
      ),
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx('({ handler: {}, get other() { return {}; } })', 'await make().then((b) => b.handler)'),
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then(({ ...rest }) => rest.handler)',
      ),
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then(({ handler, ...rest }) => handler)',
      ),
      hx(
        '({ a: { handler: {}, get other() { return {}; } } })',
        'await make().then(({ a: { handler, other } }) => handler)',
      ),
      hx(
        '[{ handler: {}, get other() { return {}; } }]',
        'await make().then(([{ handler, other }]) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return {}; } })',
        'await make().then((b) => { const { handler, other } = b; return handler; })',
      ),
      `const src = { handler: {}, get other() { return {}; } };\nconst { handler, other } = src;\nconst hx = handler;\n${use('hx')}`,
      `const src = { handler: {}, get other() { return {}; } };\nconst hx = src.handler;\n${use('hx')}`,
      hx(
        "({ handler: {}, get 'other'() { return {}; } })",
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        "({ handler: {}, get ['other']() { return {}; } })",
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        "({ handler: {}, get 'my-other'() { return {}; } })",
        "await make().then(({ handler, 'my-other': other }) => handler)",
      ),
      hx(
        '({ handler: {}, get 0() { return {}; } })',
        'await make().then(({ handler, 0: other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other(): object { return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ get handler() { return fake; }, handler: {} })',
        'await make().then(({ handler }) => handler)',
      ),
      hx(
        '({ handler: fake, get handler() { return {}; } })',
        'await make().then(({ handler }) => handler)',
      ),
      `const x = {};\n${hx('({ handler: {}, get other() { return x; } })', 'await make().then(({ handler, other }) => handler)')}`,
      hx(
        '({ handler: {}, get other() { return true ? {} : fake; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return [{ nested: {} }]; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then((b) => b.handler)',
      ),
      hx(
        '({ handler: {}, get other() { touch(proxy); return {}; } })',
        'await make().then(({ ...rest }) => rest.handler)',
      ),
      hx(
        '({ handler: {}, get other() { return touch(proxy); } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return copy.handler; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { const x = {}; touch(proxy); return x; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return this.handler; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { throw fake; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, set other(v) { touch(proxy); } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, other() { touch(proxy); return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, other() { touch(proxy); return {}; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx('({ handler: {}, ...fake })', 'await make().then(({ handler }) => handler)'),
      `declare const k: string;\n${hx(
        '({ handler: {}, get [k]() { return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      )}`,
      hx('({ get handler() { return fake; } })', 'await make().then(({ handler }) => handler)'),
      hx('({ get handler() { return 1; } })', 'await make().then(({ handler }) => handler)'),
      `const h = {};\n${hx(
        '({ handler: h, get other() { return h; } })',
        'await make().then(({ handler, other }) => { touch(other); return handler; })',
      )}`,
      hx(
        '({ handler: {}, get other() { return { then() { touch(proxy); } }; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, get other() { return { get() { touch(proxy); return {}; } }; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      `const make = async () => { const a = [{}]; Object.defineProperty(a, '0', { get() { return fake; } }); return a; };\nconst hx = await make().then(([h]) => h);\n${use('hx')}`,
      hx(
        '({ handler: {}, get other() { return () => { touch(proxy); }; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, async other() { return {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
      hx(
        '({ handler: {}, *other() { yield {}; } })',
        'await make().then(({ handler, other }) => handler)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita iterador customizado puro com folha usada', () => {
    // `[Symbol.iterator]` de retorno único devolvendo iterador de
    // array literal puro deriva como o array literal equivalente:
    // método/propriedade arrow/function, rest/hole/default não
    // avaliado, aninhado, statements/local/alias, irmão puro,
    // getter puro irmão, duplicata vencida pela última definição
    // e `globalThis.Symbol.iterator` provam. Efeito no método/
    // irmão/elemento, async/generator/getter/setter como última
    // definição, Symbol sombreado, chave dinâmica, parâmetro com
    // default, retorno desconhecido/fake/vazio/thenable, spread,
    // identidade compartilhada que escapa e container que escapa
    // seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const iter = (elements: string): string =>
      `({ [Symbol.iterator]() { return [${elements}][Symbol.iterator](); } })`;
    for (const body of [
      hx(iter('{}'), 'await make().then(([h]) => h)'),
      hx(iter('{}, {}'), 'await make().then(([...rest]) => rest[0])'),
      hx(iter('{}, {}'), 'await make().then(([, h]) => h)'),
      hx(
        '({ other: {}, [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { return [{}][Symbol.iterator](); }, other: {} })',
        'await make().then(([h]) => h)',
      ),
      hx('({ [Symbol.iterator]: () => [{}][Symbol.iterator]() })', 'await make().then(([h]) => h)'),
      hx(
        '({ [Symbol.iterator]: function () { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { return ([{}][Symbol.iterator]()); } })',
        'await make().then(([h]) => h)',
      ),
      hx(iter('{}, {}'), 'await make().then(([h, ...rest]) => rest[0])'),
      hx(iter('[{}]'), 'await make().then(([[h]]) => h)'),
      hx(iter('{ handler: {} }'), 'await make().then(([{ handler }]) => handler)'),
      `const src = ${iter('{}')};\nconst [h] = src;\nconst hx = h;\n${use('hx')}`,
      `const [h] = ${iter('{}')};\nconst hx = h;\n${use('hx')}`,
      `const src = ${iter('{}')};\nconst alias = src;\nconst [h] = alias;\nconst hx = h;\n${use('hx')}`,
      hx(iter('{}'), 'await make().then((b) => { const [h] = b; return h; })'),
      hx(iter('{}'), 'await make().then(([h = touch(proxy)]) => h)'),
      hx(iter('{}'), 'await make().then(([]) => ({}))'),
      hx(iter('{}, {}'), 'await make().then(([,]) => ({}))'),
      hx(iter('{}'), 'await make().then(([...rest]) => ({}))'),
      hx(
        '({ get other() { return {}; }, [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { touch(proxy); return [fake][Symbol.iterator](); }, [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      `const x = {};\n${hx(
        '({ [Symbol.iterator]() { return [x][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      )}`,
      hx(
        '({ [globalThis.Symbol.iterator]() { return [{}][globalThis.Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator](): Iterator<object> { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ a: { [Symbol.iterator]() { return [{}][Symbol.iterator](); } } })',
        'await make().then(({ a: [h] }) => h)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(
        '({ [Symbol.iterator]() { touch(proxy); return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(iter('fake'), 'await make().then(([h]) => h)'),
      hx(iter(''), 'await make().then(([h]) => h)'),
      hx(
        '({ other: touch(proxy), [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ get other() { touch(proxy); return {}; }, [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ async [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx('({ *[Symbol.iterator]() { yield {}; } })', 'await make().then(([h]) => h)'),
      hx(
        '({ get [Symbol.iterator]() { return () => [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { return [{}][Symbol.iterator](); }, set [Symbol.iterator](v) { touch(proxy); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { return [{}][Symbol.iterator](); }, [Symbol.iterator]() { touch(proxy); return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      `const Symbol = { iterator: 'x' };\n${hx(iter('{}'), 'await make().then(([h]) => h)')}`,
      hx(
        '({ [touch(proxy)]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator](x = touch(proxy)) { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]() { return fake[Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx('({ [Symbol.iterator]() { return [{}][fake](); } })', 'await make().then(([h]) => h)'),
      hx('({ [Symbol.iterator]() { return [{}].values(); } })', 'await make().then(([h]) => h)'),
      hx(iter('{ then() { touch(proxy); } }'), 'await make().then(([h]) => h)'),
      hx(iter('{}, touch(proxy)'), 'await make().then(([h]) => h)'),
      `const h = {};\n${hx(
        '({ [Symbol.iterator]() { return [h, h][Symbol.iterator](); } })',
        'await make().then(([x, other]) => { touch(other); return x; })',
      )}`,
      `const src = ${iter('{}')};\ntouch(src);\nconst [h] = src;\nconst hx = h;\n${use('hx')}`,
      hx(
        '({ [Symbol.iterator]() { return [this.handler][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(
        '({ [Symbol.iterator]: () => { touch(proxy); return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx('({ [Symbol.iterator]: fake })', 'await make().then(([h]) => h)'),
      hx(
        '({ ...fake, [Symbol.iterator]() { return [{}][Symbol.iterator](); } })',
        'await make().then(([h]) => h)',
      ),
      hx(iter('{}'), 'await make().then((b) => b[0])'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita getter puro em statements', () => {
    // Getter cujo corpo é statements puros (locais const/let de valor
    // puro expandidos, bloco, if/else com retorno em todo caminho
    // sintetizado em ternário, retorno final) entra pelo valor
    // devolvido, como o retorno único: folha/irmão não usados,
    // rest, aninhado, statements/local/direto e handler devolvido
    // provam. Efeito em statement/inicializador/condição/ramo,
    // membro/this/throw/fallthrough, reatribuição/mutação, chamada/
    // await/arrow devolvidos, identidade local compartilhada
    // expandida duas vezes, TDZ/duplicata, desestruturação/var/
    // try/loop/switch e folha fake/primitiva/thenable usada seguem
    // sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const other = (body: string): string => `({ handler: {}, get other() { ${body} } })`;
    const extracted = 'await make().then(({ handler, other }) => handler)';
    for (const body of [
      hx(other('const x = {}; return x;'), extracted),
      hx(other('const x = fake; return x;'), extracted),
      hx(other('const x = {}; return x;'), 'await make().then(({ handler }) => handler)'),
      hx(other('const x = {}; return x;'), 'await make().then((b) => b.handler)'),
      hx(other('const x = {}; return x;'), 'await make().then(({ ...rest }) => rest.handler)'),
      hx(
        '({ a: { handler: {}, get other() { const x = {}; return x; } } })',
        'await make().then(({ a: { handler, other } }) => handler)',
      ),
      hx(
        other('const x = {}; return x;'),
        'await make().then((b) => { const { handler, other } = b; return handler; })',
      ),
      `const src = { handler: {}, get other() { const x = {}; return x; } };\nconst { handler, other } = src;\nconst hx = handler;\n${use('hx')}`,
      hx(
        '({ get handler() { const x = {}; return x; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx(other('const x = {}; const y = x; return y;'), extracted),
      hx(other('const x = {}, y = []; return x;'), extracted),
      hx(other('let x: object = {}; return x;'), extracted),
      hx(other('const x: Record<string, object> = {}; return x;'), extracted),
      hx(other('let x; return x;'), 'await make().then(({ handler, other = {} }) => handler)'),
      hx(other('const x = true ? {} : fake; return x;'), extracted),
      hx(other('const x = [{ nested: {} }]; return x;'), extracted),
      hx(other('const x = { get inner() { const y = {}; return y; } }; return x;'), extracted),
      hx(other('const x = {}; return { nested: x };'), extracted),
      hx(other('const fake = {}; return fake;'), extracted),
      hx(other('1; const x = {}; return x;'), extracted),
      hx(other('{ const x = {}; return x; }'), extracted),
      hx(other('const x = fake; { const x = {}; return x; }'), extracted),
      hx(other('if (true) { const x = {}; return x; } const y = fake; return y;'), extracted),
      hx(other('const c = true; if (c) { return {}; } return fake;'), extracted),
      hx(other('const x = {}; if (fake) { return fake; } return x;'), extracted),
      hx(other('if (fake) { if (fake) { return {}; } return fake; } return {};'), extracted),
      hx(other('{ if (fake) { return fake; } } return {};'), extracted),
      hx(
        other('if (fake) { return fake; } else if (true) { return {}; } else { return fake; }'),
        extracted,
      ),
      hx(other('const x = {}\nreturn x'), extracted),
      hx(other("const x = {}; return { label: 'x', nested: x };"), extracted),
      hx(other('const x = {}; return { x };'), extracted),
      hx(other('const x = fake; return { a: x, b: x };'), extracted),
      hx(
        '({ get handler() { const x = {}; if (true) { return x; } return x; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx(
        '({ get handler() { const x = {}; if (x) { return x; } return {}; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx("({ handler: {}, get 'other'() { const x = {}; return x; } })", extracted),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      hx(other('const x = {}; touch(proxy); return x;'), extracted),
      hx(other('const x = touch(proxy); return x;'), extracted),
      hx(other('const x = copy.handler; return x;'), extracted),
      hx(other('const x = this.handler; return x;'), extracted),
      hx(other('const x = {}; throw fake;'), extracted),
      hx(other('const x = {};'), extracted),
      hx(other('const x = {}; return;'), extracted),
      hx(other('let x = {}; x = fake; return x;'), extracted),
      hx(other('const x = {}; x.nested = fake; return x;'), extracted),
      hx(other('const x = {}; return touch(x);'), extracted),
      hx(other('const x = () => { touch(proxy); }; return x;'), extracted),
      hx(
        '({ get handler() { const x = {}; return { a: x, b: x }; } })',
        'await make().then(({ handler: { a, b } }) => { touch(b); return a; })',
      ),
      hx(
        '({ get handler() { const x = {}; const y = x; return { a: x, b: y }; } })',
        'await make().then(({ handler: { a, b } }) => { touch(b); return a; })',
      ),
      hx(other('const x = y; const y = {}; return x;'), extracted),
      hx(other('const x = x; return x;'), extracted),
      hx(other('const x = {}; const x = {}; return x;'), extracted),
      hx(other('const { a } = { a: {} }; return a;'), extracted),
      hx(other('var x = {}; return x;'), extracted),
      hx(other('try { return {}; } finally { touch(proxy); }'), extracted),
      hx(other('while (fake) { return {}; } return fake;'), extracted),
      hx(other('if (touch(proxy)) { return {}; } return fake;'), extracted),
      hx(other('if (fake) { touch(proxy); return {}; } return fake;'), extracted),
      hx(other('if (fake) { return {}; }'), extracted),
      hx(other('return {}; touch(proxy);'), extracted),
      hx(
        '({ get handler() { const x = fake; return x; } })',
        'await make().then(({ handler }) => handler)',
      ),
      hx(other('const x = { get inner() { touch(proxy); return {}; } }; return x;'), extracted),
      hx(other('const x = { then() { touch(proxy); } }; return x;'), extracted),
      hx(other('const x = { ...fake }; return x;'), extracted),
      hx(
        '({ get handler() { const x = {}; if (x) { return x; } return fake; } })',
        'await make().then(({ handler }) => handler)',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita getter de índice/chave via defineProperty provado', () => {
    // Statement `Object/Reflect.defineProperty(s)` sobre container
    // local literal normaliza a leitura pelo valor devolvido do
    // getter puro/`value`: irmão/folha/rest/default, chave
    // string/número/template/const, descriptor/getter identificados,
    // statements puros, setter irmão não avaliado, enumerable false
    // em array, redefinição configurable, defineProperties, índice
    // além do comprimento, alias após o define, branch/loop/catch
    // seguros, pattern local direto sequencial, objeto enumerável,
    // define antes de freeze e Reflect que não aplica sobre
    // congelado/não-configurável provam. Getter com efeito/fake,
    // combo inválido, get não-função/async/generator, spread,
    // chave dinâmica/'01'/'length'/símbolo/enorme, avaliado/flag com
    // efeito ou não-literal, objeto não-enumerável, alias antes do
    // define, congelado antes, redefinição não-configurável via
    // Object, define em try/finally, branch/loop inseguros, alvo
    // parâmetro/externo, descriptor mutado/escapado, getter com
    // default/this/statements com efeito, define como valor e
    // identidade compartilhada tocada seguem sem prova.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const sibling = 'await make().then(([h, other]) => h)';
    const used = 'await make().then(([h]) => h)';
    const factory = (body: string, expr: string = sibling): string =>
      `const make = async () => { ${body} };\nconst hx = ${expr};\n${use('hx')}`;
    const define = (key: string, descriptor: string): string =>
      `Object.defineProperty(a, ${key}, ${descriptor});`;
    const pure = '{ get() { return {}; } }';
    for (const body of [
      factory(`const a = [{}, {}]; ${define("'1'", pure)} return a;`),
      factory(`const a = [{}]; ${define("'0'", pure)} return a;`, used),
      factory(
        `const a = [{}, {}]; ${define("'1'", pure)} return a;`,
        'await make().then(([...rest]) => rest[0])',
      ),
      factory("const a = [{}, {}]; Object.defineProperty(a, '1', { set(v) {} }); return a;"),
      factory(`const a = [{}, {}]; Reflect.defineProperty(a, '1', ${pure}); return a;`),
      factory(`const a = [{}, {}]; globalThis.Object.defineProperty(a, '1', ${pure}); return a;`),
      factory(`const a = [{}, {}]; globalThis.Reflect.defineProperty(a, '1', ${pure}); return a;`),
      factory(`const a = [{}, {}]; ${define('1', pure)} return a;`),
      factory(`const a = [{}, {}]; ${define('`1`', pure)} return a;`),
      factory(`const a = [{}, {}]; const k = '1'; ${define('k', pure)} return a;`),
      factory(`const a = [{}, {}]; const d = ${pure}; ${define("'1'", 'd')} return a;`),
      factory(
        "const a = [{}, {}]; const get = () => ({}); Object.defineProperty(a, '1', { get }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { const x = {}; return x; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { return {}; }, set(v) { touch(proxy); } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { enumerable: false, get() { return {}; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { configurable: true, get() { return fake; } }); " +
          `${define("'1'", pure)} return a;`,
      ),
      factory(
        `const a = [{}, {}]; Object.defineProperties(a, { '0': ${pure}, '1': ${pure} }); return a;`,
      ),
      factory("const a = [{}, {}]; Object.defineProperty(a, '1', { value: {} }); return a;"),
      factory("const a = [{}, {}]; Object.defineProperty(a, '1', { value: fake }); return a;"),
      factory(
        `const a = [{}]; ${define("'2'", pure)} return a;`,
        'await make().then(([h, other, third]) => h)',
      ),
      factory(
        "const a = [{ handler: {} }]; Object.defineProperty(a, '0', { get() { return { handler: {} }; } }); return a;",
        'await make().then(([{ handler }]) => handler)',
      ),
      factory(`const a = [{}, {}]; ${define("'1'", pure)} const b = a; return b;`),
      factory(
        `const a = [{}, {}]; ${define("'1'", pure)} return a;`,
        'await make().then((b) => { const [h, other] = b; return h; })',
      ),
      `function* make() { const a = [{}, {}]; ${define("'1'", pure)} yield a; }\n` +
        `const hx = make().next().value[0];\n${use('hx')}`,
      factory(
        `const a = [{}, {}]; if (fake) { ${define("'1'", pure)} } else { Object.defineProperty(a, '1', { value: {} }); } return a;`,
      ),
      factory(
        "const a = [{}, {}]; for (let i = 0; i < 2; i++) { Object.defineProperty(a, '1', { configurable: true, get() { return {}; } }); } return a;",
      ),
      `const a = [{}, {}]; ${define("'1'", pure)} const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      'const box = { handler: {} };\n' +
        "Object.defineProperty(box, 'other', { enumerable: true, get() { return {}; } });\n" +
        `const { handler, other } = box;\nconst hx = handler;\n${use('hx')}`,
      factory(`const a = [{}, {}]; ${define("'1'", pure)} Object.freeze(a); return a;`),
      factory(
        `const a = [{}, {}]; ${define("'1'", pure)} Reflect.defineProperty(a, '1', { get() { return fake; } }); return a;`,
      ),
      `const x = {};\n${factory("const a = [{}]; Object.defineProperty(a, '0', { get() { return x; } }); return a;", used)}`,
      `const x = {};\n${factory("const a = [{}]; Object.defineProperty(a, '0', { value: x }); return a;", used)}`,
      factory(
        "const a = { handler: {} }; Object.defineProperty(a, 'other', { enumerable: true, get() { return {}; } }); return a;",
        'await make().then(({ handler, other }) => handler)',
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get: () => { const x = {}; return x; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get: function () { return {}; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { return {}; }, extra: 1 }); return a;",
      ),
      factory(`const a = [{}, {}]; Object.defineProperty(a, '1', ${pure}, 1); return a;`),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { ['get']: () => ({}) }); return a;",
      ),
      factory(
        `const a = [{}, {}]; const d = ${pure}; Object.defineProperties(a, { '1': d }); return a;`,
      ),
      factory(`const a = [{}, {}]; try { throw fake; } catch { ${define("'1'", pure)} } return a;`),
      factory(`const a = [{}, {}]; ${define("'1'", pure)} Object.seal(a); return a;`),
      factory(
        "const a = [{}]; Object.freeze(a); Reflect.defineProperty(a, '0', { get() { return fake; } }); return a;",
        used,
      ),
      `const a = [{}, {}]; Object.defineProperties(a, { '1': ${pure} }); const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      `const a = [{}, {}]; const d = ${pure}; ${define("'1'", 'd')} const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      `const a = [{}, {}]; Reflect.defineProperty(a, '1', ${pure}); const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() {} }); return a;",
        'await make().then(([h, other = {}]) => h)',
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { value: {}, writable: false }); return a;",
      ),
      factory(
        "const a = [{}]; Object.defineProperty(a, '0', { value: fake, value: {} }); return a;",
        used,
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    const effect = '{ get() { touch(proxy); return {}; } }';
    for (const body of [
      factory(`const a = [{}]; ${define("'0'", effect)} return a;`, used),
      factory(`const a = [{}, {}]; ${define("'1'", effect)} return a;`),
      factory(
        `const a = [{}, {}]; ${define("'1'", effect)} return a;`,
        'await make().then(([...rest]) => rest[0])',
      ),
      factory(
        "const a = [{}]; Object.defineProperty(a, '0', { get() { return fake; } }); return a;",
        used,
      ),
      factory("const a = [{}]; Object.defineProperty(a, '0', { value: fake }); return a;", used),
      factory("const a = [{}]; Object.defineProperty(a, '0', { set(v) {} }); return a;", used),
      factory(
        `const a = [{}, {}]; Object.defineProperty(a, '1', { value: {}, get() { return {}; } }); return a;`,
      ),
      factory(`const a = [{}, {}]; Object.defineProperty(a, '1', { get: fake }); return a;`),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get: async () => ({}) }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get: function* () { yield {}; } }); return a;",
      ),
      factory(
        `const a = [{}, {}]; Object.defineProperty(a, '1', { ...fake, get() { return {}; } }); return a;`,
      ),
      factory(`const a = [{}, {}]; ${define('fake', pure)} return a;`),
      factory(`const a = [{}, {}]; ${define('touch(proxy)', pure)} return a;`),
      factory(`const a = [{}, {}]; ${define("'01'", pure)} return a;`),
      factory(`const a = [{}, {}]; ${define("'length'", pure)} return a;`),
      factory(`const a = [{}, {}]; ${define("'999999999'", pure)} return a;`),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { return {}; }, extra: touch(proxy) }); return a;",
      ),
      factory(
        `const a = [{}, {}]; Object.defineProperty(a, '1', ${pure}, touch(proxy)); return a;`,
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { enumerable: touch(proxy), get() { return {}; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; const t = true; Object.defineProperty(a, '1', { enumerable: t, get() { return {}; } }); return a;",
      ),
      factory(
        "const a = { handler: {} }; Object.defineProperty(a, 'other', { get() { return fake; } }); return a;",
        'await make().then(({ ...rest }) => rest.handler)',
      ),
      factory(
        "const a = [{}, {}]; const b = a; Object.defineProperty(b, '0', { get() { return fake; } }); return a;",
        used,
      ),
      factory(
        "const a = [{}, {}]; const b = a; Object.defineProperty(a, '0', { get() { return fake; } }); return b;",
        used,
      ),
      factory(`const a = [{}, {}]; Object.freeze(a); ${define("'1'", pure)} return a;`),
      factory(`const a = [{}, {}]; Object.seal(a); ${define("'1'", pure)} return a;`),
      factory(`const a = [{}, {}]; Object.preventExtensions(a); ${define("'1'", pure)} return a;`),
      factory(
        `const a = [{}, {}]; ${define("'1'", pure)} Object.defineProperty(a, '1', { get() { return fake; } }); return a;`,
      ),
      factory(
        "const a = [{}]; try { return a; } finally { Object.defineProperty(a, '0', { get() { return fake; } }); }",
        used,
      ),
      factory(
        "const a = [{}]; try { Object.defineProperty(a, '0', { get() { return fake; } }); throw fake; } catch { return a; }",
        used,
      ),
      factory(
        "const a = [{}]; if (fake) { Object.defineProperty(a, '0', { get() { return fake; } }); } else { " +
          `${define("'0'", pure)} } return a;`,
        used,
      ),
      factory(
        `const a = [{}, {}]; for (let i = 0; i < 2; i++) { ${define("'1'", pure)} } return a;`,
      ),
      `const make = async (a: any) => { ${define("'0'", pure)} return a; };\n` +
        `const hx = await make([{}]).then(([h]: any) => h);\n${use('hx')}`,
      `const a = [{}];\n${factory(`${define("'0'", pure)} return a;`, used)}`,
      factory(
        `const a = [{}, {}]; const d = ${pure}; d.get = () => fake; ${define("'1'", 'd')} return a;`,
      ),
      factory(`const a = [{}, {}]; const d = ${pure}; touch(d); ${define("'1'", 'd')} return a;`),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get(x = touch(proxy)) { return {}; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { return this.handler; } }); return a;",
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get() { const x = {}; touch(proxy); return x; } }); return a;",
      ),
      factory(`const a = [{}]; const b = Object.defineProperty(a, '0', ${pure}); return b;`, used),
      factory(`const a = [{}, {}]; ${define("Symbol('1')", pure)} return a;`),
      factory("const a = [{}, {}]; Object.defineProperty(a, '1', { get: fake.get }); return a;"),
      factory(
        `const a = [{}, {}]; const Object = { defineProperty() {} }; ${define("'1'", pure)} return a;`,
      ),
      factory(
        "const a = [{}, {}]; Object.defineProperty(a, '1', { get get() { return () => ({}); } }); return a;",
      ),
      factory(
        `const a = [{}, {}]; Object.defineProperties(a, { '0': { get() { return fake; } }, '1': ${pure} }); return a;`,
        sibling,
      ),
      `const a = [{}, {}]; if (fake) { ${define("'1'", pure)} } const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      `const a = [{}, {}]; const [h, other] = a; Object.defineProperty(a, '1', { get() { return fake; } });\nconst hx = h;\n${use('hx')}`,
      "const a = [{}]; const b = a; Object.defineProperty(b, '0', { get() { return fake; } });\n" +
        `const [h] = a;\nconst hx = h;\n${use('hx')}`,
      `const a = [{}, {}]; const d = ${pure}; touch(d); ${define("'1'", 'd')} const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      `const a = [{}, {}]; Object.freeze(a); ${define("'1'", pure)} const [h, other] = a;\nconst hx = h;\n${use('hx')}`,
      factory(
        "const x = {}; const a = [x]; Object.defineProperty(a, '1', { get() { return x; } }); return a;",
        'await make().then(([h, other]) => { touch(other); return h; })',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita rest com método não tomado atravessando callback da cadeia', () => {
    // Rest de objeto literal/sintético copia próprios enumeráveis
    // não tomados: método plain/arrow/function/async/Symbol/
    // numérico/computado, campo, getter puro invocado (inclusive
    // devolvendo função), setter só como undefined, par get/set,
    // this/outro método, captura, alias, novo destructure,
    // assign/freeze/spread e parâmetro da cadeia provam.
    // Getter/método com efeito ou fake, chave tomada excluída,
    // this solto, mutação/escape/delete/reatribuição, generator,
    // thenable devolvido, fonte desconhecida/null, __proto__,
    // privado/super, método de protótipo de classe e argumento/
    // preset fake NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest.build;',
      ),
      chain(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest.build();',
      ),
      extracted(
        'const o = { x: [], build() { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      chain(
        'const o = { x: [], build() { return this.x; } }; const { y, ...rest } = o; return rest.build();',
      ),
      extracted(
        'const o = { x: [], build: () => [] }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build: function () { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { get x() { return []; }, build() { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], get build() { return () => []; } }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { set x(v) { touch(proxy); }, build() { return []; } }; const { y, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { get x() { return []; }, set x(v) { touch(proxy); }, build() { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { build() { return fake; }, other() { return []; } }; const { build, ...rest } = o; return rest.other;',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x: taken, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { build() { return []; } }; const { z = [], ...rest } = o; return rest.build;',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { x: [], build() { return []; } }; }).then(({ x, ...rest }) => rest.build()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { return { x: [], build() { return []; } }; }).then((o) => { const { x, ...rest } = o; return rest.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest; }).then((r) => r.build()).then(([h = {}]) => h)',
      ),
      extracted(
        'const q = Object.assign({}, { x: [], build() { return []; } }); const { x, ...rest } = q; return rest.build;',
      ),
      extracted(
        'const q = Object.freeze({ x: [], build() { return []; } }); const { x, ...rest } = q; return rest.build;',
      ),
      extracted(
        'const src = { build() { return []; } }; const o = { ...src, x: [] }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], [Symbol.iterator]() { return []; } }; const { x, ...rest } = o; return rest[Symbol.iterator];',
      ),
      extracted(
        'const o = { x: [], 0() { return []; } }; const { x, ...rest } = o; return rest[0];',
      ),
      extracted(
        "const o = { x: [], ['build']() { return []; } }; const { x, ...rest } = o; return rest.build;",
      ),
      extracted(
        'const o = { x: [], async build() { return []; } }; const { x, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const a = []; const o = { x: [], build() { return a; } }; const { x, ...rest } = o; return rest.build;',
      ),
      hx(
        '[]',
        'await make().then((b) => { const o = { x: [], build() { return b; } }; const { x, ...rest } = o; return rest.build; }).then((m) => m()).then(([h = {}]) => h)',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; const r = rest; return r.build;',
      ),
      chain(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; const { build } = rest; return build();',
      ),
      extracted(
        'const o = { other() { return []; }, build() { return this.other(); } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], constructor() { return []; } }; const { x, ...rest } = o; return rest.constructor;',
      ),
      extracted(
        'const o = { x: [], build() { return fake; }, build() { return []; } }; const { x, ...rest } = o; return rest.build;',
      ),
      chain(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest.build?.();',
      ),
      chain(
        "const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest['build']();",
      ),
      extracted(
        'const o = { x: [], build(a) { return a; } }; const { x, ...rest } = o; return rest.build.bind(rest, []);',
      ),
      chain('class C { make = () => []; } const { y, ...rest } = new C(); return rest.make();'),
      chain(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return Object.freeze(rest).build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { return []; } }; const { build, ...rest } = o; return rest.x;',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      extracted(
        'const o = { get x() { touch(proxy); return []; }, build() { return []; } }; const { y, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { get x() { return fake; }, build() { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], build() { touch(proxy); return []; } }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return fake; } }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return this.x; } }; const { y, ...rest } = o; return rest.build;',
      ),
      chain(
        'const o = { build() { return []; } }; const { build, ...rest } = o; return rest.build();',
      ),
      extracted(
        'const o = { x: [], build() { return this.x; } }; const { x, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; const { z, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        "const o = { ['__proto__']: fake, build() { return []; } }; const { y, ...rest } = o; return rest.build;",
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; touch(o); const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return this.x; } }; o.x = [fake]; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; rest.build = () => fake; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; delete rest.build; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; touch(rest); return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; let { x, ...rest } = o; rest = fake; return rest.build;',
      ),
      extracted(
        'const o = { x: [], *build() { yield []; } }; const { x, ...rest } = o; return rest.build;',
      ),
      chain(
        'const o = { then() { return []; }, build() { return []; } }; const { build, ...rest } = o; return rest;',
      ),
      extracted('const { y, ...rest } = fake; return rest.build;'),
      extracted('const { y, ...rest } = null; return rest.build;'),
      extracted(
        'const src = { get x() { touch(proxy); return []; }, build() { return []; } }; const o = { ...src }; const { y, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], async build() { return fake; } }; const { x, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], build: () => this.x }; const { y, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: [], build() { return this.#x; } }; const { x, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], build() { return super.build(); } }; const { x, ...rest } = o; return rest.build.bind(rest);',
      ),
      extracted(
        'const o = { x: [], build() { return []; } }; const { x, ...rest } = o; return rest.nope;',
      ),
      extracted(
        'const o = { x: [], build() { return []; }, build: fake }; const { x, ...rest } = o; return rest.build;',
      ),
      extracted(
        'const o = { x: fake, build() { return this.x; } }; const { y, ...rest } = o; return rest.build.bind(rest);',
      ),
      chain(
        'const o = { x: [], build(a) { return a; } }; const { x, ...rest } = o; return rest.build(fake);',
      ),
      extracted(
        'const o = { x: [], build(a) { return a; } }; const { x, ...rest } = o; return rest.build.bind(rest, fake);',
      ),
      chain(
        'class C { x = []; make() { return this.x; } } const { y, ...rest } = new C(); return rest.make();',
      ),
      extracted(
        'const q = Object.assign({}, { get x() { touch(proxy); return []; }, build() { return []; } }); const { y, ...rest } = q; return rest.build;',
      ),
      extracted(
        'const o = { x: [], get build() { return fake; } }; const { x, ...rest } = o; return rest.build;',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter via this atravessando callback da cadeia', () => {
    // Atribuição de topo `this.prop = valor` em método/getter/
    // setter/constructor/static block executa o setter puro
    // (backing, par get/set, cadeia de setters, chave bracket/
    // computada const/Symbol/numérica/citada, captura, preset,
    // async, function, outro método, heritage, static, privado,
    // super e constructor) ou grava campo de dado existente/novo
    // em objeto extensível; freeze/seal/preventExtensions ainda
    // invocam setter, mas não gravam dado congelado/novo.
    // Setter com efeito/fake/throw, getter-only, dado congelado/
    // novo selado, this solto/receiver fake, captura/preset fake,
    // chave computada fake, __proto__/prototype, brand privado
    // divergente, delete/composto/update/encadeado, atribuição
    // divergente em if/try/loop e recursão NÃO provam (bloco e
    // ramos convergentes na matriz setter-bloco).
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { _x: [], get x() { return this._x; }, set x(v) { this._x = v; }, build() { this.x = []; return this.x; } }; return o.build.bind(o);',
      ),
      chain('const o = { set x(v) {}, build() { this.x = []; return []; } }; return o.build();'),
      extracted(
        'const o = { set x(v) { this.y = v; }, set y(v) { this.z = v; }, build() { this.x = []; return this.z; } }; return o.build.bind(o);',
      ),
      chain(
        "const o = { set x(v) { this.y = v; }, build() { this['x'] = []; return this.y; } }; return o.build();",
      ),
      chain(
        "const k = 'x'; const o = { set x(v) { this.y = v; }, build() { this[k] = []; return this.y; } }; return o.build();",
      ),
      chain(
        'const o = { set [Symbol.iterator](v) { this.y = v; }, build() { this[Symbol.iterator] = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set 0(v) { this.y = v; }, build() { this[0] = []; return this.y; } }; return o.build();',
      ),
      chain(
        "const o = { set 'x'(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build();",
      ),
      extracted(
        'const a = []; const o = { set x(v) { this.y = a; }, build() { this.x = []; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build(a) { this.x = a; return this.y; } }; return o.build.bind(o, []);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, async build() { this.x = []; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build: function () { this.x = []; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, init() { this.x = []; return this.y; }, build() { return this.init(); } }; return o.build.bind(o);',
      ),
      chain(
        'const q = Object.assign({}, { set x(v) { this.y = v; }, build() { this.x = []; return this.x; } }); return q.build();',
      ),
      chain('return Object.freeze({ set x(v) {}, build() { this.x = []; return []; } }).build();'),
      chain(
        'return Object.seal({ y: [], set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }).build();',
      ),
      chain(
        'return Object.preventExtensions({ y: [], set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }).build();',
      ),
      chain(
        'const o = { get x() { return []; }, set x(v) { this.y = v; }, build() { this.x = []; return this.x; } }; const { y, ...rest } = o; return rest.build();',
      ),
      chain(
        'class C { _x = []; get x() { return this._x; } set x(v) { this._x = v; } make() { this.x = []; return this.x; } } return new C().make();',
      ),
      chain(
        'class C { #x = []; get x() { return this.#x; } set x(v) { this.#x = v; } make() { this.x = []; return this.x; } } return new C().make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { this.x = []; return this.y; } } return new C().make();',
      ),
      chain(
        'class C { static _x = []; static get x() { return this._x; } static set x(v) { this._x = v; } static make() { this.x = []; return this.x; } } return C.make();',
      ),
      chain(
        'class C { constructor() { this.x = []; } set x(v) { this.y = v; } make() { return this.y; } } return new C().make();',
      ),
      chain('class C { x = []; make(a) { this.x = a; return this.x; } } return new C().make([]);'),
      chain('class C { make() { this.y = []; return this.y; } } return new C().make();'),
      chain('class C { #x = []; make() { this.#x = []; return this.#x; } } return new C().make();'),
      chain(
        'class C { accessor x = []; make() { this.x = []; return this.x; } } return new C().make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { super.x = []; return this.y; } } return new C().make();',
      ),
      hx(
        '[{}]',
        'await make().then(() => { const o = { set x(v) { this.y = v; }, build() { this.x = []; return this; } }; return o.build(); }).then((o) => o.y).then(([h = {}]) => h)',
      ),
      chain(
        'const o = { set x(v) { this.build = () => []; }, build() { this.x = []; return this.build(); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { const z = v; this.y = z; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { z: [], set x(v) { this.y = this.z; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { other() { return []; }, set x(v) { this.y = this.other(); }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      hx(
        '[]',
        'await make().then((b) => { const o = { set x(v) { this.y = v; }, build() { this.x = b; return this.y; } }; return o.build(); }).then(([h = {}]) => h)',
      ),
      chain(
        'class C { static _y = []; static set x(v) { this._y = v; } static { this.x = []; } static make() { return this._y; } } return C.make();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; const m = o.build; return m.call({ set x(v) { this.y = v; } });',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { z: [], set x(v) { this.y = v; }, build() { this.x = this.z; return this.y; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { this.x = []; return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = fake; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x = fake; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { this.x = []; return this.x; } }; return o.build();',
      ),
      chain(
        'return Object.freeze({ y: [], set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }).build();',
      ),
      chain('return Object.freeze({ build() { this.y = []; return this.y; } }).build();'),
      chain(
        'return Object.seal({ set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }).build();',
      ),
      chain(
        'return Object.preventExtensions({ set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }).build();',
      ),
      chain(
        'const o = { set x(v) { throw []; }, build() { this.x = []; return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { if (fake) { this.y = v; } }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build;',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x = []; return this.y; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { set x(v) { this.y = fake; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build(a) { this.x = a; return this.y; } }; return o.build.bind(o, fake);',
      ),
      chain(
        'const o = { other() { touch(proxy); return []; }, set x(v) { this.y = this.other(); }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get z() { touch(proxy); return []; }, set x(v) { this.y = this.z; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get z() { touch(proxy); return []; }, set x(v) { this.y = v; }, build() { this.x = this.z; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this[fake] = []; return this.y; } }; return o.build();',
      ),
      chain('const o = { build() { this.__proto__ = []; return []; } }; return o.build();'),
      chain('class C { static make() { this.prototype = []; return []; } } return C.make();'),
      chain(
        'class B { set x(v) { touch(proxy); } } class C extends B { make() { this.x = []; return []; } } return new C().make();',
      ),
      chain(
        'class C { static set x(v) { touch(proxy); } static make() { this.x = []; return []; } } return C.make();',
      ),
      chain(
        'class C { constructor() { this.x = []; } set x(v) { touch(proxy); } make() { return []; } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { delete this.y; }, build() { this.x = []; return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y += v; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.x = v; }, build() { this.x = []; return []; } }; return o.build();',
      ),
      chain(
        'class B { get x() { return []; } } class C extends B { make() { super.x = []; return this.x; } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { this.build = () => fake; }, build() { this.x = []; return this.build(); } }; return o.build();',
      ),
      chain('const o = { build: () => { this.x = []; return []; } }; return o.build();'),
      chain('return Object.assign(Object.freeze({ build() { return []; } }), { y: [] }).build();'),
      chain('return Object.assign(Object.seal({ build() { return []; } }), { y: [] }).build();'),
      chain(
        'class C { #y = []; set x(v) { this.#y = v; } make() { this.x = []; return this.#y; } } const m = new C().make; return m.call({});',
      ),
      chain(
        'const o = { x: [], get x() { return []; }, build() { this.x = []; return this.x; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter via this em bloco atravessando callback da cadeia', () => {
    // Atribuição `this.prop = valor` aninhada em bloco, if com
    // condição conhecida ou ramos convergentes, try/catch/finally
    // convergente, loop desenrolável/while-true-break/do-while e
    // após união de ramos com sobrescrita determinística prova
    // com campos por caminho: ramo que pode não atribuir, ramos
    // divergentes, loop vazio/desconhecido, catch sem convergência
    // e fronteira de método/constructor com mutação divergente
    // NÃO provam. Composto/update/encadeado/delete seguem fora.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { { this.y = v; } }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { { { this.x = []; } } return this.y; } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (true) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (1) this.x = []; else this.x = fake; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (false) { this.x = fake; } else { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = []; } else { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { if (v) { this.y = v; } else { this.y = []; } }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = fake; } else if (true) { this.x = []; } else { this.x = []; } this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x = []; } catch { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x = fake; } catch { this.x = fake; } finally { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try {} catch { this.x = fake; } finally { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of [1, 2]) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (let i = 0; i < 3; i++) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { while (false) { this.x = fake; } this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { do { this.x = []; } while (false); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { while (true) { this.x = []; break; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (;;) { this.x = []; break; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { const z = []; this.x = z; } return this.y; } }; return o.build();',
      ),
      chain(
        'class C { _x = []; get x() { return this._x; } set x(v) { this._x = v; } make() { { this.x = []; } return this.x; } } return new C().make();',
      ),
      chain(
        'class C { constructor() { { this.x = []; } } set x(v) { this.y = v; } make() { return this.y; } } return new C().make();',
      ),
      chain(
        'class C { static _y = []; static set x(v) { this._y = v; } static { { this.x = []; } } static make() { return this._y; } } return C.make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { { super.x = []; } return this.y; } } return new C().make();',
      ),
      chain(
        'class C { #x = []; make() { { this.#x = []; } return this.#x; } } return new C().make();',
      ),
      chain(
        'return Object.freeze({ set x(v) {}, build() { { this.x = []; } return []; } }).build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, init() { if (fake) { this.x = []; } else { this.x = []; } }, build() { this.init(); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = []; return this.y; } this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x = []; return this.y; } catch { this.x = []; return this.y; } } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of [1]) { if (i) { this.x = []; } else { this.x = []; } } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.x = fake; } { this.x = []; } return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, async build() { { this.x = []; } return this.y; } }; return o.build.bind(o);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x = []; } else { this.x = fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { if (fake) { this.y = v; } }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x = []; } catch {} return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try {} catch { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of []) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { while (fake) { this.x = []; break; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.x = fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { { this.x = []; } return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (true) { this.x = fake; } else { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (false) { this.x = []; } else { this.x = fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of [1, 2]) { this.x = i === 1 ? [] : fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x = []; } catch { this.x = []; } finally { this.x = fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.y += []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.y++; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { delete this.y; } return []; } }; return o.build();',
      ),
      chain('const o = { build() { { this.__proto__ = []; } return []; } }; return o.build();'),
      chain(
        'const o = { get x() { return []; }, build() { { this.x = []; } return this.x; } }; return o.build();',
      ),
      chain('return Object.freeze({ build() { { this.y = []; } return this.y; } }).build();'),
      chain(
        'return Object.seal({ set x(v) { this.y = v; }, build() { { this.x = []; } return this.y; } }).build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, init() { if (fake) { this.x = []; } }, build() { this.init(); return this.y; } }; return o.build();',
      ),
      chain(
        'class C { constructor() { if (fake) { this.x = []; } } set x(v) { this.y = v; } make() { return this.y; } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { this.x = v; }, build() { { this.x = []; } return []; } }; return o.build();',
      ),
      chain('const o = { build: () => { { this.x = []; } return []; } }; return o.build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { while (true) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { return []; } this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'class B { get x() { return []; } } class C extends B { make() { { super.x = []; } return this.x; } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this[fake] = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of fake) { this.x = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { switch (1) { default: this.x = []; } return this.y; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter composto via this atravessando callback da cadeia', () => {
    // Composto/update como statement em `this`/`super` (dot,
    // bracket, chave computada const/Symbol/numérica, privado):
    // lê o antigo (campo, getter puro ou undefined de setter-only),
    // lógico curto-circuita sem avaliar o RHS quando não atribui,
    // aritmético/bitwise/update sobre primitivo literal ou
    // literal objeto/array puro conversível (matriz conversão) e
    // atribui pela mesma regra do setter/dado (freeze/seal,
    // getter-only e __proto__ não provam). Antigo método/
    // instância em aritmético, bigint misturado, RHS fake avaliado,
    // getter/setter com efeito e antigo/RHS expressão
    // não-literal NÃO provam. Composto como expressão/encadeado
    // é a matriz seguinte.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x ||= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { _x: 1, get x() { return this._x; }, set x(v) { this._x = v; }, build() { this.x += 1; this.x &&= []; return this.x; } }; return o.build();',
      ),
      chain(
        'const o = { n: 2, build() { this.n -= 2; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 3, build() { this.n *= 0; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 4, build() { this.n /= 2; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 5, build() { this.n %= 5; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 2, build() { this.n **= 3; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { this.n <<= 2; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 8, build() { this.n >>= 3; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: -1, build() { this.n >>>= 1; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 6, build() { this.n &= 1; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { this.n |= 2; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 3, build() { this.n ^= 3; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        "const o = { s: '', build() { this.s += 'a'; this.s &&= []; return this.s; } }; return o.build();",
      ),
      chain(
        "const o = { s: 1, build() { this.s += 'a'; this.s &&= []; return this.s; } }; return o.build();",
      ),
      chain(
        'const o = { n: null, build() { this.n += 1; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: true, build() { this.n -= 1; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { build() { this.n += 1; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { this.n /= 0; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1n, build() { this.n += 1n; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { this.n++; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { ++this.n; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { this.n--; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { --this.n; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain('const o = { y: [], build() { this.y ??= fake; return this.y; } }; return o.build();'),
      chain('const o = { y: [], build() { this.y ||= fake; return this.y; } }; return o.build();'),
      chain('const o = { y: 0, build() { this.y &&= fake; return []; } }; return o.build();'),
      chain('const o = { y: 0, build() { this.y ??= fake; return []; } }; return o.build();'),
      chain(
        "const o = { set x(v) { this.y = v; }, build() { this['x'] ??= []; return this.y; } }; return o.build();",
      ),
      chain(
        "const k = 'x'; const o = { set x(v) { this.y = v; }, build() { this[k] ??= []; return this.y; } }; return o.build();",
      ),
      chain(
        'const o = { set [Symbol.iterator](v) { this.y = v; }, build() { this[Symbol.iterator] ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set 0(v) { this.y = v; }, build() { this[0] ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'class C { #n = 0; make() { this.#n++; this.#n &&= []; return this.#n; } } return new C().make();',
      ),
      chain(
        'class C { #x = 1; get x() { return this.#x; } set x(v) { this.#x = v; } make() { this.x += 1; this.x &&= []; return this.x; } } return new C().make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { super.x ??= []; return this.y; } } return new C().make();',
      ),
      chain(
        'class B { _x = 1; get x() { return this._x; } set x(v) { this._x = v; } } class C extends B { make() { super.x += 1; super.x &&= []; return this.x; } } return new C().make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { this.x ??= []; return this.y; } } return new C().make();',
      ),
      chain(
        'class C { n = 0; make() { this.n++; this.n &&= []; return this.n; } } return new C().make();',
      ),
      chain(
        'class C { static n = 0; static make() { this.n++; this.n &&= []; return this.n; } } return C.make();',
      ),
      chain(
        'class C { static _y = []; static set x(v) { this._y = v; } static { this.x ??= []; } static make() { return this._y; } } return C.make();',
      ),
      chain(
        'class C { constructor() { this.x ??= []; } set x(v) { this.y = v; } make() { return this.y; } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.x ??= []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x ??= []; } else { this.x ??= []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { for (const i of [1, 2]) { this.n++; } this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { this.x ??= []; } catch { this.x ??= []; } return this.y; } }; return o.build();',
      ),
      chain(
        'return Object.freeze({ set x(v) {}, build() { this.x ??= []; return []; } }).build();',
      ),
      chain(
        'return Object.seal({ y: undefined, build() { this.y ??= []; return this.y; } }).build();',
      ),
      chain(
        'return Object.preventExtensions({ y: undefined, build() { this.y ??= []; return this.y; } }).build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, async build() { this.x ??= []; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const a = []; const o = { set x(v) { this.y = v; }, build() { this.x ??= a; return this.y; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build(a) { this.x ??= a; return this.y; } }; return o.build.bind(o, []);',
      ),
      chain(
        'const o = { get x() { return null; }, set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, set y(v) { this.z = v; }, build() { this.x ??= []; return this.z; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y ??= v; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { z: [], set x(v) { this.y = v; }, build() { this.x ??= this.z; return this.y; } }; return o.build();',
      ),
      chain('const o = { build() { this.build &&= fake; return []; } }; return o.build();'),
      chain(
        'class C { static name = 0; static make() { this.name++; this.name &&= []; return this.name; } } return C.make();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x += 1; this.y ||= []; return this.y; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { get x() { return null; }, build() { this.x ??= []; return this.x; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return 1; }, build() { this.x += 1; return []; } }; return o.build();',
      ),
      chain('return Object.freeze({ n: 1, build() { this.n++; return []; } }).build();'),
      chain('return Object.seal({ build() { this.y ??= []; return this.y; } }).build();'),
      chain(
        'return Object.preventExtensions({ build() { this.y ??= []; return this.y; } }).build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { this.x ??= []; return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = fake; }, build() { this.x ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { touch(proxy); return null; }, set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return fake; }, set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x ??= fake; return this.y; } }; return o.build();',
      ),
      chain('const o = { n: 1n, build() { this.n += 1; return []; } }; return o.build();'),
      chain('const o = { n: 1n, build() { this.n >>>= 1n; return []; } }; return o.build();'),
      chain('const o = { n: 1n, build() { this.n /= 0n; return []; } }; return o.build();'),
      chain('const o = { n: 2n, build() { this.n **= -1n; return []; } }; return o.build();'),
      chain('const o = { build() { this.__proto__ ??= []; return []; } }; return o.build();'),
      chain('class C { static make() { this.prototype ??= []; return []; } } return C.make();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this[fake] ??= []; return this.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build;',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { this.x ??= []; return this.y; } }; return o.build.bind(fake);',
      ),
      chain('const o = { build: () => { this.x ??= []; return []; } }; return o.build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (fake) { this.x ??= []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of []) { this.x ??= []; } return this.y; } }; return o.build();',
      ),
      chain('const o = { build() { this.build++; return []; } }; return o.build();'),
      chain(
        'const o = { get x() { return 1; }, build() { this.x++; return []; } }; return o.build();',
      ),
      chain(
        'class C { #n = 0; make() { this.#n++; return []; } } const m = new C().make; return m.call({});',
      ),
      extracted(
        'const o = { build(a) { this.n = a; this.n ??= []; return this.n; } }; return o.build.bind(o, fake);',
      ),
      chain('const o = { y: [], build() { this.y &&= fake; return this.y; } }; return o.build();'),
      chain('const o = { y: 0, build() { this.y ||= fake; return this.y; } }; return o.build();'),
      chain(
        'const o = { set x(v) { this.x ??= v; }, build() { this.x ??= []; return []; } }; return o.build();',
      ),
      chain('class C { static make() { this.name += 1; return []; } } return C.make();'),
      chain('class C { static make() { this.length++; return []; } } return C.make();'),
      chain('const o = { n: 1n, build() { this.n <<= 100000n; return []; } }; return o.build();'),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter expressão via this atravessando callback da cadeia', () => {
    // Atribuição simples/composta/update em `this`/`super` como
    // expressão inteira avaliada (return, inicializador, condição
    // if/while/for/do-while, argumento, RHS encadeado, default de
    // parâmetro do método, return de getter/setter): executa na
    // ordem JS (chave, leitura do antigo no composto, RHS,
    // atribuição) e o valor é o da expressão — RHS no simples,
    // antigo no lógico curto-circuitado, calculado no
    // aritmético, novo no prefixo e antigo convertido no sufixo.
    // Getter não roda na atribuição simples, RHS de lógico
    // curto-circuitado não avalia e condição de atribuição com
    // verdade conhecida poda o ramo. Alvo local/desestruturado,
    // update do for (não executado nos caminhos provados),
    // inicializador de campo e `this` de function/arrow local
    // NÃO provam; aninhada em vírgula/ternário/negação/lógico é
    // a matriz setter-aninhado seguinte.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = []; } }; return o.build();',
      ),
      chain(
        "const o = { set x(v) { this.y = v; }, build() { return this['x'] = []; } }; return o.build();",
      ),
      chain(
        "const k = 'x'; const o = { set x(v) { this.y = v; }, build() { return this[k] = []; } }; return o.build();",
      ),
      chain(
        'const o = { set [Symbol.iterator](v) { this.y = v; }, build() { return this[Symbol.iterator] = []; } }; return o.build();',
      ),
      chain(
        'const o = { set 0(v) { this.y = v; }, build() { return this[0] = []; } }; return o.build();',
      ),
      chain(
        'class C { #y = fake; set x(v) { this.#y = v; } make() { const v = this.x = []; return this.#y; } } return new C().make();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { return super.x = []; } } return new C().make();',
      ),
      chain(
        'class C { static _y = fake; static set x(v) { this._y = v; } static make() { const v = this.x = []; return this._y; } } return C.make();',
      ),
      chain(
        'class C { constructor() { const v = this.x = []; } set x(v) { this.y = v; } make() { return this.y; } } return new C().make();',
      ),
      chain(
        'class C { static _y = fake; static set x(v) { this._y = v; } static { const v = this.x = []; } static make() { return this._y; } } return C.make();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x = this.y = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { { this.x = this.y = []; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = this.y = []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this.x ??= []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { this.x = this.y ??= []; return this.y; } }; return o.build();',
      ),
      chain('const o = { y: [], build() { return this.y ??= fake; } }; return o.build();'),
      chain('const o = { y: [], build() { return this.y ||= fake; } }; return o.build();'),
      chain(
        'const o = { y: 0, build() { const v = this.y &&= fake; return []; } }; return o.build();',
      ),
      chain(
        'const o = { y: [], set x(v) { this.z = v; }, build() { return this.y ||= this.x = fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { const v = this.n += 1; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, m: 0, build() { const v = this.n += this.m = 1; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, set x(v) { this.y = v; }, build() { const v = this.x = this.n++; this.y ||= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, set x(v) { this.y = v; }, build() { const v = this.x = ++this.n; this.y &&= []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = ++this.n; this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { const v = this.n--; this.n ||= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = this.x = []; return v; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { let v = this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const a = this.x = [], b = this.y; return b; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const { a = this.x = [] } = {}; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (this.x = []) { return this.y; } return fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { if (this.x = false) { return fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { while (this.x = []) { break; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { while (this.x = false) { return fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (this.x = []; false;) { } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (; this.x = [];) { break; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { do { } while (this.x = false); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (const i of this.x = []) { } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, id(a) { return a; }, build() { return this.id(this.x = []); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { function id(a) { return a; } return id(this.x = []); } }; return o.build();',
      ),
      chain(
        'class B { id(a) { return a; } } class C extends B { set x(v) { this.y = v; } make() { return super.id(this.x = []); } } return new C().make();',
      ),
      chain(
        'const o = { set x(v) { return this.y = v; }, build() { this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return this.y = []; }, build() { return this.x; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build(a = this.x = []) { return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build(a = this.x = fake) { return a; } }; return o.build([]);',
      ),
      chain('return Object.freeze({ set x(v) {}, build() { return this.x = []; } }).build();'),
      chain('return Object.seal({ y: fake, build() { return this.y = []; } }).build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return { y: this.x = [] }.y; } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = []; } }; return o.build.bind(o);',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, async build() { return this.x = []; } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { get x() { touch(proxy); return fake; }, set x(v) { this.y = v; }, build() { return this.x = []; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { get x() { return null; }, build() { return this.x = []; } }; return o.build();',
      ),
      chain('return Object.freeze({ y: fake, build() { return this.y = []; } }).build();'),
      chain('return Object.seal({ build() { return this.y = []; } }).build();'),
      chain('const o = { build() { return this.__proto__ = []; } }; return o.build();'),
      chain('class C { static make() { return this.prototype = []; } } return C.make();'),
      chain('class C { static make() { return this.name = []; } } return C.make();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this[fake] = []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return this.x = []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = fake; }, build() { const v = this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { touch(proxy); return null; }, set x(v) { this.y = v; }, build() { return this.x ??= []; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return fake; }, set x(v) { this.y = v; }, build() { return this.x ??= []; } }; return o.build();',
      ),
      chain('const o = { y: [], build() { return this.y &&= fake; } }; return o.build();'),
      chain(
        'const o = { n: 1n, build() { const v = this.n += 1; return []; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return 1; }, build() { const v = this.x++; return []; } }; return o.build();',
      ),
      chain('return Object.freeze({ n: 1, build() { const v = this.n++; return []; } }).build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = this.y = fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return this.x = this.y = []; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return null; }, build() { if (this.x = []) { return []; } return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, id(a) { return a; }, build() { return this.id(this.x = fake); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build(a = this.x = fake) { return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { y: [], build() { function g(a = this.x = []) { return a; } return g(); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const f = () => this.x = []; return f(); } }; return o.build();',
      ),
      chain(
        'class C { y = (this.x = []); set x(v) { this.z = v; } make() { return this.y; } } return new C().make();',
      ),
      chain(
        'class C { static y = (this.x = []); static set x(v) { this.z = v; } static make() { return this.y; } } return C.make();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = []; } }; return o.build;',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { return this.x = []; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { let v; v = this.x = []; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return [this.x = []]; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { for (; false; this.x = []) { } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { do { } while (this.x = []); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { throw this.x = []; } catch { return this.y; } } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter aninhado via this atravessando callback da cadeia', () => {
    // Atribuição simples/composta/update em `this`/`super`
    // aninhada em vírgula, ternário, lógico (&&/||/??), unário
    // (!/~/−/+/typeof/void), elemento de array e await: avalia
    // na ordem JS com curto-circuito real — ramo/operando não
    // tomado não avalia (fake/setter com efeito nele não
    // reprova), condição/operando de verdade desconhecida não
    // prova e o valor é o da expressão envolvente. Membro
    // sobre a atribuição, delete, throw com atribuição e alvo
    // local/desestruturado NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = [], this.y); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, set z(v) { this.w = v; }, build() { return (this.x = [], this.z = [], this.y); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = (this.x = [], this.y); return v; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (0, this.x = [], this.y); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return ((this.x = []), (this.y)); } }; return o.build();',
      ),
      chain(
        'class B { set x(v) { this.y = v; } } class C extends B { make() { return (super.x = [], this.y); } } return new C().make();',
      ),
      chain(
        'class C { #y = fake; set x(v) { this.#y = v; } make() { return (this.x = [], this.#y); } } return new C().make();',
      ),
      chain(
        'class C { static _y = fake; static set x(v) { this._y = v; } static make() { return (this.x = [], this._y); } } return C.make();',
      ),
      chain(
        'const o = { n: 0, build() { return (++this.n, this.n &&= [], this.n); } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { return (this.n += 1, this.n &&= [], this.n); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = false) ? fake : this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return true ? (this.x = [], this.y) : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return false ? (this.x = fake) : []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return false ? fake : (this.x = [], this.y); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = (this.x = []) ? this.y : fake; return v; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) ? (this.y ? this.y : fake) : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if (!(this.x = [])) { return fake; } return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return !(this.x = false) ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = !(this.x = []); return v ? fake : this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = typeof (this.x = []); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = void (this.x = []); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = -(this.n = 1); this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = ~(this.n = 1); this.n &&= []; return this.n; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { const v = +(this.s = "1"); this.s &&= []; return this.s; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) && this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = false) || this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = null) ?? this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = null ?? (this.x = []); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) ?? fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = true || (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = false && (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = [] ?? (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { y: [], set x(v) { touch(proxy); }, build() { return this.y || (this.x = fake); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return true && (this.x = []) && this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return false || (this.x = false) || this.y; } }; return o.build();',
      ),
      chain('const o = { build() { return (this.y ??= []) && this.y; } }; return o.build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = [this.x = []]; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = [0, this.x = []]; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = { a: (this.x = [], this.y) }; return v.a; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, id(a) { return a; }, build() { return this.id((this.x = [], this.y)); } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, async build() { return (await (this.x = []), this.y); } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { get x() { touch(proxy); return fake; }, set x(v) { this.y = v; }, build() { return (this.x = [], this.y); } }; return o.build();',
      ),
      chain(
        'return Object.freeze({ set x(v) {}, build() { return (this.x = [], []); } }).build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { if ((this.x = [], this.y)) { return this.y; } return fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { do { } while (!(this.x = [])); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { while (!(this.x = false)) { break; } return this.y; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = [], fake); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return (this.x = [], []); } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return null; }, build() { return (this.x = [], []); } }; return o.build();',
      ),
      chain('return Object.freeze({ y: fake, build() { return (this.y = [], []); } }).build();'),
      chain('const o = { build() { return (this.__proto__ = [], []); } }; return o.build();'),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this[fake] = [], []); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = fake, this.y); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return fake ? this.y : this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) ? fake : this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return true ? (this.x = fake, this.y) : []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return !(this.x = []); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = typeof (this.x = fake); return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = void (this.x = []); return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) && fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = false) || fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return fake && this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = null ?? (this.x = []); return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { const v = [this.x = fake]; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { const v = [this.x = []]; return []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = { a: [] }).a; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { let v; return (v = this.x = [], v); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (delete this.x, []); } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { try { throw (this.x = [], this.y); } catch { return this.y; } } }; return o.build();',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = [], this.y); } }; return o.build;',
      ),
      extracted(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = [], this.y); } }; return o.build.bind(fake);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter binário via this atravessando callback da cadeia', () => {
    // Atribuição simples/composta/update em `this`/`super`
    // como operando binário parentizado: operandos avaliam na
    // ordem JS (esquerda antes da direita, leitura do campo já
    // mutado à direita e valor antigo à esquerda), precedência
    // e associatividade reais (`**` à direita, comparação em
    // cadeia coagindo boolean) e resultado primitivo calculado
    // (aritmético/bitwise/shift, concat, comparação e igualdade
    // com coerção JS, bigint só com bigint). Identidade de objeto, `instanceof` desconhecido,
    // membro sobre a atribuição, delete, throw com atribuição
    // e alvo local NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { n: 0, build() { return (this.n += 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = (this.n += 1) + 1; return v === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 1 + (this.n = 2) * 3 === 7 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (1 + (this.n = 2)) * 3 === 9 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 2) ** 3 === 8 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 2 ** (this.n = 2) ** 2 === 16 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) << 33 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 8 >> (this.n = 2) === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return -1 >>> (this.n = 0) === 4294967295 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return ((this.n = 6) & 3) === 2 && ((this.n | 8) === 14) && ((this.n ^ 5) === 3) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 4294967296) | 0 === 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "a") + "b" === "ab" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return 1 + (this.s = "2") === "12" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "5") - 2 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "a") + `b` === "ab" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0n, build() { return (this.n = 1n) + 2n === 3n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 1n < (this.n = 2) && 1n == this.n - 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { return (this.n++) + 1 === 2 && this.n === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { return (++this.n) + 1 === 3 && this.n === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = 1) + 1 === 2 ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'class B { set x(v) { this.y = []; } } class C extends B { make() { return (super.x = 1) + 1 === 2 ? this.y : fake; } } return new C().make();',
      ),
      chain(
        'class C { #y = fake; set x(v) { this.#y = []; } make() { return (this.x = 1) + 1 === 2 ? this.#y : fake; } } return new C().make();',
      ),
      chain(
        'class C { static _y = fake; static set x(v) { this._y = []; } static make() { return (this.x = 1) + 1 === 2 ? this._y : fake; } } return C.make();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, set z(v) { this.w = []; }, build() { return (this.x = 1) + (this.z = 2) === 3 ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 2) + this.n === 4 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { return this.n + (this.n = 2) === 3 && this.n === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, get y() { return 1; }, build() { return (this.n = 1) + this.y === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, get x() { return 1; }, set x(v) { this.y = []; }, build() { return (this.x += 1) + 1 === 3 ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) < 2 < 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 3 > (this.n = 2) > 1 ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = null) == undefined ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = null) === undefined ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = NaN) !== this.n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "a") < "b" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return "10" > (this.n = 9) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = true) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 1, build() { return (this.x = null) + 1 === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) / 0 === Infinity ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = [(this.n = 1) + 1]; return v[0] === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { const v = { a: (this.n = 1) + 1 }; return v.a === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, id(a) { return a; }, build() { return this.id((this.n = 1) + 1) === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { if ((this.n = 1) + 1 === 2) { return []; } return fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return ((this.n = 1) + 1 === 2) && []; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return !((this.n = 1) + 1 === 2) ? fake : []; } }; return o.build();',
      ),
      chain('const o = { n: 0, build() { return ((this.n = 1) + 1, []); } }; return o.build();'),
      chain(
        'const o = { n: 1, build() { return this.n + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = 1, this.x + 1 === 2) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, set x(v) { this.y = []; }, build() { this.x = (this.n = 1) + 1; return this.y; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { this.n += 1 + 1; return this.n === 3 ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { n: 0, async build() { return (await (this.n = 1)) + 1 === 2 ? [] : fake; } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) as number + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return ((this.n = 1) satisfies number) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1)! + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return <number>(this.n = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) /* + fake */ + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "x") < 1n ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "x") == 1n ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = true) == "1" ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain('const o = { n: 0, build() { return fake + (this.n = 1); } }; return o.build();'),
      chain('const o = { n: 0, build() { return (this.n = 1) + fake; } }; return o.build();'),
      chain(
        'const o = { set x(v) { touch(proxy); }, build() { return (this.x = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return 0; }, build() { return (this.x = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'return Object.freeze({ n: 0, build() { return (this.n = 1) + 1 === 2 ? [] : fake; } }).build();',
      ),
      chain(
        'const o = { build() { return (this.__proto__ = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this[fake] = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = fake) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (this.n = 1) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 1 + (this.n = 2) * 3 === 9 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return 2 ** (this.n = 2) ** 2 === 256 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { s: "", build() { return (this.s = "a") + "b" === "ba" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0n, build() { return (this.n = 1n) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0n, build() { return (this.n = 1n) >>> 0n === 1n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0n, build() { return (this.n = 1n) / 0n === 1n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0n, build() { return (this.n = 2n) ** -1n === 1n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = "y" in (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = (this.x = []) instanceof fake; return []; } }; return o.build();',
      ),
      chain('const o = { n: 0, build() { return 1 + this.n = 2; } }; return o.build();'),
      chain(
        'const o = { n: 0, build() { return -(this.n = 2) ** 2 === -4 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { build() { let v = 0; return (v = 1) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, build() { return (delete this.n) === true ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, set x(v) { this.y = []; }, build() { try { throw (this.x = 1) + 1; } catch { return this.y; } } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, y: fake, build() { return (this.n = 1) + this.y === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 0, get y() { touch(proxy); return 1; }, build() { return (this.n = 1) + this.y === 2 ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { n: 0, build() { return (this.n = 1) + 1 === 2 ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { n: 0, build() { return (this.n = 1) + 1 === 2 ? [] : fake; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { n: 0, build() { const v = `${this.n = 1}` + ""; return []; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter conversão via this atravessando callback da cadeia', () => {
    // Atribuição simples/composta/update em `this`/`super` cujo
    // valor (ou o outro operando) é array/objeto literal puro:
    // ToPrimitive com hint real do operador (default no `+` e na
    // igualdade frouxa, number no restante aritmético/relacional
    // e no unário), join recursivo de array (null/undefined/
    // buraco vazios, objeto plain "[object Object]"), objeto
    // plain, e método próprio puro valueOf/toString/
    // Symbol.toPrimitive (ordem por hint, retorno objeto cai
    // para o próximo, null/undefined/setter-only ausente).
    // Identidade de objeto, `instanceof` desconhecido, membro
    // sobre a atribuição, template, instância e conversão que lança
    // (método não chamável/com efeito, retorno objeto nos dois,
    // bigint misturado) NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: 0, build() { return (this.x = []) + 1 === "1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1, 2]) + "" === "1,2" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) + [2] === "12" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) + [] === "" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [null, undefined,,]) + 1 === ",,1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [[1, [2, 3]], 4]) + "" === "1,2,3,4" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [{}]) + "" === "[object Object]" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { a: [] }) + 1 === "[object Object]1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [true, null, 1n, "x"]) + "" === "true,,1,x" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1n]) + 1 === "11" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [2]) * [3] === 6 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = ["2"]) - "1" === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) ** 0 === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [2]) << 1 === 4 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ((this.x = {}) | 0) === 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1n]) - 0 === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) == 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [0]) == false ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) == true ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) != 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = {}) == "[object Object]" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) == 1n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === "" ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) !== 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [10]) < [9] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [10]) < 9 ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = ["a"]) < "b" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [2]) <= 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = {}) < 1 ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) < 2n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = ["x"]) < 1n ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return +(this.x = []) === 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return +(this.x = [1]) === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return -(this.x = ["2"]) === -2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ~(this.x = []) === -1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [1], build() { this.x += 1; return this.x === "11" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [2], build() { this.x *= 3; return this.x === 6 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { n: 1, build() { this.n += [2]; return this.n === "12" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { this.x++; return this.x === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [1], build() { return this.x++ === 1 && this.x === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: ["2"], build() { return ++this.x === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { toString() { return "x"; } }) + 1 === "x1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return {}; }, toString() { return "y"; } }) + 1 === "y1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [{ toString() { return "s"; }, valueOf() { return 2; } }]) + "" === "s" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { toString() { return "s"; }, valueOf() { return 2; } }) + "" === "2" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { [Symbol.toPrimitive](h) { return h; } }) + "" === "default" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { [Symbol.toPrimitive](h) { return h === "number" ? 3 : "s"; } }) - 0 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf: () => 2 }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { ["valueOf"]() { return 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return 1; }, valueOf() { return 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { get valueOf() { return () => 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { set valueOf(v) {}, toString() { return "s"; } }) + "" === "s" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf: null, toString() { return "s"; } }) + "" === "s" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return 1n; } }) + 1n === 2n ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, build() { return (this.x = [1]) + 1 === "11" ? this.y : fake; } }; return o.build();',
      ),
      chain(
        'class B { set x(v) { this.y = []; } } class C extends B { make() { return (super.x = [1]) + 1 === "11" ? this.y : fake; } } return new C().make();',
      ),
      extracted(
        'const o = { x: 0, async build() { return (await (this.x = [1])) + 1 === "11" ? [] : fake; } }; return o.build.bind(o);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: 0, build() { return (this.x = [fake]) + 1 === "1" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: fake, build() { return (this.x = [this.y]) + "" === "" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [() => 1]) + "" === "" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = [1]) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) == "" ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { touch(proxy); return 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return fake; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: [], build() { return (this.x = { valueOf() { return this.y; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf: 1 }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { [Symbol.toPrimitive]: 1 }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { get valueOf() { touch(proxy); return () => 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { __proto__: { valueOf() { return 2; } } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { ...fake }) + "" === "[object Object]" ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return {}; }, toString() { return []; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { [Symbol.toPrimitive]() { return {}; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf() { return 1n; } }) + 1 === 2 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { async valueOf() { return 2; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { valueOf(a) { return a; } }) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'class C { valueOf() { return 2; } } const o = { x: 0, build() { return (this.x = new C()) + 1 === 3 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = "y" in (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = (this.x = []) instanceof fake; return []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = `${this.x = []}` + ""; return []; } }; return o.build();',
      ),
      extracted(
        'const o = { x: 0, build() { return (this.x = [1]) + 1 === "11" ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: 0, build() { return (this.x = [1]) + 1 === "11" ? [] : fake; } }; return o.build.bind(fake);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter identidade via this atravessando callback da cadeia', () => {
    // Identidade objeto×objeto (`===`/`!==`/`==`/`!=`, sem
    // conversão): mesma leitura de campo dado (sem getter),
    // atribuição × leitura posterior do campo gravado (setter
    // que guarda no campo lido decide pelo snapshot), mesmo
    // binding local, RHS binding/campo e literal fresco distinto
    // de qualquer objeto preexistente/outro fresco. Alias
    // campo×campo/binding×binding distintos, getter (retorno
    // novo ou o próprio objeto), membro sobre a atribuição,
    // `instanceof` desconhecido e template NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: [], build() { return this.x === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = {}) !== [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === [] ? fake : []; } }; return o.build();',
      ),
      chain('const o = { x: 0, build() { return [] === [] ? fake : []; } }; return o.build();'),
      chain(
        'const o = { x: 0, build() { const v = []; return (this.x = v) === v ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = {}; this.y = 1; return v === v ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) == this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) != [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return this.x != this.x ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = v; }, build() { return (this.x = []) === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: [], build() { return (this.x = this.y) === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { return (this.x = []) === (this.y = this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { const v = []; return (this.x = v) === (this.y = v) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { return (this.x = []) === (this.y = []) ? fake : []; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return (this.x = []) === this['x'] ? [] : fake; } }; return o.build();",
      ),
      chain(
        'class B {} class C extends B { make() { return (super.x = []) === this.x ? [] : fake; } } return new C().make();',
      ),
      chain(
        'const o = { x: [], build() { return (this.x ??= {}) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: null, build() { return (this.x ??= []) === this.x ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { x: 0, async build() { return (await (this.x = [])) === this.x ? [] : fake; } }; return o.build.bind(o);',
      ),
      chain(
        'const o = { x: 0, y: [], build() { return (this.x = []) !== this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; return [] !== v ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return [] !== this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; return v !== [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return this.x == this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { a: [] }) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'class C { #x = []; make() { return this.#x === this.#x ? [] : fake; } } return new C().make();',
      ),
      chain(
        'class C { static x = []; static make() { return this.x === this.x ? [] : fake; } } return C.make();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { return (this.y = (this.x = [])) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; return (this.x = v) !== [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, z: [], build() { return (this.x = []) === (this.y = this.z) ? fake : []; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: [], y: [], build() { return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; const w = []; return (this.x = v) === w ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { return this.x === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) {}, get x() { return []; }, build() { return (this.x = []) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { set x(v) { this.y = []; }, get x() { return this.y; }, build() { return (this.x = []) === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, get y() { return this.x; }, build() { return (this.x = []) === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) === fake ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return this.x === fake ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) == [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = { a: [] }).a === this.x.a ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = "y" in (this.x = fake); return []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = (this.x = []) instanceof fake; return []; } }; return o.build();',
      ),
      extracted(
        'const o = { x: 0, build() { return (this.x = []) === this.x ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: 0, build() { return (this.x = []) === this.x ? [] : fake; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { y: [], set x(v) { this.y = []; }, build() { return (this.x = this.y) === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = NaN; this.y = 1; return v === v ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return this.x === [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = `${this.x = []}` + ""; return []; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], get y() { return []; }, build() { return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const v = []; return (this.x ??= v) === v ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter alias via this atravessando callback da cadeia', () => {
    // Alias entre nomes distintos provado pela origem registrada:
    // declaração a partir de binding/campo dado, atribuição de
    // campo a partir de binding/campo e cadeia de aliases. A
    // origem muda a cada reatribuição do campo, então alias
    // anterior à troca, getter, setter que guarda outro objeto,
    // método que troca o campo e literais distintos de mesmo
    // texto NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: 0, build() { const v = []; const w = v; return v === w ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; const w = v; return (this.x = v) === w ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { const v = []; this.y = v; return v === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { const v = []; const w = v; this.y = w; return v === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; const w = this.y; return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const a = []; const b = a; const c = b; return a === c ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; const w = v; return v !== w ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; return this.x == this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; this.x = w; return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; this.x = this.y; return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build(v) { const w = v; return v === w ? [] : fake; } }; return o.build([]);',
      ),
      chain(
        'const o = { x: [], y: 0, build() { { this.y = this.x; } return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: 0, build() { const v = []; const w = []; return v === w ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; this.x = []; return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; this.x = []; return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; this.y = []; return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, y: 0, build() { const v = []; this.y = v; this.y = []; return v === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { const w = this.x; return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], z: 0, set y(v) { this.z = []; }, get y() { return this.z; }, build() { this.y = this.x; return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], mutate() { this.x = []; }, build() { const w = this.x; this.mutate(); return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: [], build() { return this.x === this.y ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { x: [], y: 0, build() { this.y = this.x; return this.x === this.y ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: [], y: 0, build() { this.y = this.x; return this.x === this.y ? [] : fake; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; try { this.x = []; } catch {} return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; { this.x = []; } return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], mutate() { this.x = []; return 1; }, build() { const w = this.x; this.mutate(); return w === this.x ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { z: 0, set y(q) { this.z = q; }, get y() { return this.z; }, build() { const q = []; const v = []; this.y = v; return q === this.y ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter objectis via this atravessando callback da cadeia', () => {
    // `Object.is` é SameValue: identidade objeto×objeto como
    // `===` (mesma leitura/alias/atribuição×leitura, fresco
    // distinto), primitivo×primitivo com NaN igual a NaN e
    // +0 distinto de -0, objeto×primitivo sempre falso.
    // Getter, alias anterior à troca, `Object` sombreado,
    // spread e extraído solto/bind fake NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: [], build() { return Object.is(this.x, this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(this.x = [], this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is([], []) ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; return Object.is(this.x, this.y) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; const w = v; return Object.is(v, w) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: NaN, build() { return Object.is(this.x, NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = NaN; return Object.is(v, v) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(0, -0) ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: -0, build() { return Object.is(this.x, -0) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(this.x = NaN, this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return Object.is(this.x, null) ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is("a", "a") ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(1n, 1) ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return globalThis.Object.is(NaN, NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(undefined) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return !Object.is([], []) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return Object.is(this.x, this.x) === true ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: [], y: [], build() { return Object.is(this.x, this.y) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { return Object.is(this.x, this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; this.x = []; return Object.is(w, this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const Object = fake; return Object.is([], []) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(...[NaN, NaN]) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(this.x = [], fake) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Object.is(0, -0) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: NaN, build() { return Object.is(this.x, this.x) ? fake : []; } }; return o.build();',
      ),
      extracted(
        'const o = { x: [], build() { return Object.is(this.x, this.x) ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: [], build() { return Object.is(this.x, this.x) ? [] : fake; } }; return o.build.bind(fake);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter samevaluezero via this atravessando callback da cadeia', () => {
    // `includes`/`Set.has`/`Map.has` usam SameValueZero (NaN
    // casa, +0 casa -0); `indexOf` usa igualdade estrita (NaN
    // nunca casa). Identidade objeto×objeto como `===`
    // (mesma leitura/alias/atribuição×leitura, fresco
    // distinto), buraco é `undefined` no includes e pulado no
    // indexOf, fromIndex normaliza como JS. Getter, alias
    // anterior à troca, Set/Map sombreado, spread, método
    // customizado e extraído solto/bind fake NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: 0, build() { return [NaN].includes(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [0].includes(-0) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return [this.x].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [this.x = []].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], y: 0, build() { this.y = this.x; return [this.y].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const v = []; const w = v; return [w].includes(v) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: NaN, build() { return [this.x].includes(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [,].includes(undefined) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [1, NaN].includes(NaN, 1) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [NaN, 1].includes(1, -1) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [NaN].indexOf(NaN) === -1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return [0, this.x].indexOf(this.x) === 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [0].indexOf(-0) === 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [,].indexOf(undefined) === -1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return new Set([NaN]).has(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return new Set([this.x]).has(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return new Set([0]).has(-0) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return new Map([[NaN, 1]]).has(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return new Map([[this.x, 1]]).has(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const s = new Set([NaN]); return s.has(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const a = [NaN, 0]; return a.includes(-0) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [[]].includes([]) ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return !new Set().has(undefined) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [NaN], build() { return this.x.includes(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return new globalThis.Set([NaN]).has(NaN) ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: [], y: [], build() { return [this.y].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { get x() { return []; }, build() { return [this.x].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { const w = this.x; this.x = []; return [w].includes(this.x) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [NaN].includes(NaN, 1) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [NaN].indexOf(NaN) === 0 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const Set = fake; return new Set([NaN]).has(NaN) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [NaN].includes(...[NaN]) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return new Set([fake]).has(fake) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return new Map([[this.x, 1]]).has([]) ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: [], build() { return [this.x].includes(this.x = []) ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { x: [], build() { return [this.x].includes(this.x) ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: [], build() { return [this.x].includes(this.x) ? [] : fake; } }; return o.build.bind(fake);',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter in-instanceof via this atravessando callback da cadeia', () => {
    // `in` decide chave primitiva convertida (número/boolean
    // viram string) contra próprias + herdadas conhecidas de
    // literal array/objeto, instância/classe local e método;
    // buraco de array não é índice, `__proto__: null` corta a
    // herança e `#x` privado não é chave string. `instanceof`
    // decide primitivo (falso), literal/instância/método contra
    // builtin não sombreado e instância contra classe local e
    // sua heritage. Spread/computada desconhecida, RHS
    // desconhecido/não chamável, builtin sombreado, hasInstance
    // customizado e extraído solto/bind fake NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        "const o = { x: 0, build() { return 'y' in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { x: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'toString' in { x: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'toString' in { __proto__: null } ? fake : []; } }; return o.build();",
      ),
      chain('const o = { x: 0, build() { return 1 in { 1: 2 } ? [] : fake; } }; return o.build();'),
      chain(
        'const o = { x: 0, build() { return true in { true: 2 } ? [] : fake; } }; return o.build();',
      ),
      chain('const o = { x: 0, build() { return 0 in [10, 20] ? [] : fake; } }; return o.build();'),
      chain('const o = { x: 0, build() { return 0 in [, 20] ? fake : []; } }; return o.build();'),
      chain(
        "const o = { x: 0, build() { return 'length' in [] ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'includes' in [] ? [] : fake; } }; return o.build();",
      ),
      chain("const o = { x: 1, build() { return 'x' in this ? [] : fake; } }; return o.build();"),
      chain(
        "const o = { x: 1, build() { return 'build' in this ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return (this.x = 'y') in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: { y: 1 }, build() { return 'y' in this.x ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { const v = { y: 1 }; return 'y' in v ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C { y = 1; m() { return []; } } const c = new C(); return 'y' in c ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C { y = 1; m() { return []; } } const c = new C(); return 'm' in c ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C { y = 1; } const c = new C(); return 'z' in c ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class B { b = 1; } class C extends B {} const c = new C(); return 'b' in c ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C { static s = 1; } return 's' in C ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C {} return 'prototype' in C ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return [] instanceof Array ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [] instanceof Object ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({}) instanceof Array ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return 1 instanceof Number ? fake : []; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return 's' instanceof String ? fake : []; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { class C {} const c = new C(); return c instanceof C ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class B {} class C extends B {} const c = new C(); return c instanceof B ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class B {} class C {} const c = new C(); return c instanceof B ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C {} const c = new C(); return c instanceof Object ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return this.build instanceof Function ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C {} return C instanceof Function ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = []) instanceof Array ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [] instanceof globalThis.Array ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        "const o = { x: 0, build() { return 'y' in { x: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain("const o = { x: 0, build() { return 'x' in fake ? [] : fake; } }; return o.build();"),
      chain("const o = { x: 0, build() { return 'x' in 1 ? [] : fake; } }; return o.build();"),
      chain(
        "const o = { x: 0, build() { return 'y' in { ...fake } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { [fake]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'toString' in { __proto__: null } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: { y: 1 }, build() { this.x = {}; return 'y' in this.x ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { const Array = fake; return [] instanceof Array ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [] instanceof {} ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [] instanceof fake ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C { static [Symbol.hasInstance]() { return false; } } const c = new C(); return c instanceof C ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class B {} class C {} const c = new C(); return c instanceof B ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { class C { #y = 1; m() { return '#y' in this ? [] : fake; } } const c = new C(); return c.m(); } }; return o.build();",
      ),
      extracted("const o = { x: 1, build() { return 'x' in this ? [] : fake; } }; return o.build;"),
      extracted(
        "const o = { x: 1, build() { return 'x' in this ? [] : fake; } }; return o.build.bind(fake);",
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter in-chave-symbol via this atravessando callback da cadeia', () => {
    // `in` com chave Symbol: well-known decide próprias +
    // herdadas conhecidas (array tem iterator/unscopables,
    // função/classe tem hasInstance), `Symbol.for` decide pela
    // descrição registrada e `Symbol()` só pela identidade do
    // binding/campo que guarda o mesmo símbolo (criação nova é
    // distinta, mesmo com a mesma descrição). Spread/computada
    // desconhecida, `Symbol` sombreado, heritage desconhecida
    // e extraído solto/bind fake NÃO provam ausência.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.unscopables in [,] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in {} ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.toStringTag in [] ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { [Symbol.iterator]: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.toPrimitive in { [Symbol.iterator]: 1 } ? fake : []; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return Symbol.for('k') in { [Symbol.for('k')]: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return Symbol.for('k') in { [Symbol.for('j')]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { const s = Symbol('k'); return s in { [s]: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { const s = Symbol('k'); const t = Symbol('k'); return s in { [t]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return Symbol('k') in { [Symbol('k')]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { const s = Symbol.iterator; return s in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return (this.x = Symbol.iterator) in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { ...{ [Symbol.iterator]: 1 } } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { __proto__: [] } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { __proto__: null, [Symbol.iterator]: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C { [Symbol.iterator]() { return []; } } const c = new C(); return Symbol.iterator in c ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C {} const c = new C(); return Symbol.iterator in c ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class B { [Symbol.iterator]() { return []; } } class C extends B {} const c = new C(); return Symbol.iterator in c ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C { static [Symbol.iterator] = 1; } return Symbol.iterator in C ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C {} return Symbol.hasInstance in C ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.hasInstance in this.build ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { class C {} return Symbol.iterator in C ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return globalThis.Symbol.iterator in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { this[Symbol.iterator] = 1; return Symbol.iterator in this ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return Symbol.for('Symbol.iterator') in [] ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return Symbol.iterator in { [Symbol.for('Symbol.iterator')]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return Symbol.iterator; } }) in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const src = { [Symbol.iterator]: 1 }; return Symbol.iterator in { ...src } ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { const s = Symbol.for('k'); return s in { [Symbol.for('k')]: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { class B { static [Symbol.iterator] = 1; } class C extends B {} return Symbol.iterator in C ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in fake ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in 1 ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { ...fake } ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in { [fake]: 1 } ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { const Symbol = fake; return Symbol.iterator in [] ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return Symbol.for('k') in { ...fake } ? fake : []; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { class C extends fake {} const c = new C(); return Symbol.iterator in c ? fake : []; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.iterator in {} ? [] : fake; } }; return o.build();',
      ),
      extracted(
        'const o = { x: 0, build() { return Symbol.hasInstance in this ? [] : fake; } }; return o.build;',
      ),
      extracted(
        'const o = { x: 0, build() { return Symbol.hasInstance in this ? [] : fake; } }; return o.build.bind(fake);',
      ),
      chain(
        'const o = { x: 0, build() { class C { static a = (this[Symbol.iterator] = 1); } return Symbol.iterator in C ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return Symbol.foo in { undefined: 1 } ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter in-chave-toprimitive via this atravessando callback da cadeia', () => {
    // `in` com chave objeto: ToPropertyKey chama ToPrimitive
    // com hint string — Symbol.toPrimitive puro decide pelo
    // primitivo devolvido (número/bigint/boolean/null viram
    // string), sem ele OrdinaryToPrimitive tenta toString e
    // depois valueOf (valueOf sozinho NÃO decide: toString
    // herdado "[object Object]" vence), array converte pelo
    // join e objeto plain por "[object Object]". Conversão
    // que lança (retorno objeto, método não chamável, efeito)
    // e chave desconhecida NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    const extracted = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then((m) => m()).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        "const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 'z'; } }) in { y: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ [Symbol.toPrimitive](h) { return h === 'string' ? 'y' : 'z'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 1; } }) in [10, 20] ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 1n; } }) in { 1: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return true; } }) in { true: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return null; } }) in { null: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return undefined; } }) in { undefined: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return ({ toString() { return 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ valueOf() { return 'y'; } }) in { y: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ valueOf() { return 'y'; } }) in { '[object Object]': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ toString() { return {}; }, valueOf() { return 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return (['y']) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ([1, 2]) in { '1,2': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return {} in { '[object Object]': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { const k = { toString() { return 'y'; } }; return k in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { this.x = { toString() { return 'y'; } }; return this.x in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return (this.x = { [Symbol.toPrimitive]() { return 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { [{ toString() { return 'y'; } }]: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'z' in { [{ toString() { return 'y'; } }]: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { class C { [{ toString() { return 'y'; } }]() { return 1; } } const c = new C(); return 'y' in c ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 'length'; } }) in [] ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ toString() { return 'y'; }, [Symbol.toPrimitive]() { return 'z'; } }) in { z: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ get [Symbol.toPrimitive]() { return () => 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return {}; } }) in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]: 1 }) in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return ({ toString() { touch(this); return 'y'; } }) in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return fake in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return ({ toString() { return 'y'; } }) in { y: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return 'y'; } }) in { ...fake } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { [{ toString() { touch(this); return 'y'; } }]: 1 } ? fake : []; } }; return o.build();",
      ),
      extracted(
        "const o = { x: 0, build() { return ({ toString() { return 'y'; } }) in this ? [] : fake; } }; return o.build;",
      ),
      extracted(
        "const o = { x: 0, build() { return ({ toString() { return 'y'; } }) in this ? [] : fake; } }; return o.build.bind(fake);",
      ),
      chain(
        'const o = { x: 0, build() { return ({ toString: fake }) in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ({ [Symbol.toPrimitive]() { return fake; } }) in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return ([fake]) in { y: 1 } ? fake : []; } }; return o.build();',
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { [{ toString() { return 'y'; } }]: 1 } ? fake : []; } }; return o.build();",
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('aceita setter in-array-sem-parenteses via this atravessando callback da cadeia', () => {
    // Chave array literal sem parênteses no início da expressão
    // (return/inicializador/ternário): ToPropertyKey converte pelo
    // join (null/undefined viram '', aninhado achata pelo join
    // recursivo). Elemento desconhecido/efeito e RHS desconhecido
    // NÃO provam.
    const modules: Record<string, string> = {
      './g.js':
        "import { noteVectorSupportLost } from './vector-support.js';\n" +
        'export const guards = {\n' +
        '  guard(err: unknown): void { noteVectorSupportLost(err); },\n' +
        '  log(err: unknown): void { console.error(err); },\n};\n',
    };
    const resolve = (specifier: string): { id: string; source: string } | null => {
      const source = modules[specifier];
      return source === undefined ? null : { id: specifier, source };
    };
    const sql = 'try { await tx.$queryRaw`SELECT ${e}::vector`; } catch (err) { ';
    const imp =
      "import { guards } from './g.js';\n" +
      'declare const fake: any;\ndeclare const touch: (o: object) => void;\n' +
      'const copy = { ...guards };\nconst proxy = new Proxy(copy, {});\n';
    const use = (expr: string): string =>
      `const p = new Proxy(guards, ${expr});\n${sql}p.guard(err); }`;
    const hx = (make: string, expr: string): string =>
      `const make = async () => ${make};\nconst hx = ${expr};\n${use('hx')}`;
    const chain = (body: string): string =>
      hx('[{}]', `await make().then(() => { ${body} }).then(([h = {}]) => h)`);
    for (const body of [
      chain(
        "const o = { x: 0, build() { return ['y'] in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ['z'] in { y: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return [1, 2] in { '1,2': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return [] in { '': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return [null] in { '': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return [undefined] in { '': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return [['y']] in { y: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return ['y', 'z'] in { 'y,z': 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { const r = ['y'] in { y: 1 }; return r ? [] : fake; } }; return o.build();",
      ),
      chain(
        "const o = { x: 0, build() { return 'y' in { [['y']]: 1 } ? [] : fake; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return [true] in { true: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [1n] in { 1: 1 } ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).toEqual([]);
    }
    for (const body of [
      chain(
        'const o = { x: 0, build() { return [fake] in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain("const o = { x: 0, build() { return ['y'] in fake ? [] : fake; } }; return o.build();"),
      chain(
        "const o = { x: 0, build() { return ['y'] in { y: 1 } ? fake : []; } }; return o.build();",
      ),
      chain(
        'const o = { x: 0, build() { return [...fake] in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
      chain(
        'const o = { x: 0, build() { return [touch(this)] in { y: 1 } ? [] : fake; } }; return o.build();',
      ),
    ]) {
      const source = imp + body;
      expect(findUnguardedVectorSql(source, resolve), source).not.toEqual([]);
    }
  });

  it('varredura real de src/: todo SQL vetorial está fiado', () => {
    const srcRoot = join(__dirname, '../../..');
    const offenders: string[] = [];
    const consumers: string[] = [];
    const sources = new Map<string, string>();
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== '__tests__' && entry.name !== 'node_modules') walk(path);
        } else if (/\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          sources.set(relative(srcRoot, path), readFileSync(path, 'utf8'));
        }
      }
    };
    walk(srcRoot);
    // Resolver relativo + todos os alias de tsconfig `paths` e package.json
    // `imports` mapeados para dentro de src/ (hoje só `@/*`; alias novo além
    // dele entra sem tocar o gate), para provar wrapper em outro arquivo da
    // varredura real, inclusive via barrel (specifier .js -> .ts; diretório,
    // index). Bare specifier sem alias mapeado segue sem prova.
    const repoRoot = join(srcRoot, '..');
    const aliases: Record<string, string[]> = {};
    const collectAliases = (raw: string, section: string): void => {
      const block = raw.match(new RegExp(`"${section}"\\s*:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`))?.[1];
      if (!block) return;
      for (const entry of block.matchAll(/"([^"]+)"\s*:\s*(\[[^\]]*\]|"[^"]+")/g)) {
        const targets = [...entry[2].matchAll(/"([^"]+)"/g)]
          .map((t) => t[1].replace(/^\.\//, ''))
          .filter((t) => t === 'src/*' || t.startsWith('src/'))
          .map((t) => t.slice('src/'.length));
        if (targets.length > 0) aliases[entry[1]] = targets;
      }
    };
    collectAliases(readFileSync(join(repoRoot, 'tsconfig.json'), 'utf8'), 'paths');
    collectAliases(readFileSync(join(repoRoot, 'package.json'), 'utf8'), 'imports');
    const resolverFor = createVectorSqlModuleResolver(sources, aliases);
    for (const [rel, source] of sources) {
      // O próprio detector cita os padrões em regex/comentário; não é consumidor.
      if (rel === join('features', 'knowledge', 'vector-support.ts')) continue;
      if (rel === join('features', 'knowledge', 'vector-sql-gate.ts')) continue;
      // Consumidores conhecidos são os de literal vetorial; o gate roda em
      // todo arquivo para SQL dinâmico sem literal não ficar invisível.
      if (
        /::\s*(?:public\s*\.\s*)?(?:vector|halfvec|sparsevec)\b|<=>|<->|<#>|<\+>|vector_dims|vector_norm/i.test(
          source,
        )
      ) {
        consumers.push(rel);
      }
      if (findUnguardedVectorSql(source, resolverFor(rel)).length > 0) offenders.push(rel);
    }
    // A varredura precisa enxergar os consumidores vivos conhecidos, senão o
    // zero abaixo seria só cegueira do gate.
    expect(consumers).toEqual(
      expect.arrayContaining([
        join('features', 'knowledge', 'ingestion.service.ts'),
        join('features', 'knowledge', 'search.service.ts'),
        join('features', 'prospecting', 'services', 'lookalike-scoring.service.ts'),
        join('lib', 'ai', 'rag', 'vector.service.ts'),
      ]),
    );
    expect(offenders).toEqual([]);
  });
});
