import { describe, expect, it } from 'vitest';
import {
  deriveConnectionHealth,
  summarizeTenantHealth,
  type ConnectionSignals,
} from './connection-health.js';

const NOW = new Date('2027-01-02T12:00:00.000Z');
const HOUR = 3_600_000;
const iso = (msAgo: number) => new Date(NOW.getTime() - msAgo).toISOString();

function signals(over: Partial<ConnectionSignals> = {}): ConnectionSignals {
  return {
    tenantId: 'tenant-a',
    connectionId: 'conn-1',
    adapter: 'hubspot',
    credentialState: 'valid',
    lastRun: { status: 'SUCCESS', finishedAt: iso(10 * 60_000) },
    lastProvenSuccessAt: iso(10 * 60_000),
    expectedIntervalMs: HOUR,
    driftRatio: 0,
    observedAt: iso(30_000),
    ...over,
  };
}

describe('N15 health check de conexão (T-OBS-08: nunca verde fabricado)', () => {
  it('verde só com SUCCESS provado recente + credencial válida + leitura fresca', () => {
    const h = deriveConnectionHealth(signals(), NOW);
    expect(h.state).toBe('healthy');
    expect(h.label).toBe('Atualizado');
    expect(h.action).toBeNull();
  });

  it('credencial expirada/revogada é 🔴 mesmo com sucesso recente', () => {
    for (const credentialState of ['expired', 'revoked'] as const) {
      const h = deriveConnectionHealth(signals({ credentialState }), NOW);
      expect(h.state).toBe('action-required');
      expect(h.action).toBe('reconnect');
    }
  });

  it('nunca rodou é empty, distinguível de erro', () => {
    const h = deriveConnectionHealth(signals({ lastRun: null, lastProvenSuccessAt: null }), NOW);
    expect(h.state).toBe('empty');
    expect(h.reasons).toContain('no-runs-yet');
  });

  it('sem sucesso provado nunca é verde; FAILED sem sucesso é 🔴', () => {
    const failed = deriveConnectionHealth(signals({
      lastRun: { status: 'FAILED', finishedAt: iso(60_000) }, lastProvenSuccessAt: null,
    }), NOW);
    expect(failed.state).toBe('action-required');
    const partial = deriveConnectionHealth(signals({
      lastRun: { status: 'PARTIAL', finishedAt: iso(60_000) }, lastProvenSuccessAt: null,
    }), NOW);
    expect(partial.state).toBe('degraded');
  });

  it('atraso: > janela é 🟡, > 2× janela é 🔴', () => {
    const late = deriveConnectionHealth(signals({ lastProvenSuccessAt: iso(90 * 60_000) }), NOW);
    expect(late.state).toBe('degraded');
    expect(late.reasons).toContain('success-overdue');
    const critical = deriveConnectionHealth(signals({ lastProvenSuccessAt: iso(3 * HOUR) }), NOW);
    expect(critical.state).toBe('action-required');
    expect(critical.reasons).toContain('success-critically-overdue');
  });

  it('última extração INCOMPLETE/PARTIAL é 🟡 mesmo com sucesso anterior (B-12)', () => {
    for (const status of ['INCOMPLETE', 'PARTIAL'] as const) {
      const h = deriveConnectionHealth(signals({
        lastRun: { status, finishedAt: iso(60_000) },
      }), NOW);
      expect(h.state).toBe('degraded');
    }
  });

  it('drift acima do limiar é 🟡; drift não medido não inventa verde nem amarelo', () => {
    expect(deriveConnectionHealth(signals({ driftRatio: 0.05 }), NOW).state).toBe('degraded');
    expect(deriveConnectionHealth(signals({ driftRatio: null }), NOW).state).toBe('healthy');
  });

  it('credencial expirando é 🟡 com ação; desconhecida é unknown', () => {
    const expiring = deriveConnectionHealth(signals({ credentialState: 'expiring' }), NOW);
    expect(expiring.state).toBe('degraded');
    expect(expiring.action).toBe('reconnect');
    expect(deriveConnectionHealth(signals({ credentialState: 'unknown' }), NOW).state).toBe('unknown');
  });

  it('leitura do painel velha é stale e barra o verde, sem mascarar 🔴', () => {
    const stale = deriveConnectionHealth(signals({ observedAt: iso(30 * 60_000) }), NOW);
    expect(stale.state).toBe('stale');
    const red = deriveConnectionHealth(signals({
      observedAt: iso(30 * 60_000), credentialState: 'expired',
    }), NOW);
    expect(red.state).toBe('action-required');
  });

  it('timestamp no futuro e sinal inválido falham fechado (unknown)', () => {
    const future = deriveConnectionHealth(signals({ lastProvenSuccessAt: iso(-HOUR) }), NOW);
    expect(future.state).toBe('unknown');
    expect(future.reasons).toContain('clock-skew');
    expect(deriveConnectionHealth(signals({ observedAt: 'não-é-data' }), NOW).state).toBe('unknown');
    expect(deriveConnectionHealth(signals({ expectedIntervalMs: 0 }), NOW).state).toBe('unknown');
  });

  it('saída é allowlist: campo de credencial/payload na entrada não atravessa', () => {
    const dirty = { ...signals(), token: 'CANARY-SECRET', payload: { email: 'a@b.c' } };
    const h = deriveConnectionHealth(dirty as ConnectionSignals, NOW);
    expect(JSON.stringify(h)).not.toContain('CANARY-SECRET');
    expect(JSON.stringify(h)).not.toContain('a@b.c');
  });

  it('resumo por tenant: contagens, pior estado e isolamento (T-OBS-09)', () => {
    const summary = summarizeTenantHealth('tenant-a', [
      signals(),
      signals({ connectionId: 'conn-2', credentialState: 'expired' }),
      signals({ connectionId: 'conn-3', lastRun: null, lastProvenSuccessAt: null }),
    ], NOW);
    expect(summary.total).toBe(3);
    expect(summary.counts.healthy).toBe(1);
    expect(summary.counts['action-required']).toBe(1);
    expect(summary.counts.empty).toBe(1);
    expect(summary.worst).toBe('action-required');
    expect(() => summarizeTenantHealth('tenant-a', [signals({ tenantId: 'tenant-b' })], NOW))
      .toThrow(/cross-tenant/);
    expect(summarizeTenantHealth('tenant-a', [], NOW).worst).toBeNull();
  });
});
