import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../../lib/prisma.js';
import { domainEventMesh } from '../../../lib/queue/domainEventMesh.service.js';
import { automationEngine, PermanentAutomationError } from '../automation.engine.js';
import { cadenceIntegrationService } from '../cadenceIntegration.service.js';

vi.mock('../../../lib/queue/redis.js', () => ({
  connection: {},
  queuesEnabled: false,
}));

const assertSafeOutboundUrlMock = vi.fn(async (url: string) => new URL(url));
vi.mock('../../../lib/security/ssrfGuard.js', () => ({
  assertSafeOutboundUrl: (...args: unknown[]) => assertSafeOutboundUrlMock(...(args as [string])),
}));

// buildTriggerIdempotencyKey real (função pura, sha256 estável): a chave de idempotência
// do outbox para "Enrich lead" deriva dela, então o teste valida determinismo de verdade.
vi.mock('../automation-idempotency.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../automation-idempotency.service.js')>();
  return {
    ...actual,
    claimAutomationTrigger: vi.fn().mockResolvedValue('claimed'),
    releaseAutomationTrigger: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../automation-history.service.js', () => ({
  automationHistoryService: {
    record: vi.fn().mockResolvedValue({ id: 'hist-1' }),
  },
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    automation: {
      findMany: vi.fn(),
      findFirst: vi.fn(async ({ where }: any) => ({
        id: where.id,
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      })),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    lead: {
      update: vi.fn(),
      findFirst: vi.fn().mockResolvedValue({ id: 'lead-ok' }),
    },
    activity: {
      create: vi.fn(),
    },
  },
}));

vi.mock('../../../lib/queue/domainEventMesh.service.js', () => ({
  domainEventMesh: {
    publish: vi.fn().mockResolvedValue({ eventId: 'evt-1' }),
  },
}));

describe('AutomationEngine — Extended Actions (P3.1 & P3.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Chamar webhook externo', () => {
    it('dispara fetch com URL, headers e body renderizados', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        statusText: 'OK',
      });
      vi.stubGlobal('fetch', mockFetch);

      const automation = {
        id: 'auto-1',
        name: 'Disparar Webhook',
        action: 'Chamar webhook externo',
        actionConfig: {
          url: 'https://api.empresa.com/webhook/{{status}}',
          method: 'POST',
          secret: 'token-secreto-123',
          body: {
            lead: '{{leadId}}',
            fase: '{{status}}',
          },
        },
      };

      const event = {
        organizationId: 'org-test-1',
        trigger: 'Lead mudou de status' as const,
        entity: 'Lead' as const,
        entityId: 'lead-999',
        data: { leadId: 'lead-999', status: 'Qualificado' },
      };

      await (automationEngine as any).runAction(automation, event);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toBe('https://api.empresa.com/webhook/Qualificado');
      expect(options.method).toBe('POST');
      expect(options.headers['x-automation-secret']).toBe('token-secreto-123');

      vi.unstubAllGlobals();
    });

    it('lança PermanentAutomationError quando url está vazia', async () => {
      const automation = {
        id: 'auto-1',
        name: 'Disparar Webhook Inválido',
        action: 'Chamar webhook externo',
        actionConfig: {},
      };

      const event = {
        organizationId: 'org-test-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-1',
        data: {},
      };

      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
    });

    it('recusa URL insegura (SSRF) sem chamar fetch e sem retry', async () => {
      const mockFetch = vi.fn();
      vi.stubGlobal('fetch', mockFetch);
      assertSafeOutboundUrlMock.mockRejectedValueOnce(
        new Error('Endereço não permitido (host interno/reservado).'),
      );

      const automation = {
        id: 'auto-ssrf',
        name: 'Webhook interno',
        action: 'Chamar webhook externo',
        actionConfig: { url: 'https://169.254.169.254/latest/meta-data/' },
      };
      const event = {
        organizationId: 'org-test-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-1',
        data: {},
      };

      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(mockFetch).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });

    it.each([302, 400, 404])(
      'status %i é permanente (sem retry de POST não-idempotente)',
      async (status) => {
        const mockFetch = vi.fn().mockResolvedValue({ ok: false, status, statusText: 'X' });
        vi.stubGlobal('fetch', mockFetch);
        const automation = {
          id: 'auto-wh-status',
          name: 'Webhook status',
          action: 'Chamar webhook externo',
          actionConfig: { url: 'https://api.empresa.com/hook' },
        };
        const event = {
          organizationId: 'org-1',
          trigger: 'Lead criado' as const,
          entity: 'Lead' as const,
          entityId: 'lead-1',
          data: {},
        };
        await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
          PermanentAutomationError,
        );
        vi.unstubAllGlobals();
      },
    );

    it('status 503 segue transitório (retryável)', async () => {
      const mockFetch = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 503, statusText: 'Unavailable' });
      vi.stubGlobal('fetch', mockFetch);
      const automation = {
        id: 'auto-wh-503',
        name: 'Webhook 503',
        action: 'Chamar webhook externo',
        actionConfig: { url: 'https://api.empresa.com/hook' },
      };
      const event = {
        organizationId: 'org-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-1',
        data: {},
      };
      const err = await (automationEngine as any).runAction(automation, event).catch((e: any) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(PermanentAutomationError);
      vi.unstubAllGlobals();
    });
  });

  describe('Lead de outro tenant (cross-tenant)', () => {
    const event = {
      organizationId: 'org-1',
      trigger: 'Atividade concluída' as const,
      entity: 'Activity' as const,
      entityId: 'act-1',
      data: { leadId: 'lead-de-outra-org' },
    };

    it('Criar atividade recusa lead fora do tenant sem escrever', async () => {
      (prisma.lead.findFirst as any).mockResolvedValueOnce(null);
      const automation = {
        id: 'auto-ct-1',
        name: 'Atividade cross',
        action: 'Criar atividade',
        actionConfig: { type: 'Follow_up', dueInDays: 1 },
      };
      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(prisma.lead.findFirst).toHaveBeenCalledWith({
        where: { id: 'lead-de-outra-org', organizationId: 'org-1' },
        select: { id: true },
      });
      expect(prisma.activity.create).not.toHaveBeenCalled();
    });

    it('Enrich lead recusa lead fora do tenant sem publicar', async () => {
      (prisma.lead.findFirst as any).mockResolvedValueOnce(null);
      const automation = {
        id: 'auto-ct-2',
        name: 'Enrich cross',
        action: 'Enrich lead',
        actionConfig: {},
      };
      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(domainEventMesh.publish).not.toHaveBeenCalled();
    });

    it('Cadência recusa leadId de config fora do tenant sem delegar', async () => {
      (prisma.lead.findFirst as any).mockResolvedValueOnce(null);
      const spy = vi.spyOn(cadenceIntegrationService, 'executeCadenceAction');
      const automation = {
        id: 'auto-ct-3',
        name: 'Cadência cross',
        action: 'Mover para outra etapa de cadência',
        actionConfig: { cadenceId: 'cad-1', action: 'move_to_step', leadId: 'lead-de-outra-org' },
      };
      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });
  });

  describe('Mover para outra etapa de cadência (P3.4)', () => {
    it('delega para cadenceIntegrationService com parâmetros corretos', async () => {
      const spy = vi.spyOn(cadenceIntegrationService, 'executeCadenceAction').mockResolvedValue({
        success: true,
        action: 'move_to_step',
        leadId: 'lead-100',
        cadenceId: 'cad-enterprise',
        details: { currentStep: 2 },
      });

      const automation = {
        id: 'auto-2',
        name: 'Avançar Cadência',
        action: 'Mover para outra etapa de cadência',
        actionConfig: {
          cadenceId: 'cad-enterprise',
          action: 'move_to_step',
          stepIndex: 2,
        },
      };

      const event = {
        organizationId: 'org-1',
        trigger: 'Atividade concluída' as const,
        entity: 'Lead' as const,
        entityId: 'lead-100',
        data: {},
      };

      await (automationEngine as any).runAction(automation, event);

      expect(spy).toHaveBeenCalledWith('org-1', 'lead-100', {
        cadenceId: 'cad-enterprise',
        action: 'move_to_step',
        stepIndex: 2,
      });

      spy.mockRestore();
    });
  });

  describe('Atualizar campo customizado', () => {
    it('atualiza campo em Lead via Prisma com template renderizado', async () => {
      const automation = {
        id: 'auto-3',
        name: 'Atualizar Campo',
        action: 'Atualizar campo customizado',
        actionConfig: {
          entity: 'Lead',
          field: 'title',
          value: 'Qualificado por {{sdrName}}',
        },
      };

      const event = {
        organizationId: 'org-1',
        trigger: 'Lead mudou de status' as const,
        entity: 'Lead' as const,
        entityId: 'lead-200',
        data: { sdrName: 'Ana Paula' },
      };

      await (automationEngine as any).runAction(automation, event);

      expect(prisma.lead.update).toHaveBeenCalledWith({
        where: { id: 'lead-200', organizationId: 'org-1' },
        data: { title: 'Qualificado por Ana Paula' },
      });
    });

    it('recusa campo fora da allowlist (ex.: organizationId) sem escrever', async () => {
      const automation = {
        id: 'auto-3b',
        name: 'Campo proibido',
        action: 'Atualizar campo customizado',
        actionConfig: { entity: 'Lead', field: 'organizationId', value: 'org-outra' },
      };
      const event = {
        organizationId: 'org-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-200',
        data: {},
      };

      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(prisma.lead.update).not.toHaveBeenCalled();
    });

    it('recusa entidade não suportada em vez de no-op silencioso', async () => {
      const automation = {
        id: 'auto-3c',
        name: 'Entidade errada',
        action: 'Atualizar campo customizado',
        actionConfig: { entity: 'Company', field: 'title', value: 'x' },
      };
      const event = {
        organizationId: 'org-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-200',
        data: {},
      };

      await expect((automationEngine as any).runAction(automation, event)).rejects.toThrow(
        PermanentAutomationError,
      );
      expect(prisma.lead.update).not.toHaveBeenCalled();
    });
  });

  describe('Enrich lead', () => {
    it('publica evento no domainEventMesh para enriquecimento assíncrono', async () => {
      const automation = {
        id: 'auto-4',
        name: 'Enriquecer Lead Criado',
        action: 'Enrich lead',
        actionConfig: {},
      };

      const event = {
        organizationId: 'org-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-300',
        data: {},
      };

      await (automationEngine as any).runAction(automation, event);

      expect(domainEventMesh.publish).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'LEAD_ENRICHMENT_REQUESTED',
          organizationId: 'org-1',
          aggregateId: 'lead-300',
        }),
        expect.objectContaining({
          idempotencyKey: expect.stringMatching(/^lead-enrichment:[0-9a-f]{64}$/),
        }),
      );
    });

    it('idempotencyKey é determinística: mesmo evento → mesma chave; evento distinto → chave distinta', async () => {
      const automation = {
        id: 'auto-4',
        name: 'Enriquecer Lead Criado',
        action: 'Enrich lead',
        actionConfig: {},
      };
      const event = {
        organizationId: 'org-1',
        trigger: 'Lead criado' as const,
        entity: 'Lead' as const,
        entityId: 'lead-300',
        data: { status: 'Novo' },
      };

      await (automationEngine as any).runAction(automation, event);
      const key1 = (domainEventMesh.publish as any).mock.calls.at(-1)[1].idempotencyKey;

      // Retry da mesma ação sobre o mesmo evento de gatilho → mesma chave (dedup na outbox).
      await (automationEngine as any).runAction(automation, event);
      const key2 = (domainEventMesh.publish as any).mock.calls.at(-1)[1].idempotencyKey;
      expect(key2).toBe(key1);

      // Evento de gatilho genuinamente distinto (outro status) → chave distinta.
      await (automationEngine as any).runAction(automation, {
        ...event,
        data: { status: 'Qualificado' },
      });
      const key3 = (domainEventMesh.publish as any).mock.calls.at(-1)[1].idempotencyKey;
      expect(key3).not.toBe(key1);
    });
  });

  describe('Gatilhos estendidos sem colisão com Postgres Enum', () => {
    it('não consulta o banco com enum inválido quando o trigger é estendido', async () => {
      const event = {
        organizationId: 'org-1',
        trigger: 'Deal mudou de estágio' as any,
        entity: 'Deal' as const,
        entityId: 'deal-10',
        data: { stage: 'Negociação' },
      };

      const result = await automationEngine.handle(event);

      // Deve retornar 0 sem lançar erro de sintaxe de enum no prisma
      expect(result).toBe(0);
      expect(prisma.automation.findMany).not.toHaveBeenCalled();
    });
  });
});
