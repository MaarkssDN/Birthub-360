import { beforeEach, describe, expect, it } from 'vitest';
import { createInMemoryCadenceEnrollmentStore } from '../../../../tests/mocks/inMemoryCadenceEnrollmentStore.js';
import { prismaMock } from '../../../../tests/mocks/prisma.js';
import { recordOptOut } from '../application/optOutService.js';
import { InMemoryOptOutRepository } from '../infra/InMemoryOptOutRepository.js';
import { AdaptiveMultichannelCadenceService } from '../services/adaptiveMultichannelCadence.service.js';

/**
 * FIX-CADENCIAS-38: campo máquina copiado (fullwidth/zero-width) na cadência
 * adaptativa não contorna a trava de consentimento (R626-2, sem bypass) —
 * cadenceId na variante esvaziava a lista de passos e a matrícula nascia sem
 * checagem de opt-out; tenant/lead só-invisível declarava halt sem gravar.
 */
describe('AdaptiveMultichannelCadenceService — artefato de cópia (FIX-CADENCIAS-38)', () => {
  const ORG = 'org-1';
  const LEAD = 'lead-1';

  beforeEach(() => {
    prismaMock.lead.findFirst.mockReset();
    prismaMock.lead.findFirst.mockResolvedValue(null as any);
  });

  it('matrícula com tenant/cadência/lead copiados casa a forma limpa e o opt-out bloqueia', async () => {
    const optOutRepo = new InMemoryOptOutRepository();
    await recordOptOut(optOutRepo, {
      organizationId: ORG,
      scope: 'global',
      subject: { leadId: LEAD },
      originChannel: 'whatsapp',
    });
    const store = createInMemoryCadenceEnrollmentStore();
    const service = new AdaptiveMultichannelCadenceService(store, optOutRepo, async () => false);

    await expect(
      service.enrollLead({
        organizationId: 'ｏｒｇ-１\ufeff',
        cadenceId: 'ｄｅｆａｕｌｔ-ｂ２ｂ-ｃａｄｅｎｃｅ',
        leadId: 'ｌｅａｄ-１\u200b',
        contactEmail: 'ｌｅａｄ＠ｅｍｐｒｅｓａ．ｃｏｍ',
        contactPhone: '',
      }),
    ).rejects.toThrow(/opt-out/);
    expect(store.rows.size).toBe(0);
  });

  it('matrícula copiada sem opt-out grava tenant/cadência/lead/contato na forma limpa', async () => {
    const store = createInMemoryCadenceEnrollmentStore();
    const service = new AdaptiveMultichannelCadenceService(
      store,
      new InMemoryOptOutRepository(),
      async () => false,
    );

    const enrollment = await service.enrollLead({
      organizationId: 'ｏｒｇ-１\ufeff',
      cadenceId: 'ｄｅｆａｕｌｔ-ｂ２ｂ-ｃａｄｅｎｃｅ',
      leadId: 'ｌｅａｄ-１\u200b',
      contactEmail: 'ｌｅａｄ＠ｅｍｐｒｅｓａ．ｃｏｍ',
      contactPhone: '（１１） ９８７６５-４３２１',
    });

    expect(enrollment).toMatchObject({
      organizationId: ORG,
      cadenceId: 'default-b2b-cadence',
      leadId: LEAD,
      contactEmail: 'lead@empresa.com',
      contactPhone: '(11) 98765-4321',
    });
  });

  it('registerOptOutAndHalt copiado para a matrícula limpa; só-invisível nunca declara halt', async () => {
    const optOutRepo = new InMemoryOptOutRepository();
    const store = createInMemoryCadenceEnrollmentStore();
    const service = new AdaptiveMultichannelCadenceService(store, optOutRepo, async () => false);
    const enrollment = await store.enroll({
      organizationId: ORG,
      cadenceId: 'default-b2b-cadence',
      leadId: LEAD,
      contactEmail: 'lead@empresa.com',
      contactPhone: '',
    });

    await expect(
      service.registerOptOutAndHalt({
        organizationId: '\u200b\ufeff',
        leadId: LEAD,
        channelSource: 'whatsapp',
        reason: 'STOP',
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(
      service.registerOptOutAndHalt({
        organizationId: ORG,
        leadId: '\u200b\ufeff',
        channelSource: 'whatsapp',
        reason: 'STOP',
      }),
    ).rejects.toThrow(/leadId/);
    expect((await store.get(ORG, enrollment.enrollmentId))?.status).toBe('active');

    const halted = await service.registerOptOutAndHalt({
      organizationId: 'ｏｒｇ-１\ufeff',
      leadId: 'ｌｅａｄ-１\u200b',
      channelSource: 'ｗｈａｔｓａｐｐ' as never,
      reason: 'STOP',
    });
    expect(halted.halted).toBe(true);
    expect((await store.get(ORG, enrollment.enrollmentId))?.status).toBe('opted_out');
    await expect(service.isLeadOptedOut(ORG, LEAD)).resolves.toBe(true);
    // Sem tenant/lead real não há prova de elegibilidade: fail-closed.
    await expect(service.isLeadOptedOut('\u200b\ufeff', LEAD)).resolves.toBe(true);
    await expect(service.isLeadOptedOut(ORG, '\u200b\ufeff')).resolves.toBe(true);
  });

  it('passo de matrícula legada com status/cadência copiados não conclui em falso nem dispara', async () => {
    const optOutRepo = new InMemoryOptOutRepository();
    await recordOptOut(optOutRepo, {
      organizationId: ORG,
      scope: 'global',
      subject: { leadId: LEAD },
      originChannel: 'email',
    });
    const store = createInMemoryCadenceEnrollmentStore();
    const legacy = await store.enroll({
      organizationId: ORG,
      cadenceId: 'ｄｅｆａｕｌｔ-ｂ２ｂ-ｃａｄｅｎｃｅ',
      leadId: 'ｌｅａｄ-１\u200b',
      contactEmail: 'ｌｅａｄ＠ｅｍｐｒｅｓａ．ｃｏｍ',
      contactPhone: '',
    });
    await store.update(ORG, legacy.enrollmentId, { status: 'ａｃｔｉｖｅ' as never });
    const service = new AdaptiveMultichannelCadenceService(store, optOutRepo, async () => false);

    const result = await service.executeNextStep(
      ` ${legacy.enrollmentId}\u200b`,
      'ｏｒｇ-１\ufeff',
    );
    expect(result.suppressedByOptOut).toBe(true);
    expect(result.success).toBe(false);
    expect((await store.get(ORG, legacy.enrollmentId))?.status).toBe('opted_out');
  });
});
