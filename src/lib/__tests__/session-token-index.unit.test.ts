import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  sessionTokenHash,
  sessionTokenHashCandidates,
  verificationIdentifierHash,
} from '@/lib/crypto/authTokenIndex';
import { ENCRYPTED_MODEL_FIELDS } from '@/lib/crypto/encryptedModelFields';
import { decryptField } from '@/lib/crypto/secretFields';
import {
  _resetSessionLegacyFallbackHitsForTests,
  applySessionTokenToArgs,
  getSessionLegacyFallbackHits,
  processSessionTokenResult,
  recordSessionLegacyPreReadHits,
} from '@/lib/prisma-interceptors';

// Item 34b PR1 — índice cego de Session/Verification. Chaves sintéticas de dev (fallback
// fora de produção); nenhum valor real aqui.

describe('authTokenIndex', () => {
  it('hash de sessão é determinístico, prefixado h1: e não contém o token', () => {
    const h1 = sessionTokenHash('token-cru-de-teste');
    expect(h1).toBe(sessionTokenHash('token-cru-de-teste'));
    expect(h1.startsWith('h1:')).toBe(true);
    expect(h1).not.toContain('token-cru-de-teste');
    expect(sessionTokenHash('outro-token')).not.toBe(h1);
  });

  it('domínios separam session de verification com o mesmo valor', async () => {
    const session = sessionTokenHash('reset-password:abc');
    const verification = await verificationIdentifierHash('reset-password:abc');
    expect(verification.startsWith('h1:')).toBe(true);
    expect(verification).not.toBe(session);
  });

  it('candidatos de leitura incluem o hash atual', () => {
    expect(sessionTokenHashCandidates('abc')).toContain(sessionTokenHash('abc'));
  });
});

describe('applySessionTokenToArgs — escrita', () => {
  it('create grava tokenHash + token cifrado, nunca claro', () => {
    const args: Record<string, unknown> = { data: { id: 's1', token: 'cru123', userId: 'u1' } };
    applySessionTokenToArgs(args, 'Session', 'create');
    const data = args.data as Record<string, unknown>;
    expect(data.tokenHash).toBe(sessionTokenHash('cru123'));
    expect(String(data.token).startsWith('enc:v1:')).toBe(true);
    expect(decryptField(data.token as string)).toBe('cru123');
  });

  it('update sem token (refresh) não toca token/tokenHash', () => {
    const args: Record<string, unknown> = {
      where: { token: 'cru123' },
      data: { expiresAt: new Date() },
    };
    applySessionTokenToArgs(args, 'Session', 'updateMany');
    expect(args.data).toEqual({ expiresAt: expect.any(Date) });
  });

  it('outro model não é tocado', () => {
    const args: Record<string, unknown> = { data: { token: 'cru123' } };
    applySessionTokenToArgs(args, 'Account', 'create');
    expect(args.data).toEqual({ token: 'cru123' });
  });
});

describe('applySessionTokenToArgs — where', () => {
  it('equals vira OR hash/legado', () => {
    const args: Record<string, unknown> = { where: { token: 'cru123' } };
    const info = applySessionTokenToArgs(args, 'Session', 'findFirst');
    expect(info.countLegacyFromResult).toBe(true);
    expect(JSON.stringify(args.where)).toContain(sessionTokenHash('cru123'));
    expect(JSON.stringify(args.where)).toContain('"tokenHash":null');
    expect(JSON.stringify(args.where)).toContain('cru123'); // perna legada da janela
  });

  it('in / not / notIn e AND/OR aninhados são reescritos', () => {
    const args: Record<string, unknown> = {
      where: { AND: [{ userId: 'u1' }, { OR: [{ token: { in: ['a', 'b'] } }] }] },
    };
    applySessionTokenToArgs(args, 'Session', 'findMany');
    const serialized = JSON.stringify(args.where);
    expect(serialized).toContain(sessionTokenHash('a'));
    expect(serialized).toContain(sessionTokenHash('b'));

    const notArgs: Record<string, unknown> = { where: { token: { not: 'a' } } };
    applySessionTokenToArgs(notArgs, 'Session', 'findMany');
    expect(JSON.stringify(notArgs.where)).toContain(sessionTokenHash('a'));
  });

  it('condição não suportada falha alto', () => {
    const args: Record<string, unknown> = { where: { token: { contains: 'x' } } };
    expect(() => applySessionTokenToArgs(args, 'Session', 'findMany')).toThrow(/34b/);
  });

  it('update/delete geram pré-leitura só da perna legada', () => {
    const args: Record<string, unknown> = { where: { token: 'cru123' }, data: {} };
    const info = applySessionTokenToArgs(args, 'Session', 'deleteMany');
    expect(info.countLegacyFromResult).toBe(false);
    expect(info.legacyPreReadWhere).toEqual({ AND: [{ token: 'cru123', tokenHash: null }] });
  });

  it('select parcial com token ganha tokenHash injetado', () => {
    const args: Record<string, unknown> = {
      where: { token: 'cru123' },
      select: { id: true, token: true },
    };
    applySessionTokenToArgs(args, 'Session', 'findFirst');
    expect((args.select as Record<string, unknown>).tokenHash).toBe(true);
  });
});

describe('processSessionTokenResult', () => {
  it('decifra token, remove tokenHash e conta hit legado em leitura por token', () => {
    _resetSessionLegacyFallbackHitsForTests();
    const legacy = { id: 's1', token: 'cru123', tokenHash: null, userId: 'u1' };
    const info = { countLegacyFromResult: true, legacyPreReadWhere: null };
    const out = processSessionTokenResult(legacy, 'Session', 'findFirst', info);
    expect(out.token).toBe('cru123');
    expect('tokenHash' in out).toBe(false);
    expect(getSessionLegacyFallbackHits()).toBe(1);
  });

  it('sessão migrada não conta hit e volta com token cru', () => {
    _resetSessionLegacyFallbackHitsForTests();
    const args: Record<string, unknown> = { data: { id: 's1', token: 'cru123', userId: 'u1' } };
    applySessionTokenToArgs(args, 'Session', 'create');
    const stored = { ...(args.data as Record<string, unknown>) };
    const info = { countLegacyFromResult: true, legacyPreReadWhere: null };
    const out = processSessionTokenResult(stored, 'Session', 'findFirst', info) as Record<
      string,
      unknown
    >;
    expect(out.token).toBe('cru123');
    expect('tokenHash' in out).toBe(false);
    expect(getSessionLegacyFallbackHits()).toBe(0);
  });

  it('pré-leitura de mutação conta hits', () => {
    _resetSessionLegacyFallbackHitsForTests();
    recordSessionLegacyPreReadHits('deleteMany', 2);
    expect(getSessionLegacyFallbackHits()).toBe(2);
  });
});

describe('schema/migration M1 (estático)', () => {
  it('schema tem tokenHash nullable unique e mantém unique de token', () => {
    const schema = readFileSync('prisma/schema.prisma', 'utf8');
    const session = schema.slice(
      schema.indexOf('model Session {'),
      schema.indexOf('model Account {'),
    );
    expect(session).toContain('tokenHash String?  @unique');
    expect(session).toContain('@@unique([token])');
    expect(session).toContain('@@map("session")');
  });

  it('migration M1 é DDL puro aditivo, sem DML/backfill', () => {
    const sql = readFileSync(
      'prisma/migrations/20261212233000_session_token_hash/migration.sql',
      'utf8',
    );
    const ddl = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .join('\n');
    expect(ddl).toContain('ADD COLUMN "tokenHash" TEXT');
    expect(ddl).toContain('CREATE UNIQUE INDEX "session_tokenHash_key"');
    expect(ddl).not.toMatch(/^\s*(UPDATE|DELETE|INSERT)\s/im);
    expect(ddl).not.toContain('SET NOT NULL');
  });

  it('Verification.value está no mapa de cifra', () => {
    expect(ENCRYPTED_MODEL_FIELDS.Verification).toEqual(['value']);
  });
});

describe('ressalvas Nera 96 — fechamento PR1', () => {
  it('R1: findUnique/findUniqueOrThrow com where.token falha explícito; por id intacto', () => {
    for (const op of ['findUnique', 'findUniqueOrThrow']) {
      expect(() => applySessionTokenToArgs({ where: { token: 'cru123' } }, 'Session', op)).toThrow(
        /findFirst/,
      );
      expect(() =>
        applySessionTokenToArgs(
          { where: { AND: [{ token: { equals: 'cru123' } }] } },
          'Session',
          op,
        ),
      ).toThrow(/findFirst/);
    }
    const byId: Record<string, unknown> = { where: { id: 's1' } };
    const info = applySessionTokenToArgs(byId, 'Session', 'findUnique');
    expect(byId.where).toEqual({ id: 's1' });
    expect(info.countLegacyFromResult).toBe(false);
    expect(info.legacyPreReadWhere).toBeNull();
  });

  it('R2: data.token { set } em update/upsert/updateMany cifra + hash, nunca claro', () => {
    for (const op of ['update', 'updateMany']) {
      const args: Record<string, unknown> = {
        where: { id: 's1' },
        data: { token: { set: 'cru123' } },
      };
      applySessionTokenToArgs(args, 'Session', op);
      const data = args.data as Record<string, unknown>;
      expect(data.tokenHash).toBe(sessionTokenHash('cru123'));
      expect(String((data.token as Record<string, unknown>).set).startsWith('enc:v1:')).toBe(true);
      expect(decryptField((data.token as Record<string, unknown>).set as string)).toBe('cru123');
    }
    const up: Record<string, unknown> = {
      where: { id: 's1' },
      create: { id: 's1', token: 'cru123', userId: 'u1' },
      update: { token: { set: 'cru456' } },
    };
    applySessionTokenToArgs(up, 'Session', 'upsert');
    const upd = up.update as Record<string, unknown>;
    expect(upd.tokenHash).toBe(sessionTokenHash('cru456'));
    expect(decryptField((upd.token as Record<string, unknown>).set as string)).toBe('cru456');
    expect(String((up.create as Record<string, unknown>).token).startsWith('enc:v1:')).toBe(true);
  });

  it('R2: createManyAndReturn cifra cada item e retorno vem decifrado sem tokenHash', () => {
    const args: Record<string, unknown> = {
      data: [
        { id: 's1', token: 'cru123', userId: 'u1' },
        { id: 's2', token: 'cru456', userId: 'u1' },
      ],
    };
    applySessionTokenToArgs(args, 'Session', 'createManyAndReturn');
    const rows = args.data as Record<string, unknown>[];
    for (const [row, raw] of [
      [rows[0], 'cru123'],
      [rows[1], 'cru456'],
    ] as const) {
      expect(row.tokenHash).toBe(sessionTokenHash(raw));
      expect(String(row.token).startsWith('enc:v1:')).toBe(true);
    }
    const info = { countLegacyFromResult: false, legacyPreReadWhere: null };
    const out = processSessionTokenResult(
      rows.map((r) => ({ ...r })),
      'Session',
      'createManyAndReturn',
      info,
    ) as Record<string, unknown>[];
    expect(out.map((r) => r.token)).toEqual(['cru123', 'cru456']);
    expect(out.every((r) => !('tokenHash' in r))).toBe(true);
  });

  it('R2: nested write via User.sessions (create/createMany/connectOrCreate/upsert) nunca claro', () => {
    const args: Record<string, unknown> = {
      data: {
        id: 'u1',
        sessions: {
          create: { id: 's1', token: 'cru123' },
          createMany: { data: [{ id: 's2', token: 'cru456' }] },
          connectOrCreate: { where: { id: 's3' }, create: { id: 's3', token: 'cru789' } },
          upsert: {
            where: { id: 's4' },
            create: { id: 's4', token: 'cru000' },
            update: { token: { set: 'cru111' } },
          },
        },
      },
    };
    applySessionTokenToArgs(args, 'User', 'create');
    const sessions = (args.data as Record<string, unknown>).sessions as Record<string, unknown>;
    const created = sessions.create as Record<string, unknown>;
    expect(created.tokenHash).toBe(sessionTokenHash('cru123'));
    expect(decryptField(created.token as string)).toBe('cru123');
    const many = (sessions.createMany as Record<string, unknown>).data as Record<string, unknown>[];
    expect(many[0].tokenHash).toBe(sessionTokenHash('cru456'));
    expect(String(many[0].token).startsWith('enc:v1:')).toBe(true);
    const coc = (sessions.connectOrCreate as Record<string, unknown>).create as Record<
      string,
      unknown
    >;
    expect(coc.tokenHash).toBe(sessionTokenHash('cru789'));
    expect(String(coc.token).startsWith('enc:v1:')).toBe(true);
    const up = sessions.upsert as Record<string, unknown>;
    expect((up.create as Record<string, unknown>).tokenHash).toBe(sessionTokenHash('cru000'));
    const upd = up.update as Record<string, unknown>;
    expect(upd.tokenHash).toBe(sessionTokenHash('cru111'));
    expect(decryptField((upd.token as Record<string, unknown>).set as string)).toBe('cru111');
    expect(JSON.stringify(args)).not.toContain('"cru123"');
    expect(JSON.stringify(args)).not.toContain('"cru456"');
  });

  it('R3: count/upsert com where.token geram pré-leitura da perna legada (hit contado)', () => {
    for (const op of ['count', 'upsert', 'aggregate']) {
      const args: Record<string, unknown> = {
        where: { token: 'cru123', userId: 'u1' },
        create: { id: 's1', token: 'cru123', userId: 'u1' },
        update: {},
      };
      const info = applySessionTokenToArgs(args, 'Session', op);
      expect(info.legacyPreReadWhere).not.toBeNull();
      const serialized = JSON.stringify(info.legacyPreReadWhere);
      expect(serialized).toContain('cru123');
      expect(serialized).toContain('"tokenHash":null');
      expect(serialized).toContain('u1'); // escopada ao where original
      expect(info.countLegacyFromResult).toBe(false); // sem contagem dupla pelo resultado
    }
  });

  it('R4: token sob NOT/notIn não conta como hit legado', () => {
    const notArgs: Record<string, unknown> = { where: { NOT: { token: 'cru123' } } };
    const info = applySessionTokenToArgs(notArgs, 'Session', 'deleteMany');
    expect(info.legacyPreReadWhere).toBeNull();

    const notInArgs: Record<string, unknown> = { where: { token: { notIn: ['a', 'b'] } } };
    expect(
      applySessionTokenToArgs(notInArgs, 'Session', 'updateMany').legacyPreReadWhere,
    ).toBeNull();

    const readArgs: Record<string, unknown> = { where: { token: { not: 'cru123' } } };
    const readInfo = applySessionTokenToArgs(readArgs, 'Session', 'findMany');
    expect(readInfo.countLegacyFromResult).toBe(false);
    _resetSessionLegacyFallbackHitsForTests();
    processSessionTokenResult(
      [{ id: 's9', token: 'outro', tokenHash: null }],
      'Session',
      'findMany',
      readInfo,
    );
    expect(getSessionLegacyFallbackHits()).toBe(0);
  });

  it('R5: tokenHash removido sempre — select só tokenHash e aninhado sem token', () => {
    const info = { countLegacyFromResult: false, legacyPreReadWhere: null };
    const only = processSessionTokenResult(
      { tokenHash: 'h1:abc' },
      'Session',
      'findFirst',
      info,
    ) as Record<string, unknown>;
    expect('tokenHash' in only).toBe(false);

    const nested = processSessionTokenResult(
      {
        id: 'u1',
        sessions: [
          { id: 's1', tokenHash: 'h1:abc' },
          { id: 's2', tokenHash: null },
        ],
      },
      'User',
      'findFirst',
      info,
    ) as { sessions: Record<string, unknown>[] };
    expect(nested.sessions.every((s) => !('tokenHash' in s))).toBe(true);
  });
});
