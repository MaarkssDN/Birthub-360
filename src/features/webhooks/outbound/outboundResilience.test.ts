import { describe, expect, it } from 'vitest';
import { TenantEndpointCircuitBreaker } from './circuitBreaker.js';
import {
  assertValidEventSubscriptions,
  eventMatchesAnySubscription,
  eventMatchesSubscription,
} from './eventSubscription.js';
import { planExportColumns } from './exportColumns.js';

const NOW = 1_767_000_000_000;
const EP = { organizationId: 'org-a', endpointId: 'ep-1' };

describe('circuit breaker por tenant+endpoint', () => {
  it('abre após N falhas retentáveis, adia sem gastar tentativa e sonda em half-open', () => {
    const breaker = new TenantEndpointCircuitBreaker({ failureThreshold: 3, cooldownMs: 60_000 });
    for (let i = 0; i < 3; i += 1) {
      expect(breaker.canAttempt({ ...EP, nowMs: NOW }).allowed).toBe(true);
      breaker.recordOutcome({ ...EP, outcome: 'retryable', nowMs: NOW });
    }
    const denied = breaker.canAttempt({ ...EP, nowMs: NOW + 1_000 });
    expect(denied).toMatchObject({ allowed: false, state: 'open', retryAfterMs: 59_000 });
    // outro tenant/endpoint não é afetado
    expect(
      breaker.canAttempt({ organizationId: 'org-b', endpointId: 'ep-1', nowMs: NOW }).allowed,
    ).toBe(true);
    // half-open: uma sonda só
    expect(breaker.canAttempt({ ...EP, nowMs: NOW + 60_000 })).toMatchObject({
      allowed: true,
      state: 'half-open',
    });
    expect(breaker.canAttempt({ ...EP, nowMs: NOW + 60_000 }).allowed).toBe(false);
    // sonda com sucesso fecha e zera
    expect(breaker.recordOutcome({ ...EP, outcome: 'delivered', nowMs: NOW + 60_100 })).toBe(
      'closed',
    );
    expect(breaker.canAttempt({ ...EP, nowMs: NOW + 60_100 }).allowed).toBe(true);
  });

  it('falha da sonda reabre; permanente não abre; sucesso zera a sequência', () => {
    const breaker = new TenantEndpointCircuitBreaker({ failureThreshold: 2, cooldownMs: 1_000 });
    breaker.recordOutcome({ ...EP, outcome: 'permanent', nowMs: NOW });
    breaker.recordOutcome({ ...EP, outcome: 'permanent', nowMs: NOW });
    expect(breaker.canAttempt({ ...EP, nowMs: NOW }).state).toBe('closed');
    breaker.recordOutcome({ ...EP, outcome: 'retryable', nowMs: NOW });
    breaker.recordOutcome({ ...EP, outcome: 'delivered', nowMs: NOW });
    breaker.recordOutcome({ ...EP, outcome: 'retryable', nowMs: NOW });
    expect(breaker.canAttempt({ ...EP, nowMs: NOW }).state).toBe('closed');
    breaker.recordOutcome({ ...EP, outcome: 'retryable', nowMs: NOW });
    expect(breaker.canAttempt({ ...EP, nowMs: NOW }).state).toBe('open');
    expect(breaker.canAttempt({ ...EP, nowMs: NOW + 1_000 }).allowed).toBe(true);
    expect(breaker.recordOutcome({ ...EP, outcome: 'retryable', nowMs: NOW + 1_000 })).toBe('open');
    expect(() =>
      breaker.canAttempt({ organizationId: '', endpointId: 'ep', nowMs: NOW }),
    ).toThrow();
  });
});

describe('assinatura de eventos', () => {
  it('exato, domínio.* e * casam; domínio não vaza para outro', () => {
    expect(eventMatchesSubscription('lead.created', 'lead.created')).toBe(true);
    expect(eventMatchesSubscription('lead.created', 'lead.*')).toBe(true);
    expect(eventMatchesSubscription('lead.stage.changed', 'lead.*')).toBe(true);
    expect(eventMatchesSubscription('deal.won', 'lead.*')).toBe(false);
    expect(eventMatchesSubscription('deal.won', '*')).toBe(true);
    expect(eventMatchesAnySubscription('call.ended', ['lead.*', 'call.ended'])).toBe(true);
    expect(eventMatchesAnySubscription('call.ended', ['lead.*'])).toBe(false);
  });

  it('padrão inválido é recusado na configuração, não ignorado', () => {
    expect(assertValidEventSubscriptions(['lead.*', 'deal.won', 'lead.*'])).toEqual([
      'lead.*',
      'deal.won',
    ]);
    for (const bad of [
      'lead*',
      '*.created',
      'Lead.Created',
      'lead',
      '',
      'lead..created',
      'lead.*.*',
    ]) {
      expect(() => assertValidEventSubscriptions([bad]), bad).toThrow();
      expect(eventMatchesSubscription('lead.created', bad)).toBe(false);
    }
    expect(() => assertValidEventSubscriptions([])).toThrow();
  });
});

describe('plano de colunas da exportação', () => {
  const catalog = [
    { key: 'nome', defaultIncluded: true },
    { key: 'email', sensitive: true, defaultIncluded: true },
    { key: 'valor', defaultIncluded: true },
    { key: 'observacao' },
  ];

  it('sem pedido exporta padrão não sensível; pedido válido preserva ordem', () => {
    expect(planExportColumns({ catalog })).toEqual(['nome', 'valor']);
    expect(planExportColumns({ catalog, requested: ['valor', 'nome', 'valor'] })).toEqual([
      'valor',
      'nome',
    ]);
  });

  it('coluna fora do catálogo ou sensível sem permissão recusa inteiro', () => {
    expect(() => planExportColumns({ catalog, requested: ['nome', 'senhaHash'] })).toThrow();
    expect(() => planExportColumns({ catalog, requested: ['email'] })).toThrow();
    expect(planExportColumns({ catalog, requested: ['email'], canExportSensitive: true })).toEqual([
      'email',
    ]);
    expect(() => planExportColumns({ catalog: [] })).toThrow();
    expect(() => planExportColumns({ catalog: [{ key: 'nome' }, { key: 'nome' }] })).toThrow();
  });
});
