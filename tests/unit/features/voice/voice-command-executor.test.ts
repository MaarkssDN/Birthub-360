import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  VoiceCommandExecutorService,
  voiceCommandExecutorService,
} from '../../../../src/features/voice/voice-command-executor.service.js';
import { prisma } from '../../../../src/lib/prisma.js';
import { recordOptOut } from '../../../../src/features/integrations/birth-voice/callSuppression.service.js';
import type { VoiceCommandRequest } from '../../../../src/features/voice/types.js';

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    activity: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
    lead: {
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

vi.mock('../../../../src/lib/audit/audit.service.js', () => ({
  AuditService: {
    log: vi.fn().mockResolvedValue({ id: 'audit-1' }),
  },
}));

vi.mock('../../../../src/features/integrations/birth-voice/callSuppression.service.js', () => ({
  recordOptOut: vi.fn().mockResolvedValue(true),
}));

describe('VoiceCommandExecutorService (B-07 Elimination)', () => {
  const organizationId = 'org-123';
  const leadId = 'lead-456';
  const sessionId = 'session-789';

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: leadId } as any);
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(null);
    vi.mocked(recordOptOut).mockResolvedValue(true);
  });

  it('should execute SCHEDULE_MEETING command with real Activity and audit log', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({
      id: 'act-meeting-1',
      organizationId,
      leadId,
      type: 'Reuniao' as never,
      status: 'Agendada' as never,
    } as any);

    const command: VoiceCommandRequest = {
      id: 'cmd-1',
      sessionId,
      organizationId,
      leadId,
      type: 'SCHEDULE_MEETING',
      parameters: {
        scheduledAt: '2027-10-15T14:00:00.000Z',
        title: 'Demonstração do Produto',
        notes: 'Lead demonstrou interesse em plano enterprise.',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(true);
    expect(result.verified).toBe(true);
    expect(result.type).toBe('SCHEDULE_MEETING');
    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId,
          leadId,
          type: 'Reuniao',
          status: 'Agendada',
          owner: 'SDR de Voz com IA',
        }),
      }),
    );
  });

  it('should reject SCHEDULE_MEETING if leadId is missing without claiming false success', async () => {
    const command: VoiceCommandRequest = {
      id: 'cmd-2',
      sessionId,
      organizationId,
      type: 'SCHEDULE_MEETING',
      parameters: {
        scheduledAt: '2027-10-15T14:00:00.000Z',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.error).toBe('MISSING_LEAD_ID');
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('should execute QUALIFY_LEAD command and update score in database', async () => {
    vi.mocked(prisma.lead.updateMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-qual-1' } as any);

    const command: VoiceCommandRequest = {
      id: 'cmd-3',
      sessionId,
      organizationId,
      leadId,
      type: 'QUALIFY_LEAD',
      parameters: {
        confirmed: true,
        score: 95,
        reason: 'Decisor com orçamento aprovado',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(true);
    expect(result.verified).toBe(true);
    expect(prisma.lead.updateMany).toHaveBeenCalledWith({
      where: { id: leadId, organizationId },
      data: expect.objectContaining({ score: 95 }),
    });
  });

  it('QUALIFY_LEAD sem score explícito não inventa nota', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-qual-noscore',
      sessionId,
      organizationId,
      leadId,
      type: 'QUALIFY_LEAD',
      parameters: { confirmed: true },
      timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('MISSING_SCORE');
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
  });

  it('QUALIFY_LEAD com score fracionário falha sem gravar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-qual-frac', sessionId, organizationId, leadId,
      type: 'QUALIFY_LEAD', parameters: { confirmed: true, score: 87.5 }, timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('INVALID_SCORE');
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
  });

  it('should execute OPT_OUT command and suppress phone number', async () => {
    const command: VoiceCommandRequest = {
      id: 'cmd-4',
      sessionId,
      organizationId,
      leadId,
      type: 'OPT_OUT',
      parameters: {
        confirmed: true,
        phone: '+5511999998888',
        reason: 'Contato pediu para não ligar mais',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(true);
    expect(result.verified).toBe(true);
    expect(recordOptOut).toHaveBeenCalledWith({
      organizationId,
      phone: '+5511999998888',
      source: 'call-opt-out',
      reason: 'Contato pediu para não ligar mais',
      leadId,
    });
  });

  it('should execute SEND_PROPOSAL command and record email activity', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-prop-1' } as any);

    const command: VoiceCommandRequest = {
      id: 'cmd-5',
      sessionId,
      organizationId,
      leadId,
      type: 'SEND_PROPOSAL',
      parameters: {
        title: 'Proposta Birthub 360 Enterprise',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(true);
    // Só a solicitação foi registrada; proposta não foi enviada.
    expect(result.verified).toBe(false);
    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          type: 'Email',
          status: 'Pendente',
        }),
      }),
    );
  });

  it('should reject TRANSFER_CALL in simulation mode without claiming execution (B-07)', async () => {
    const command: VoiceCommandRequest = {
      id: 'cmd-transfer-sim',
      sessionId,
      organizationId,
      leadId,
      type: 'TRANSFER_CALL',
      parameters: {
        targetExtension: '202',
        simulation: true,
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.simulated).toBe(true);
    expect(result.error).toBe('EXECUTOR_SIMULATION_NOT_ALLOWED');
  });

  it('should fail-closed on TRANSFER_CALL when no real SIP executor is connected (B-07)', async () => {
    const command: VoiceCommandRequest = {
      id: 'cmd-transfer-real',
      sessionId,
      organizationId,
      leadId,
      type: 'TRANSFER_CALL',
      parameters: {
        targetExtension: '202',
      },
      timestamp: new Date(),
    };

    const result = await voiceCommandExecutorService.executeCommand(command);

    expect(result.executed).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.simulated).toBe(true);
    expect(result.error).toBe('TRANSFER_CALL_EXECUTOR_NOT_CONNECTED');
  });

  it('TRANSFER_CALL sem ramal real não fabrica ramal 100', async () => {
    for (const targetExtension of [undefined, '', '   ', 100]) {
      const result = await voiceCommandExecutorService.executeCommand({
        id: 'cmd-transfer-no-extension',
        sessionId,
        organizationId,
        leadId,
        type: 'TRANSFER_CALL',
        parameters: { targetExtension },
        timestamp: new Date(),
      });
      expect(result.executed).toBe(false);
      expect(result.verified).toBe(false);
      expect(result.error).toBe('MISSING_TARGET_EXTENSION');
      expect(result.message).not.toContain('ramal 100');
      expect(result.data?.targetExtension).toBeUndefined();
    }
  });

  it('QUALIFY_LEAD com count=0 (lead fora do tenant) falha honestamente', async () => {
    vi.mocked(prisma.lead.updateMany).mockResolvedValue({ count: 0 });
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-qual-0', sessionId, organizationId, leadId, type: 'QUALIFY_LEAD',
      parameters: { confirmed: true, score: 90 }, timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('LEAD_NOT_IN_TENANT');
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('OPT_OUT sem confirmação ativa não executa', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-opt-noconf', sessionId, organizationId, leadId, type: 'OPT_OUT',
      parameters: { phone: '+5511999998888' }, timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('CONFIRMATION_REQUIRED');
    expect(recordOptOut).not.toHaveBeenCalled();
  });

  it('OPT_OUT com recordOptOut=false não declara sucesso', async () => {
    vi.mocked(recordOptOut).mockResolvedValue(false);
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-opt-false', sessionId, organizationId, leadId, type: 'OPT_OUT',
      parameters: { confirmed: true, phone: '123' }, timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('OPT_OUT_NOT_RECORDED');
  });

  it('SCHEDULE_MEETING sem data explícita não inventa horário', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-sched-nodate', sessionId, organizationId, leadId, type: 'SCHEDULE_MEETING',
      parameters: {}, timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('MISSING_SCHEDULED_AT');
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('retry com mesmo commandId não duplica atividade (idempotente)', async () => {
    vi.mocked(prisma.activity.findFirst).mockResolvedValue({ id: 'act-prev' } as any);
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-dup', sessionId, organizationId, leadId, type: 'SCHEDULE_MEETING',
      parameters: { scheduledAt: '2027-10-15T14:00:00.000Z' }, timestamp: new Date(),
    });
    expect(result.executed).toBe(true);
    expect(result.data).toMatchObject({ activityId: 'act-prev', duplicate: true });
    expect(prisma.activity.create).not.toHaveBeenCalled();
  });

  it('executor pendurado retorna EXECUTION_TIMEOUT_UNKNOWN sem falso sucesso', async () => {
    vi.mocked(prisma.lead.findFirst).mockImplementation(() => new Promise(() => {}) as any);
    const svc = new VoiceCommandExecutorService(10);
    const result = await svc.executeCommand({
      id: 'cmd-timeout', sessionId, organizationId, leadId,
      type: 'SCHEDULE_MEETING',
      parameters: { scheduledAt: '2027-10-15T14:00:00.000Z' },
      timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.verified).toBe(false);
    expect(result.error).toBe('EXECUTION_TIMEOUT_UNKNOWN');
  });
  it('timeoutMs inválido cai no padrão e não estoura de imediato', async () => {
    const svc = new VoiceCommandExecutorService(60_001);
    const result = await svc.executeCommand({
      id: 'cmd-timeout-invalid', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS', parameters: { confirmed: true }, timestamp: new Date(),
    });
    expect(result.error).toBe('MISSING_STATUS');
    const badId = await svc.executeCommand({
      id: 'x'.repeat(201), sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS', parameters: { confirmed: true }, timestamp: new Date(),
    });
    expect(badId.error).toBe('INVALID_COMMAND_ID');
  });

  it('UPDATE_STATUS sem status explícito não inventa Em_Contato', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-status-missing', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true },
      timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('MISSING_STATUS');
  });

  it('UPDATE_STATUS com status fora do enum falha sem gravar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-status-invalid', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Inventado Agora' },
      timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('INVALID_STATUS');
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
  });

  it('title não-string não vira observação [object Object]', async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: leadId } as any);
    vi.mocked(prisma.activity.findFirst).mockResolvedValue(null as any);
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-x' } as any);
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-title-obj', sessionId, organizationId, leadId,
      type: 'SCHEDULE_MEETING',
      parameters: { scheduledAt: '2027-10-15T14:00:00.000Z', title: { x: 1 }, notes: 'n'.repeat(5000) },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(true);
    const data = vi.mocked(prisma.activity.create).mock.calls.at(-1)?.[0].data as any;
    expect(data.observations).not.toContain('[object Object]');
    expect(data.observations.length).toBeLessThan(1300);
  });

  it('SCHEDULE_MEETING no passado não agenda', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-sched-past', sessionId, organizationId, leadId,
      type: 'SCHEDULE_MEETING',
      parameters: { scheduledAt: '2020-01-01T10:00:00.000Z' },
      timestamp: new Date(),
    });
    expect(result.executed).toBe(false);
    expect(result.error).toBe('SCHEDULED_AT_IN_PAST');
  });

  it('sessionId longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-session-long', sessionId: 's'.repeat(201), organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Novo' },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
    expect(result.error).toBe('INVALID_COMMAND_ID');
  });

  it('organizationId longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-org-long', sessionId, organizationId: 'o'.repeat(201), leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Novo' },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
    expect(result.error).toBe('INVALID_COMMAND_ID');
  });

  it('leadId longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-lead-long', sessionId, organizationId, leadId: 'l'.repeat(201),
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Novo' },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('timestamp inválido falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-ts-bad', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Novo' },
      timestamp: new Date('invalid'),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('texto muito longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-text-long', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { confirmed: true, status: 'Novo' },
      timestamp: new Date(),
      rawText: 'x'.repeat(10000),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetros array falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-array', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: [],
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetros com muitas chaves falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-keys', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`k${i}`, i])),
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('valor de parâmetro muito longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-value', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: 'x'.repeat(2001) },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('chave de parâmetro longa falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-key', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { ['x'.repeat(201)]: 'v' },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro aninhado longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-nested', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: { value: 'x'.repeat(2001) } },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro array aninhado longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-array-nested', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: ['x'.repeat(2001)] },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro objeto aninhado longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-object-nested', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: { value: 'x'.repeat(2001) } },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro profundo longo falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-deep', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: { a: { b: { c: 'x'.repeat(2001) } } } },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro número infinito falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-number', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: Number.POSITIVE_INFINITY },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro NaN falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-nan', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: Number.NaN },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro booleano falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-boolean', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: true },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro null falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-null', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: null },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro undefined falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-undefined', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: undefined },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro bigint falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-bigint', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: 10n },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro symbol falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-symbol', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: Symbol('x') },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro function falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-function', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: () => 'x' },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro Date falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-date', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new Date() },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro RegExp falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-regexp', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: /x/ },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro Promise falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-promise', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: Promise.resolve('x') },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro Map falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-map', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new Map([['x', 1]]) },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro Set falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-set', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new Set(['x']) },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro WeakMap falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-weakmap', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new WeakMap() },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro WeakSet falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-weakset', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new WeakSet() },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });

  it('parâmetro Error falha sem executar', async () => {
    const result = await voiceCommandExecutorService.executeCommand({
      id: 'cmd-params-error', sessionId, organizationId, leadId,
      type: 'UPDATE_STATUS',
      parameters: { status: new Error('x') },
      timestamp: new Date(),
    } as any);
    expect(result.executed).toBe(false);
  });
});
