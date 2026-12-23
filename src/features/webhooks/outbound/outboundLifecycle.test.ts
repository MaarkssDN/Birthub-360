import { describe, expect, it } from 'vitest';
import { planDlqReplay } from './dlqReplay.js';
import { createEndpointHealth, recordEndpointOutcome } from './endpointHealth.js';
import { validateExportWindow } from './exportWindow.js';
import { buildOutboundDeliveryIdempotencyKey } from './idempotency.js';

const NOW = Date.parse('2026-12-16T15:00:00-03:00');

describe('replay auditado da DLQ', () => {
  const entry = {
    organizationId: 'org-a',
    endpointId: 'ep-1',
    eventId: 'evt_1',
    eventType: 'lead.created',
    enqueuedAtMs: NOW - 3_600_000,
    replayCount: 1,
  };

  it('preserva a chave de idempotência original e limita tentativas', () => {
    const plan = planDlqReplay({ entry, expectedOrganizationId: 'org-a', nowMs: NOW });
    expect(plan.idempotencyKey).toBe(
      buildOutboundDeliveryIdempotencyKey({
        organizationId: 'org-a',
        endpointId: 'ep-1',
        eventId: 'evt_1',
      }),
    );
    expect(plan).toMatchObject({ replayNumber: 2, maxAttempts: 3 });
  });

  it('outro tenant, replay esgotado e evento velho são recusados', () => {
    expect(() => planDlqReplay({ entry, expectedOrganizationId: 'org-b', nowMs: NOW })).toThrow();
    expect(() =>
      planDlqReplay({
        entry: { ...entry, replayCount: 3 },
        expectedOrganizationId: 'org-a',
        nowMs: NOW,
      }),
    ).toThrow();
    expect(() =>
      planDlqReplay({
        entry: { ...entry, enqueuedAtMs: NOW - 8 * 86_400_000 },
        expectedOrganizationId: 'org-a',
        nowMs: NOW,
      }),
    ).toThrow();
  });
});

describe('janela de exportação', () => {
  it('janela válida com fuso padrão America/Sao_Paulo', () => {
    const window = validateExportWindow({
      from: '2026-12-01T00:00:00-03:00',
      to: '2026-12-16T00:00:00-03:00',
      nowMs: NOW,
    });
    expect(window).toMatchObject({ timeZone: 'America/Sao_Paulo', spanDays: 15 });
  });

  it('invertida, futura, longa demais e fuso inválido falham', () => {
    expect(() => validateExportWindow({ from: NOW, to: NOW - 1_000, nowMs: NOW })).toThrow();
    expect(() =>
      validateExportWindow({ from: NOW - 86_400_000, to: NOW + 3_600_000, nowMs: NOW }),
    ).toThrow();
    expect(() =>
      validateExportWindow({ from: NOW - 400 * 86_400_000, to: NOW, nowMs: NOW }),
    ).toThrow();
    expect(() =>
      validateExportWindow({
        from: NOW - 86_400_000,
        to: NOW,
        timeZone: 'Marte/Olympus',
        nowMs: NOW,
      }),
    ).toThrow();
    expect(() => validateExportWindow({ from: 'ontem', to: NOW, nowMs: NOW })).toThrow();
  });
});

describe('saúde do endpoint', () => {
  it('desativa após N permanentes seguidos com motivo auditável', () => {
    let health = createEndpointHealth();
    for (let i = 0; i < 3; i += 1) {
      health = recordEndpointOutcome(health, { outcome: 'permanent', nowMs: NOW, threshold: 3 });
    }
    expect(health.disabled).toBe(true);
    expect(health.disabledReason).toContain('3 consecutive permanent');
  });

  it('sucesso zera/reativa; retentável não desativa nem zera', () => {
    let health = createEndpointHealth();
    health = recordEndpointOutcome(health, { outcome: 'permanent', nowMs: NOW, threshold: 2 });
    health = recordEndpointOutcome(health, { outcome: 'retryable', nowMs: NOW, threshold: 2 });
    expect(health).toMatchObject({ consecutivePermanentFailures: 1, disabled: false });
    health = recordEndpointOutcome(health, { outcome: 'permanent', nowMs: NOW, threshold: 2 });
    expect(health.disabled).toBe(true);
    health = recordEndpointOutcome(health, { outcome: 'delivered', nowMs: NOW, threshold: 2 });
    expect(health).toMatchObject({ consecutivePermanentFailures: 0, disabled: false });
  });
});
