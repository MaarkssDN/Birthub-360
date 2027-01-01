import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendEmailMock = vi.fn();
const noteCreateMock = vi.fn();
const activityCreateMock = vi.fn();

const { FakeMailerNotConfiguredError } = vi.hoisted(() => ({
  FakeMailerNotConfiguredError: class FakeMailerNotConfiguredError extends Error {},
}));

vi.mock('@/lib/email/mailer', () => ({
  sendEmail: (...args: unknown[]) => sendEmailMock(...args),
  effectiveFromEmail: () => 'vendas@empresa.com',
  MailerNotConfiguredError: FakeMailerNotConfiguredError,
}));

const recordSentEmailMock = vi.fn();
vi.mock('@/lib/integrations/email/outboundEmailLog', () => ({
  recordSentEmailBestEffort: (...args: unknown[]) => recordSentEmailMock(...args),
}));

const sendWhatsAppMessageMock = vi.fn();
const leadFindFirstMock = vi.fn();

vi.mock('@/lib/prisma', () => ({
  prisma: {
    aIPendingAction: { update: vi.fn() },
    lead: { findFirst: (...args: unknown[]) => leadFindFirstMock(...args) },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock('@/shared/di/container', () => ({
  container: {
    resolve: (name: string) => {
      if (name === 'NoteUseCases')
        return { createNote: (...args: unknown[]) => noteCreateMock(...args) };
      if (name === 'WhatsAppSenderPort')
        return { sendWhatsAppMessage: (...args: unknown[]) => sendWhatsAppMessageMock(...args) };
      return undefined;
    },
  },
}));

vi.mock('@/features/activities/services/activity.service', () => ({
  activityService: { create: (...args: unknown[]) => activityCreateMock(...args) },
}));

const notificationCreateMock = vi.fn();
vi.mock('@/features/notifications/notification.service', () => ({
  notificationService: { create: (...args: unknown[]) => notificationCreateMock(...args) },
}));

// FIX-CADENCIAS-43: execução de send_email/send_sms consulta o opt-out
// centralizado antes de enviar — sem registro, não bloqueia.
vi.mock('@/shared/infra/PrismaOptOutRepository', () => ({
  prismaOptOutRepository: { findMatches: vi.fn(async () => []) },
}));

import { prisma } from '@/lib/prisma';
import { executeAction, executeAndRecord } from '../aiPendingAction.service.js';

const updateMock = prisma.aIPendingAction as unknown as { update: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.clearAllMocks();
  updateMock.update.mockResolvedValue({});
  leadFindFirstMock.mockResolvedValue(null);
  notificationCreateMock.mockReset();
  sendWhatsAppMessageMock.mockReset();
});

const emailAction = {
  id: 'act-1',
  action: 'send_email',
  payload: { to: 'lead@empresa.com', subject: 'Proposta', body: 'Olá, tudo bem?' },
  organizationId: 'org-1',
};

describe('executeAction', () => {
  it('envia e-mail quando o SMTP está configurado', async () => {
    sendEmailMock.mockResolvedValue({ messageId: '<smtp-1@mailer>' });
    recordSentEmailMock.mockResolvedValue('recorded');

    const result = await executeAction(emailAction);

    expect(sendEmailMock).toHaveBeenCalledWith({
      to: 'lead@empresa.com',
      subject: 'Proposta',
      text: 'Olá, tudo bem?',
    });
    expect(result).toEqual({ sent: true });
    // F1 (Agente 55): envio de IA aprovada entra no histórico outbound.
    expect(recordSentEmailMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        messageId: '<smtp-1@mailer>',
        fallbackKey: 'ai-action:act-1',
        toEmail: 'lead@empresa.com',
      }),
    );
  });

  it('reporta not_configured sem lançar quando não há SMTP', async () => {
    sendEmailMock.mockRejectedValue(new FakeMailerNotConfiguredError('sem SMTP_HOST'));

    expect(await executeAction(emailAction)).toEqual({ sent: false, reason: 'not_configured' });
  });

  it('reporta send_failed quando a execução concreta falha', async () => {
    sendEmailMock.mockRejectedValue(new Error('timeout de conexão'));

    expect(await executeAction(emailAction)).toEqual({ sent: false, reason: 'send_failed' });
  });

  it('rejeita tipo de ação desconhecido', async () => {
    const result = await executeAction({
      id: 'act-2',
      action: 'call_lead',
      payload: {},
      organizationId: 'org-1',
    });

    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(sendEmailMock).not.toHaveBeenCalled();
  });

  it('rejeita payload de e-mail incompleto', async () => {
    const result = await executeAction({
      id: 'act-3',
      action: 'send_email',
      payload: { to: 'lead@empresa.com' },
      organizationId: 'org-1',
    });

    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
  });

  it('salva recomendação do enxame como nota auditável', async () => {
    noteCreateMock.mockResolvedValue({ id: 'note-1' });

    const result = await executeAction({
      id: 'act-4',
      action: 'swarm_recommendation',
      organizationId: 'org-1',
      payload: {
        leadId: 'lead-1',
        synthesis: 'Acionar o decisor hoje.',
        triggerDetail: 'Proposta parada.',
      },
    });

    expect(result).toEqual({ sent: true });
    expect(noteCreateMock).toHaveBeenCalledWith(
      'org-1',
      'lead',
      'lead-1',
      expect.objectContaining({
        author: 'Enxame de IA da Birth Hub 360',
        content: expect.stringContaining('Acionar o decisor hoje.'),
      }),
    );
  });

  it('cria follow-up interno com payload tipado, usando owner explícito quando informado', async () => {
    activityCreateMock.mockResolvedValue({ id: 'activity-1' });

    const result = await executeAction({
      id: 'act-5',
      action: 'create_follow_up',
      organizationId: 'org-1',
      payload: {
        leadId: 'lead-1',
        date: '2026-08-10T13:00:00.000Z',
        observations: 'Retomar proposta.',
        owner: 'Maria Souza',
      },
    });

    expect(result).toEqual({ sent: true });
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(activityCreateMock).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        leadId: 'lead-1',
        type: 'Follow-up',
        status: 'Pendente',
        owner: 'Maria Souza',
      }),
    );
  });

  it('sem owner explícito, resolve o responsável real a partir do Lead.owner', async () => {
    activityCreateMock.mockResolvedValue({ id: 'activity-1' });
    leadFindFirstMock.mockResolvedValue({ owner: 'João Pereira' });

    const result = await executeAction({
      id: 'act-6',
      action: 'create_follow_up',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', date: '2026-08-10T13:00:00.000Z' },
    });

    expect(result).toEqual({ sent: true });
    expect(leadFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      select: { owner: true },
    });
    expect(activityCreateMock).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        owner: 'João Pereira',
      }),
    );
  });

  it('sem owner explícito e sem Lead.owner, reporta missing_owner em vez de fabricar responsável', async () => {
    leadFindFirstMock.mockResolvedValue({ owner: null });

    const result = await executeAction({
      id: 'act-7',
      action: 'create_follow_up',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', date: '2026-08-10T13:00:00.000Z' },
    });

    expect(result).toEqual({ sent: false, reason: 'missing_owner' });
    expect(activityCreateMock).not.toHaveBeenCalled();
  });
});

describe('executeAndRecord', () => {
  it('marca execução e telemetria quando a ação dá certo', async () => {
    sendEmailMock.mockResolvedValue(undefined);

    await executeAndRecord(emailAction);

    expect(updateMock.update).toHaveBeenCalledWith({
      where: { id: 'act-1' },
      data: expect.objectContaining({
        executed: true,
        executionError: null,
        attempts: { increment: 1 },
      }),
    });
  });

  it('registra falha e tentativa sem marcar como executado', async () => {
    sendEmailMock.mockRejectedValue(new Error('timeout'));

    await executeAndRecord(emailAction);

    expect(updateMock.update).toHaveBeenCalledWith({
      where: { id: 'act-1' },
      data: expect.objectContaining({
        executionError: 'Falha ao executar a ação autônoma.',
        attempts: { increment: 1 },
      }),
    });
  });

  it('trava 6 do modo full (SMTP configurado): sem SMTP, a ação NUNCA é marcada como executada — fica registrada para tratamento supervisionado', async () => {
    sendEmailMock.mockRejectedValue(new FakeMailerNotConfiguredError('SMTP_HOST ausente'));

    const result = await executeAndRecord(emailAction);

    expect(result).toEqual({ sent: false, reason: 'not_configured' });
    const [[callArgs]] = updateMock.update.mock.calls;
    // `executed` nunca aparece como `true` neste payload — não fabricamos um envio que não
    // aconteceu. A UI (AIPendingActions.tsx) usa isso para continuar oferecendo o fallback
    // manual em vez de considerar a ação concluída.
    expect(callArgs.data.executed).not.toBe(true);
    expect(callArgs.data.attempts).toEqual({ increment: 1 });
  });

  it('registra motivo específico quando o follow-up não tem responsável real resolvível', async () => {
    leadFindFirstMock.mockResolvedValue(null);

    const result = await executeAndRecord({
      id: 'act-8',
      action: 'create_follow_up',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', date: '2026-08-10T13:00:00.000Z' },
    });

    expect(result).toEqual({ sent: false, reason: 'missing_owner' });
    expect(activityCreateMock).not.toHaveBeenCalled();
    expect(updateMock.update).toHaveBeenCalledWith({
      where: { id: 'act-8' },
      data: expect.objectContaining({
        executionError:
          'Lead sem responsável real definido no CRM — informe o responsável explicitamente para executar esta ação.',
        attempts: { increment: 1 },
      }),
    });
  });

  // GOV-13 (Agente 13): contraparte de execução do `notify_team` proposto pelo OpsAgent
  // (`agents/opsPendingActions.tool.ts`) — o OpsAgent não chama mais `notificationService.create`
  // direto do tool-calling; a notificação só sai de fato quando um humano aprova esta ação.
  it('notifica a equipe quando aprovado, com payload tipado', async () => {
    notificationCreateMock.mockResolvedValue({ id: 'notif-1' });

    const result = await executeAction({
      id: 'act-9',
      action: 'notify_team',
      organizationId: 'org-1',
      payload: {
        title: 'Risco de churn detectado',
        body: 'Cliente sem contato há 20 dias.',
        kind: 'Alerta',
        leadId: 'lead-1',
      },
    });

    expect(result).toEqual({ sent: true });
    expect(notificationCreateMock).toHaveBeenCalledWith({
      organizationId: 'org-1',
      title: 'Risco de churn detectado',
      body: 'Cliente sem contato há 20 dias.',
      kind: 'Alerta',
      entity: 'Lead',
      entityId: 'lead-1',
    });
  });

  it('rejeita notify_team sem título', async () => {
    const result = await executeAction({
      id: 'act-10',
      action: 'notify_team',
      organizationId: 'org-1',
      payload: { body: 'sem título' },
    });

    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(notificationCreateMock).not.toHaveBeenCalled();
  });

  it('reporta send_failed quando notificationService.create falha silenciosamente (retorna null)', async () => {
    notificationCreateMock.mockResolvedValue(null);

    const result = await executeAction({
      id: 'act-11',
      action: 'notify_team',
      organizationId: 'org-1',
      payload: { title: 'Alerta' },
    });

    expect(result).toEqual({ sent: false, reason: 'send_failed' });
  });

  // Negociador de IA em segundo plano (item 3): envia a réplica real via WhatsApp, sempre a
  // partir de uma ação já aprovada por um humano (a aprovação, não este teste, é o gate — ver
  // maybeProposeNegotiatorReply em swarmScheduler.service.ts, que sempre cria riskLevel: 'high').
  it('envia a réplica do Negociador de IA via WhatsApp quando aprovada', async () => {
    sendWhatsAppMessageMock.mockResolvedValue(true);

    const result = await executeAction({
      id: 'act-12',
      action: 'send_whatsapp_reply',
      organizationId: 'org-1',
      payload: {
        leadId: 'lead-1',
        to: '+5511999998888',
        body: 'Oi! Recebi sua mensagem, já te confirmo o prazo.',
        conversationSignalId: 'signal-1',
      },
    });

    expect(result).toEqual({ sent: true });
    expect(sendWhatsAppMessageMock).toHaveBeenCalledWith(
      'org-1',
      '+5511999998888',
      'Oi! Recebi sua mensagem, já te confirmo o prazo.',
      undefined,
      { leadId: 'lead-1' },
    );
  });

  it('rejeita send_whatsapp_reply sem número de destino ou sem corpo da mensagem', async () => {
    const result = await executeAction({
      id: 'act-13',
      action: 'send_whatsapp_reply',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', body: 'sem destinatário' },
    });

    expect(result).toEqual({ sent: false, reason: 'unsupported_action' });
    expect(sendWhatsAppMessageMock).not.toHaveBeenCalled();
  });

  it('reporta send_failed quando o WhatsApp não está conectado', async () => {
    sendWhatsAppMessageMock.mockRejectedValue(new Error('WhatsApp não está conectado.'));

    const result = await executeAction({
      id: 'act-14',
      action: 'send_whatsapp_reply',
      organizationId: 'org-1',
      payload: { leadId: 'lead-1', to: '+5511999998888', body: 'Oi!' },
    });

    expect(result).toEqual({ sent: false, reason: 'send_failed' });
  });
});
