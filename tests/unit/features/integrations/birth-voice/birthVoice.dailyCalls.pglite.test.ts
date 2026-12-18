// @vitest-environment node
/**
 * GET /calls/daily contra Postgres real em memória (PGlite), sem mockar o SQL.
 *
 * Por que existe: os testes de rota em birthVoice.dailyCalls.routes.test.ts mockam o $queryRaw e
 * por isso não enxergam a expressão SQL de fuso (G4 delta do Silas @ 62431757, ressalva [B] 3) nem
 * provam o isolamento por organização em banco (ressalva 4 / R1 original).
 *
 * O que é real aqui: a rota Express, o SQL exato que ela gera (template do $queryRaw convertido em
 * parâmetros $n), a coluna "createdAt" TIMESTAMP(3) sem fuso (igual à migration
 * 20260911150000_voice_hub_connection_and_call_log), a política tenant_isolation_policy com
 * ENABLE + FORCE RLS e um papel sem superusuário (superusuário ignoraria a RLS).
 * O que é simulado: withRlsContext. A versão de produção abre uma transação Prisma e faz os mesmos
 * set_config('app.bypass_rls'/'app.current_tenant_id'); aqui a transação é do PGlite e o tenant
 * vem da sessão sintética do teste (em produção vem do requestContext). Dados 100% sintéticos.
 */
import { PGlite } from '@electric-sql/pglite';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const { db, rlsState } = vi.hoisted(() => ({
  db: { current: undefined as unknown as import('@electric-sql/pglite').PGlite },
  rlsState: { tenantId: '', bypassRls: false },
}));

function toPositionalSql(strings: TemplateStringsArray): string {
  return strings.reduce((acc, part, i) => (i === 0 ? part : `${acc}$${i}${part}`), '');
}

vi.mock('@/lib/prisma', () => ({
  prisma: { coldCallRun: { findMany: vi.fn().mockResolvedValue([]) } },
  withRlsContext: async (fn: (tx: unknown) => Promise<unknown>) =>
    db.current.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE app_rls_sintetico');
      await tx.query(
        "SELECT set_config('app.bypass_rls', $1, TRUE), set_config('app.current_tenant_id', $2, TRUE)",
        [rlsState.bypassRls ? 'on' : 'off', rlsState.tenantId],
      );
      return fn({
        $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) =>
          (await tx.query(toPositionalSql(strings), values)).rows,
      });
    }),
}));

vi.mock('@/features/integrations/birth-voice/birthVoice.service', () => ({
  callLead: vi.fn(),
  BirthVoiceNotConfiguredError: class BirthVoiceNotConfiguredError extends Error {},
  NoPhoneNumberError: class NoPhoneNumberError extends Error {},
  SuppressedNumberError: class SuppressedNumberError extends Error {},
}));

vi.mock('@/features/integrations/birth-voice/callSuppression.service', () => ({
  listSuppressions: vi.fn().mockResolvedValue([]),
  recordOptOut: vi.fn(),
  normalizeSuppressionKey: vi.fn(),
}));

vi.mock('@/features/integrations/birth-voice/coldCall.service', () => ({
  enabledOrganizations: vi.fn().mockResolvedValue([]),
  callWindowFromEnv: vi.fn().mockReturnValue({}),
  dialPolicyFromEnv: vi.fn().mockReturnValue({}),
}));

import { birthVoiceRoutes } from '@/features/integrations/birth-voice/birthVoice.routes';
import { errorHandler } from '@/shared/middlewares/errorHandler';

const ORG_A = 'org-sintetica-a';
const ORG_B = 'org-sintetica-b';
const URL = '/api/integrations/birth-voice/calls/daily?days=7';

function buildApp(organizationId: string) {
  const app = express();
  app.use((req, _res, next) => {
    (req as unknown as { user: { id: string; organizationId: string; role: string } }).user = {
      id: 'usuario-sintetico',
      organizationId,
      role: 'ADMIN',
    };
    rlsState.tenantId = organizationId;
    next();
  });
  app.use('/api/integrations/birth-voice', birthVoiceRoutes);
  app.use(errorHandler);
  return app;
}

let seq = 0;
/** Grava como o Prisma grava: horário UTC numa coluna TIMESTAMP sem fuso. */
async function insertCall(organizationId: string, utc: string) {
  seq += 1;
  await db.current.query(
    'INSERT INTO "VoiceCallLog" ("id", "organizationId", "createdAt") VALUES ($1, $2, $3::timestamp)',
    [`call-sintetica-${seq}`, organizationId, utc],
  );
}

async function dailySeries(organizationId: string) {
  const res = await request(buildApp(organizationId)).get(URL);
  expect(res.status).toBe(200);
  return res.body.data.series as Array<{ date: string; calls: number }>;
}

function callsOn(series: Array<{ date: string; calls: number }>, date: string) {
  return series.find((p) => p.date === date)?.calls;
}

beforeAll(async () => {
  db.current = new PGlite();
  await db.current.exec(`
    CREATE TABLE "VoiceCallLog" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "organizationId" TEXT NOT NULL,
      "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE "VoiceCallLog" ENABLE ROW LEVEL SECURITY;
    ALTER TABLE "VoiceCallLog" FORCE ROW LEVEL SECURITY;
    CREATE POLICY tenant_isolation_policy ON "VoiceCallLog" FOR ALL
    USING (
      current_setting('app.current_tenant_id', TRUE) = "organizationId"
      OR current_setting('app.bypass_rls', TRUE) = 'on'
    );
    CREATE ROLE app_rls_sintetico NOSUPERUSER;
    GRANT SELECT ON "VoiceCallLog" TO app_rls_sintetico;
  `);
});

afterAll(async () => {
  await db.current.close();
});

beforeEach(async () => {
  await db.current.exec(`DELETE FROM "VoiceCallLog"; SET TIME ZONE 'UTC';`);
  rlsState.tenantId = '';
  rlsState.bypassRls = false;
  vi.useFakeTimers({ toFake: ['Date'] });
  // Agora: 11/12/2026 23:00 em São Paulo (12/12 02:00 UTC). Série de 7 dias termina em 11/12.
  vi.setSystemTime(new Date('2026-12-12T02:00:00Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

describe('GET /calls/daily em banco real (PGlite) — fuso de São Paulo', () => {
  it('chamada às 22h de SP (01h UTC do dia seguinte) conta no dia de SP, não no seguinte', async () => {
    await insertCall(ORG_A, '2026-12-11 01:00:00'); // 10/12 22:00 em SP

    const series = await dailySeries(ORG_A);

    expect(callsOn(series, '2026-12-10')).toBe(1);
    expect(callsOn(series, '2026-12-11')).toBe(0);
  });

  it.each(['UTC', 'America/Sao_Paulo'])(
    'quatro chamadas de 10/12 em SP (10:00, 20:00, 22:00, 23:30) somam 4 em 10/12 com a sessão em %s',
    async (sessionTimeZone) => {
      await db.current.exec(`SET TIME ZONE '${sessionTimeZone}'`);
      await insertCall(ORG_A, '2026-12-10 13:00:00'); // 10:00 SP
      await insertCall(ORG_A, '2026-12-10 23:00:00'); // 20:00 SP
      await insertCall(ORG_A, '2026-12-11 01:00:00'); // 22:00 SP
      await insertCall(ORG_A, '2026-12-11 02:30:00'); // 23:30 SP

      const series = await dailySeries(ORG_A);

      expect(callsOn(series, '2026-12-10')).toBe(4);
      expect(callsOn(series, '2026-12-11')).toBe(0);
    },
  );

  it('chamada de hoje às 22h de SP aparece no último ponto da série (não some)', async () => {
    await insertCall(ORG_A, '2026-12-12 01:00:00'); // 11/12 22:00 em SP = hoje

    const series = await dailySeries(ORG_A);

    expect(series.at(-1)).toEqual({ date: '2026-12-11', calls: 1 });
  });
});

describe('GET /calls/daily em banco real (PGlite) — isolamento entre duas organizações (R1)', () => {
  beforeEach(async () => {
    await insertCall(ORG_A, '2026-12-10 15:00:00');
    await insertCall(ORG_A, '2026-12-10 16:00:00');
    await insertCall(ORG_B, '2026-12-10 15:00:00');
    await insertCall(ORG_B, '2026-12-10 17:00:00');
    await insertCall(ORG_B, '2026-12-10 18:00:00');
    await insertCall(ORG_B, '2026-12-09 12:00:00');
  });

  it('cada organização vê só as próprias chamadas pelo endpoint', async () => {
    const seriesA = await dailySeries(ORG_A);
    const seriesB = await dailySeries(ORG_B);

    expect(callsOn(seriesA, '2026-12-10')).toBe(2);
    expect(callsOn(seriesA, '2026-12-09')).toBe(0);
    expect(seriesA.reduce((s, p) => s + p.calls, 0)).toBe(2);

    expect(callsOn(seriesB, '2026-12-10')).toBe(3);
    expect(callsOn(seriesB, '2026-12-09')).toBe(1);
    expect(seriesB.reduce((s, p) => s + p.calls, 0)).toBe(4);
  });

  it('defesa em profundidade: com a RLS desligada (bypass), o filtro explícito da rota ainda isola', async () => {
    rlsState.bypassRls = true;

    const seriesA = await dailySeries(ORG_A);

    expect(seriesA.reduce((s, p) => s + p.calls, 0)).toBe(2);
  });

  it('a política tenant_isolation_policy, sozinha, esconde as linhas da outra organização', async () => {
    const visible = await db.current.transaction(async (tx) => {
      await tx.exec('SET LOCAL ROLE app_rls_sintetico');
      await tx.query("SELECT set_config('app.bypass_rls', 'off', TRUE), set_config('app.current_tenant_id', $1, TRUE)", [ORG_A]);
      return (await tx.query<{ organizationId: string }>('SELECT "organizationId" FROM "VoiceCallLog"')).rows;
    });

    expect(visible).toHaveLength(2);
    expect(visible.every((r) => r.organizationId === ORG_A)).toBe(true);
  });
});
