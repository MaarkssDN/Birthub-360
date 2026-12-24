import { describe, expect, it, vi } from 'vitest';
import { createInMemoryCadenceEnrollmentStore } from '../../../../tests/mocks/inMemoryCadenceEnrollmentStore.js';
import { prismaMock } from '../../../../tests/mocks/prisma.js';
import { recordOptOut } from '../application/optOutService.js';
import { resumeCadenceRunGuarded } from '../application/resumeCadenceRun.js';
import { pauseCadenceRun, startCadenceRun } from '../domain/cadence.js';
import { hasLeadReplied } from '../infra/hasLeadReplied.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';
import { AdaptiveMultichannelCadenceService } from '../services/adaptiveMultichannelCadence.service.js';

const ORG = 'org-guards-44';
const LEAD = 'lead-guards-44';
const NOW = new Date('2026-12-15T12:00:00Z');

function pausedRun() {
  const run = startCadenceRun({
    id: 'run-guards',
    organizationId: ORG,
    leadId: LEAD,
    sequenceId: 'seq-1',
    startedAt: NOW,
  });
  return pauseCadenceRun(run, NOW);
}

const subjectResolver = {
  async resolve() {
    return { leadId: LEAD, email: 'lead@empresa.com', phoneE164: '+5511999998888' };
  },
};

describe('resumeCadenceRunGuarded — opt-out/resposta durante a pausa', () => {
  it('opt-out registrado durante a pausa encerra em vez de retomar', async () => {
    const optOutRepo = new InMemoryOptOutRepository();
    await recordOptOut(optOutRepo, {
      organizationId: ORG,
      scope: 'whatsapp',
      subject: { leadId: LEAD },
      originChannel: 'whatsapp',
    });
    const updated = await resumeCadenceRunGuarded(
      { optOutRepo, subjectResolver, hasLeadReplied: async () => false },
      ORG,
      pausedRun(),
      ['email', 'whatsapp'],
      NOW,
    );
    expect(updated.status).toBe('stopped');
    expect(updated.stopReason).toBe('opt-out');
  });

  it('resposta desde o início do run encerra; corte temporal é run.startedAt', async () => {
    const seenSince: Date[] = [];
    const updated = await resumeCadenceRunGuarded(
      {
        optOutRepo: new InMemoryOptOutRepository(),
        subjectResolver,
        hasLeadReplied: async (_org, _lead, since) => {
          seenSince.push(since);
          return true;
        },
      },
      ORG,
      pausedRun(),
      ['email'],
      NOW,
    );
    expect(updated.status).toBe('stopped');
    expect(updated.stopReason).toBe('lead-reply');
    expect(seenSince[0]?.getTime()).toBe(NOW.getTime());
  });

  it('sem opt-out nem resposta retoma; run não-pausado é idempotente sem I/O', async () => {
    const hasLeadRepliedFn = vi.fn(async () => false);
    const resumed = await resumeCadenceRunGuarded(
      {
        optOutRepo: new InMemoryOptOutRepository(),
        subjectResolver,
        hasLeadReplied: hasLeadRepliedFn,
      },
      ORG,
      pausedRun(),
      ['email'],
      NOW,
    );
    expect(resumed.status).toBe('active');

    const active = { ...pausedRun(), status: 'active' as const, pausedAt: null };
    const same = await resumeCadenceRunGuarded(
      {
        optOutRepo: new InMemoryOptOutRepository(),
        subjectResolver,
        hasLeadReplied: hasLeadRepliedFn,
      },
      ORG,
      active,
      ['email'],
      NOW,
    );
    expect(same).toBe(active);
    expect(hasLeadRepliedFn).toHaveBeenCalledTimes(1);
  });
});

describe('hasLeadReplied — corte temporal obrigatório', () => {
  it('data inválida falha fechado sem consultar o banco', async () => {
    await expect(hasLeadReplied(ORG, LEAD, new Date('inválida'))).rejects.toThrow(/since/);
  });
});

describe('AdaptiveMultichannelCadenceService — travas de matrícula/passo', () => {
  it('enrollLead bloqueia matrícula com opt-out em canal posterior da cadência', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null as any);
    const optOutRepo = new InMemoryOptOutRepository();
    await recordOptOut(optOutRepo, {
      organizationId: ORG,
      scope: 'voice',
      subject: { leadId: LEAD },
      originChannel: 'voice',
    });
    const service = new AdaptiveMultichannelCadenceService(
      createInMemoryCadenceEnrollmentStore(),
      optOutRepo,
      async () => false,
    );
    await expect(
      service.enrollLead({
        organizationId: ORG,
        cadenceId: 'default-b2b-cadence',
        leadId: LEAD,
        contactEmail: 'lead@empresa.com',
        contactPhone: '+5511999998888',
      }),
    ).rejects.toThrow(/opt-out/);
  });

  it('passo no_reply não executa quando o lead respondeu desde a matrícula', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null as any);
    const store = createInMemoryCadenceEnrollmentStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => true,
    );
    const enrollment = await store.enroll({
      organizationId: ORG,
      cadenceId: 'default-b2b-cadence',
      leadId: LEAD,
      contactEmail: 'lead@empresa.com',
      contactPhone: '+5511999998888',
    });
    // Avança para o passo 2 (whatsapp, condition no_reply).
    await store.update(ORG, enrollment.enrollmentId, { currentStep: 2 });

    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(false);
    expect(result.suppressionReason).toContain('respondeu');
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.status).toBe('completed');
    expect(after?.currentStep).toBe(2);
  });

  it('enrollment pausado não executa passo', async () => {
    prismaMock.lead.findFirst.mockResolvedValue(null as any);
    const store = createInMemoryCadenceEnrollmentStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
    );
    const enrollment = await store.enroll({
      organizationId: ORG,
      cadenceId: 'default-b2b-cadence',
      leadId: LEAD,
      contactEmail: 'lead@empresa.com',
      contactPhone: '+5511999998888',
    });
    await store.update(ORG, enrollment.enrollmentId, { status: 'paused' });

    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(false);
    expect(result.suppressedByOptOut).toBe(false);
  });
});

describe('AdaptiveMultichannelCadenceService — verdade de envio (sem simulação)', () => {
  async function enrolledStore() {
    prismaMock.lead.findFirst.mockResolvedValue(null as any);
    const store = createInMemoryCadenceEnrollmentStore();
    const enrollment = await store.enroll({
      organizationId: ORG,
      cadenceId: 'default-b2b-cadence',
      leadId: LEAD,
      contactEmail: 'lead@empresa.com',
      contactPhone: '+5511999998888',
    });
    return { store, enrollment };
  }

  it('sem dispatcher real: fail-closed, sem messageId fabricado e sem avançar o passo', async () => {
    const { store, enrollment } = await enrolledStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
    );
    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(false);
    expect(result.messageId).toBeUndefined();
    expect(result.suppressionReason).toContain('fail-closed');
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.currentStep).toBe(1);
    expect(after?.status).toBe('active');
  });

  it('com dispatcher real: avança só com identificador do provedor', async () => {
    const { store, enrollment } = await enrolledStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
      async () => ({ messageId: 'provider-real-123' }),
    );
    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(true);
    expect(result.messageId).toBe('provider-real-123');
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.currentStep).toBe(2);
  });

  it('dispatcher sem identificador não prova envio e não avança', async () => {
    const { store, enrollment } = await enrolledStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
      async () => ({}),
    );
    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(false);
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.currentStep).toBe(1);
  });

  // FIX-CADENCIAS-31: messageId/callId só-espaços ou só com caractere
  // invisível é truthy, mas não é prova do provedor — a cadência adaptativa
  // avançava o passo e declarava sucesso com identificador em branco.
  it('FIX-CADENCIAS-31: messageId/callId só-espaços ou só-invisível não prova envio e não avança', async () => {
    const { store, enrollment } = await enrolledStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
      async () => ({ messageId: '   ', callId: '\u200b\ufeff' }),
    );
    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(false);
    expect(result.messageId).toBeUndefined();
    expect(result.callId).toBeUndefined();
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.currentStep).toBe(1);
    expect(after?.status).toBe('active');
  });

  it('FIX-CADENCIAS-31: identificador em branco não bloqueia o válido e bordas/invisível são limpos', async () => {
    const { store, enrollment } = await enrolledStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
      async () => ({ messageId: '\u200b', callId: ' call\u200b-real-123 ' }),
    );
    const result = await service.executeNextStep(enrollment.enrollmentId, ORG);
    expect(result.success).toBe(true);
    expect(result.messageId).toBeUndefined();
    expect(result.callId).toBe('call-real-123');
    const after = await store.get(ORG, enrollment.enrollmentId);
    expect(after?.currentStep).toBe(2);
  });
});
