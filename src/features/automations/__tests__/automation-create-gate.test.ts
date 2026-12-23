import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Automation, AutomationRepository } from '../domain/Automation.js';

vi.mock('../automation-versioning.service.js', () => ({
  automationVersioningService: {
    recordPriorState: vi.fn(),
    buildTimeline: vi.fn(),
    archiveHistoryBeforeDelete: vi.fn(),
  },
}));
vi.mock('../automation-dry-run.service.js', () => ({ dryRunAutomation: vi.fn() }));
vi.mock('../automation-history.service.js', () => ({
  automationHistoryService: { list: vi.fn() },
}));

import { AutomationUseCases } from '../application/AutomationUseCases.js';

const baseAutomation: Automation = {
  id: 'auto-gate-1',
  name: 'Regra G2',
  enabled: false,
  trigger: 'Lead criado',
  conditions: null,
  action: 'Notificar equipe',
  actionConfig: {},
  lastRunAt: null,
  runCount: 0,
  organizationId: 'org-1',
  createdAt: new Date('2026-12-20T00:00:00.000Z'),
  updatedAt: new Date('2026-12-20T00:00:00.000Z'),
};

describe('Governança G2 — criação de automação nasce com enabled: false', () => {
  let createWithVersion: ReturnType<typeof vi.fn>;
  let useCases: AutomationUseCases;

  beforeEach(() => {
    createWithVersion = vi.fn().mockResolvedValue(baseAutomation);
    useCases = new AutomationUseCases({
      createWithVersion,
    } as unknown as AutomationRepository);
  });

  it('força enabled: false na criação mesmo quando o payload solicita enabled: true', async () => {
    const created = await useCases.createAutomation(
      'org-1',
      {
        name: 'Ação externa crítica',
        enabled: true,
        trigger: 'Lead criado',
        action: 'Ligar via SDR de Voz',
        actionConfig: {},
      },
      { userId: 'u-1', email: 'gestor@birthhub360.com.br' },
    );

    expect(created.enabled).toBe(false);
    expect(createWithVersion).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ name: 'Ação externa crítica', enabled: false }),
      { editedByUserId: 'u-1', editedByEmail: 'gestor@birthhub360.com.br', changeReason: 'create' },
    );
  });

  it('nasce com enabled: false quando enabled é omitido no payload', async () => {
    await useCases.createAutomation('org-1', {
      name: 'Regra sem flag enabled',
      trigger: 'Lead mudou de status',
      action: 'Notificar equipe',
      actionConfig: {},
    });

    expect(createWithVersion).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ enabled: false }),
      expect.objectContaining({ changeReason: 'create' }),
    );
  });
});
