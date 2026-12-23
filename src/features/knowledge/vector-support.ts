import { logger } from '../../lib/logger.js';
import { withRlsContext } from '../../lib/prisma.js';
import { applyKnowledgeStatementTimeout } from './call-options.js';

/**
 * Detecta se o Postgres conectado tem a extensão pgvector ativa.
 *
 * Por que isso existe: o docker-compose do projeto sobe `pgvector/pgvector:pg16`, mas o banco que a
 * aplicação encontra em desenvolvimento pode ser um Postgres comum — e aí a coluna
 * `DocumentChunk.vector` é criada como TEXT e todo cast `::vector` estoura. Sem esta checagem, a
 * ingestão inteira falha num banco sem pgvector, em vez de simplesmente ficar sem busca semântica.
 *
 * Cache: nenhum resultado é definitivo. O `false` não pode desligar a busca semântica até o
 * processo reiniciar (erro transitório ou extensão instalada depois da primeira chamada), e o
 * `true` também não: se a extensão for removida com o processo vivo, o cast `::vector`/operador
 * `<=>` passa a falhar e um `true` eterno quebraria ingestão/busca até o restart. TTLs: positivo
 * longo (remoção é evento raro de operação; uma consulta ao catálogo a cada poucos minutos por
 * processo é custo desprezível), ausência curto e erro mais curto ainda (durante a queda não
 * martela o catálogo a cada requisição, mas recupera sozinho quando o banco volta). A janela
 * do TTL positivo é ainda encurtada na prática: query vetorial que falha provando a perda da
 * extensão invalida o cache na hora (`noteVectorSupportLost`), sem esperar o TTL vencer.
 */
const PRESENT_TTL_MS = 5 * 60_000;
const ABSENT_TTL_MS = 60_000;
const ERROR_TTL_MS = 15_000;

interface CacheEntry {
  promise: Promise<boolean>;
  validUntil: number;
}

let cached: CacheEntry | null = null;

async function detect(): Promise<{ present: boolean; ttlMs: number }> {
  try {
    // Transação só para o SET LOCAL do statement_timeout valer antes da query ao catálogo:
    // sem isso, um catálogo travado segurava a primeira busca/ingestão sem teto no servidor.
    const rows = await withRlsContext(async (tx) => {
      await applyKnowledgeStatementTimeout(tx, undefined, undefined, 5_000);
      return tx.$queryRaw<Array<{ present: boolean }>>`
            SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS present
        `;
    });
    const present = rows[0]?.present === true;
    if (!present) {
      logger.warn(
        'pgvector não está ativo neste banco: a Base de Conhecimento vai indexar e buscar ' +
          'apenas por palavra-chave. Suba o Postgres com a imagem pgvector para habilitar a ' +
          'busca semântica.',
      );
      return { present, ttlMs: ABSENT_TTL_MS };
    }
    return { present, ttlMs: PRESENT_TTL_MS };
  } catch (err: any) {
    // Banco fora do ar ou sem permissão de leitura no catálogo: assume que não há suporte, que
    // é o caminho degradado e seguro — mas só pelo TTL curto, nunca para sempre.
    logger.error({ err }, 'Falha ao verificar suporte a pgvector');
    return { present: false, ttlMs: ERROR_TTL_MS };
  }
}

export function hasVectorSupport(): Promise<boolean> {
  if (cached && Date.now() < cached.validUntil) return cached.promise;
  const entry: CacheEntry = {
    // Em voo, válido sem teto: chamadas concorrentes compartilham a mesma detecção.
    validUntil: Number.POSITIVE_INFINITY,
    promise: detect().then(({ present, ttlMs }) => {
      // Só grava o TTL se esta entrada ainda é a vigente (reset/troca no meio do voo
      // não pode ser sobrescrito pela detecção antiga).
      if (cached === entry) entry.validUntil = Date.now() + ttlMs;
      return present;
    }),
  };
  cached = entry;
  return entry.promise;
}

/** Usado nos testes para reavaliar a capacidade. */
export function resetVectorSupportCache(): void {
  cached = null;
}

/**
 * Erro de query vetorial que prova que a extensão sumiu com o processo vivo (DROP EXTENSION,
 * com ou sem CASCADE): tipo `vector` inexistente (42704), operador `<=>`/função vetorial
 * inexistente (42883) ou coluna `vector` derrubada junto (42703). O SQLSTATE sozinho NÃO
 * prova: os mesmos códigos são qualquer tipo/função/coluna faltando nas mesmas queries
 * (`gen_random_uuid()`, outra coluna derrubada) e tratar isso como perda degradaria a busca
 * e gravaria ingestão só texto escondendo o erro real. Quem nomeia o objeto é a mensagem do
 * Postgres — no Prisma ela vem em `message`/`meta.message` (raw query P2010) ou, com driver
 * adapter, dentro de `meta.driverAdapterError.cause`. O texto é localizado pelo
 * `lc_messages` do servidor (pt_BR: `tipo "vector" não existe`), mas o nome do objeto não
 * muda — o padrão cobre en/pt/es/de/fr. Locale fora desses: SQLSTATE de objeto faltando
 * (42703/42704/42883) + mensagem nomeando `vector` entre aspas/qualificado (ou operador/
 * função vetorial) prova a perda sem depender da tradução. Driver que entrega só SQLSTATE
 * + campos estruturados do erro (`column`/`dataType`) também nomeia o objeto, com a mesma
 * força da mensagem. Sem mensagem nem campo nomeando o objeto vetorial, não invalida: o
 * TTL positivo continua sendo a rede de segurança.
 */
const NAO_EXISTE =
  "(?:does not exist|não existe|nao existe|no existe|existiert nicht|n['’]existe pas)";
// Nome `vector` com aspas de qualquer locale (inclusive « vector » e »public.vector«)
// e qualificação opcional (`c.vector`, `"c"."vector"`, `public.vector`).
const VETOR = String.raw`["«»]?\s*(?:[\w$]+["«»]?\s*\.\s*["«»]?\s*)?vector\s*["«»]?`;
const VECTOR_LOST_MESSAGE = new RegExp(
  [
    String.raw`\b(?:type|tipo|typ)\s+${VETOR}\s+${NAO_EXISTE}`,
    String.raw`\b(?:operator|operador|opérateur|operateur)\s+${NAO_EXISTE}\s*:[^\n]*(?:<=>|<->|<#>|<\+>)`,
    String.raw`\b(?:column|coluna|columna|spalte|colonne)\s+${VETOR}(?:\s+(?:of relation|da relação|de la relación|de la relacion|der relation|de la relation)\s+["«»][^"«»]+["«»])?\s+${NAO_EXISTE}`,
    String.raw`\b(?:function|função|funcao|función|funcion|funktion|fonction)\s+["«»]?\s*(?:[\w$]+["«»]?\s*\.\s*["«»]?\s*)?\w*vector\w*\s*["«»]?\([^)]*\)\s+${NAO_EXISTE}`,
  ].join('|'),
  'i',
);
// Locale desconhecido: o Postgres sempre cita tipo/coluna entre aspas (ou qualifica),
// então SQLSTATE de objeto faltando + `vector` citado/qualificado nomeia o objeto sem
// depender da tradução de "não existe". Outro objeto citado não casa.
const VECTOR_CITADO = /["«»]\s*(?:[\w$]+\.)?vector\s*["«»]|\b[\w$]+\.vector\b/i;
const VECTOR_OPERADOR_OU_FUNCAO = /(?:<=>|<->|<#>|<\+>)|\b\w*vector\w*\s*\(/i;

/** Último segmento de um nome qualificado, sem aspas: `"DocumentChunk"."vector"` → `vector`. */
function nomeSimples(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  const segmento = valor.trim().split('.').pop()?.replace(/["«»]/g, '').trim().toLowerCase();
  return segmento || null;
}

export function isVectorSupportLostError(err: unknown): boolean {
  if (typeof err === 'string') return VECTOR_LOST_MESSAGE.test(err);
  const vistos = new Set<unknown>();
  const fila: unknown[] = [err];
  for (let visitados = 0; fila.length > 0 && visitados < 16; visitados++) {
    const atual = fila.shift();
    if (atual == null || typeof atual !== 'object' || vistos.has(atual)) continue;
    vistos.add(atual);
    const candidato = atual as {
      message?: unknown;
      detail?: unknown;
      code?: unknown;
      column?: unknown;
      dataType?: unknown;
      meta?: { driverAdapterError?: unknown; cause?: unknown };
      cause?: unknown;
    };
    const mensagens = [candidato.message, candidato.detail];
    if (mensagens.some((m) => typeof m === 'string' && VECTOR_LOST_MESSAGE.test(m))) {
      return true;
    }
    // Sem mensagem: SQLSTATE de objeto faltando + campo nomeando `vector` prova a perda;
    // campo de outro objeto ou SQLSTATE qualquer (timeout etc.) não prova nada.
    if (
      (candidato.code === '42703' && nomeSimples(candidato.column) === 'vector') ||
      (candidato.code === '42704' && nomeSimples(candidato.dataType) === 'vector')
    ) {
      return true;
    }
    // Mensagem em locale fora de en/pt/es/de/fr: SQLSTATE de objeto faltando + mensagem
    // nomeando `vector` citado/qualificado (tipo/coluna) ou operador/função vetorial.
    if (
      (candidato.code === '42703' || candidato.code === '42704') &&
      mensagens.some((m) => typeof m === 'string' && VECTOR_CITADO.test(m))
    ) {
      return true;
    }
    if (
      candidato.code === '42883' &&
      mensagens.some((m) => typeof m === 'string' && VECTOR_OPERADOR_OU_FUNCAO.test(m))
    ) {
      return true;
    }
    fila.push(
      candidato.cause,
      candidato.meta,
      candidato.meta?.driverAdapterError,
      candidato.meta?.cause,
    );
  }
  return false;
}

/**
 * Chamador de query vetorial que falhou: se o erro prova perda da extensão, invalida o cache
 * na hora — a próxima chamada reavalia no catálogo e degrada sem pagar embedding/query
 * condenada até o TTL positivo vencer (janela de até 5 min). Retorna se era perda de suporte,
 * para o chamador degradar a operação atual (busca keyword, ingestão só texto) em vez de
 * repetir a query vetorial. Erro qualquer não invalida: falha transitória não desliga o
 * semântico de quem tinha suporte.
 */
export function noteVectorSupportLost(err: unknown): boolean {
  if (!isVectorSupportLostError(err)) return false;
  if (cached) {
    cached = null;
    logger.warn(
      { err },
      'pgvector sumiu com o processo vivo: cache de suporte invalidado, próxima chamada reavalia',
    );
  }
  return true;
}
