import type { AIPendingAction } from '@prisma/client';
import {
  effectiveFromEmail,
  MailerNotConfiguredError,
  sendEmail,
} from '../../../lib/email/mailer.js';
import { recordSentEmailBestEffort } from '../../../lib/integrations/email/outboundEmailLog.js';
import { toPrismaLeadStatus } from '../../../lib/enumMap.js';
import { integrationSettingsRepository } from '../../../lib/integrations/integrationSettings.repository.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { sanitizeAuditPayload } from '../../../lib/security/auditSanitizer.js';
import type { ActivityType, LeadStatus } from '../../../lib/zod.js';
import { container } from '../../../shared/di/container.js';
import { prismaOptOutRepository } from '../../../shared/infra/PrismaOptOutRepository.js';
import { type CadenceChannel, isOptedOut } from '../../../shared/services/optOutService.js';
import { activityService } from '../../activities/services/activity.service.js';
import type { NoteUseCases } from '../../notes/application/NoteUseCases.js';
import {
  type NotificationKind,
  notificationService,
} from '../../notifications/notification.service.js';
import {
  isTasksAndNotesWrite,
  runApprovedTasksAndNotes,
  universalTasksAndNotesSchema,
} from '../tools/universalTasksAndNotesTool.js';

/** Status aceitos por `update_lead_qualification` (mesmo enum da ferramenta em `tools/crmTools.ts`,
 * já no formato do enum Prisma). */
const QUALIFICATION_STATUSES = new Set<string>([
  'Lead_Recebido',
  'Qualificacao_SDR',
  'Reuniao_Agendada',
  'Lead_Desqualificado',
]);

export interface ExecutionResult {
  /** Mantido como `sent` por compatibilidade com a API/UI: true significa que a ação foi executada. */
  sent: boolean;
  reason?:
    | 'not_configured'
    | 'send_failed'
    | 'unsupported_action'
    | 'missing_owner'
    /** Credencial do tenant existe mas não decifra — reconfigurar; nunca tratada como ausente. */
    | 'credentials_unreadable'
    /** Alvo (lead/empresa/contato) inexistente neste tenant no momento da execução — nada gravado. */
    | 'target_not_found'
    /** Opt-out ativo no momento da execução — disparo enfileirado/aprovado não sai (R626-2). */
    | 'opt_out_blocked';
}

/**
 * Artefato de cópia (PDF/planilha/página/IA) não é outro identificador:
 * largura total dobra para ASCII (NFKC) e zero-width/BOM/hífen suave somem.
 * Só-invisível vale como ausente. Texto livre preserva a grafia, só perde o
 * invisível.
 */
function cleanCopyIdentifier(value: string | null | undefined): string | null {
  const cleaned = value
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

function cleanFreeText(value: string | null | undefined): string | null {
  const cleaned = value?.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
  return cleaned ? cleaned : null;
}

/**
 * Consentimento centralizado (R626-2) na EXECUÇÃO, sem bypass: a proposta
 * pode ter sido aprovada antes do STOP, então e-mail/SMS consultam o serviço
 * unificado com sujeito limpo (lead + e-mail/telefone) antes de enviar —
 * WhatsApp já repete a checagem na fronteira central de envio.
 */
async function blockedByOptOut(
  organizationId: string,
  subject: { leadId: string | null; email: string | null; phoneE164: string | null },
  channels: CadenceChannel[],
): Promise<boolean> {
  for (const channel of channels) {
    if (await isOptedOut(prismaOptOutRepository, organizationId, subject, channel)) {
      return true;
    }
  }
  return false;
}

interface SendEmailPayload {
  leadId?: string | null;
  to?: string;
  subject?: string;
  body?: string;
}

interface SendWhatsAppReplyPayload {
  leadId?: string;
  to?: string;
  body?: string;
  conversationSignalId?: string;
}

/** Porta resolvida via DI (src/shared/di/setup.ts) — `intelligence/**` não pode importar
 * `integrations/whatsapp/whatsapp.service.ts` diretamente (no-cross-feature-imports,
 * dependency-cruiser), mesmo padrão já usado por `GoogleCalendarService`/`ChurnPredictionService`
 * neste arquivo de composição. Tipo estrutural local, não o tipo real do outro domínio. */
interface WhatsAppSenderPort {
  sendWhatsAppMessage(
    organizationId: string,
    number: string,
    text: string,
    buttons?: string[],
    context?: { leadId?: string | null },
  ): Promise<unknown>;
}

interface SwarmRecommendationPayload {
  leadId?: string;
  synthesis?: string;
  triggerDetail?: string;
}

interface CreateFollowUpPayload {
  leadId?: string;
  date?: string;
  type?: ActivityType;
  observations?: string;
  owner?: string;
}

/** GOV-13 (OpsAgent): payload de `notify_team` — mesmo shape aceito pela ferramenta de IA em
 * `agents/opsPendingActions.tool.ts`. */
interface NotifyTeamPayload {
  leadId?: string | null;
  title?: string;
  body?: string | null;
  kind?: NotificationKind;
}

/** DEM-20261211-011: payload de `update_lead_qualification` (proposto em `tools/crmTools.ts`). */
interface UpdateLeadQualificationPayload {
  leadId?: string;
  score?: number;
  summary?: string;
  status?: string;
}

/** DEM-20261211-011: payload de `save_prompt` (proposto em `tools/scriptAndPromptTool.ts`). */
interface SavePromptPayload {
  name?: string;
  category?: string;
  tags?: string[];
  content?: string;
}

type ExecutableAction = Pick<AIPendingAction, 'id' | 'action' | 'payload' | 'organizationId'>;

/**
 * Executor central de ações aprovadas. Cada tipo só entra aqui quando existe uma implementação
 * concreta, validada e auditável; tipos desconhecidos nunca retornam um sucesso fictício.
 */
export async function executeAction(action: ExecutableAction): Promise<ExecutionResult> {
  try {
    if (action.action === 'send_email') {
      const payload = action.payload as SendEmailPayload;
      const organizationId = cleanCopyIdentifier(action.organizationId);
      const leadId = cleanCopyIdentifier(payload.leadId);
      const to = cleanCopyIdentifier(payload.to);
      const subject = cleanFreeText(payload.subject);
      const body = cleanFreeText(payload.body);
      if (!organizationId || !to || !subject || !body) {
        return { sent: false, reason: 'unsupported_action' };
      }
      if (
        await blockedByOptOut(
          organizationId,
          { leadId, email: to.toLowerCase(), phoneE164: null },
          ['email'],
        )
      ) {
        return { sent: false, reason: 'opt_out_blocked' };
      }
      const sendResult = await sendEmail({ to, subject, text: body });
      // F1 (Agente 55): histórico outbound em EmailMessage (best-effort; lead resolvido
      // pelo e-mail do destinatário dentro da porta). Sem organizationId, 'skipped'.
      await recordSentEmailBestEffort({
        organizationId,
        messageId: sendResult?.messageId ?? null,
        fallbackKey: `ai-action:${action.id}`,
        fromEmail: effectiveFromEmail(),
        toEmail: to,
        subject,
        body,
      });
      await sendEmail({ to, subject, text: body });
      return { sent: true };
    }

    if (action.action === 'swarm_recommendation') {
      const payload = action.payload as SwarmRecommendationPayload;
      if (!action.organizationId || !payload.leadId || !payload.synthesis) {
        return { sent: false, reason: 'unsupported_action' };
      }
      await container
        .resolve<NoteUseCases>('NoteUseCases')
        .createNote(action.organizationId, 'lead', payload.leadId, {
          author: 'Enxame de IA da Birth Hub 360',
          content: [
            'Recomendação autônoma aprovada',
            payload.triggerDetail ? `Gatilho: ${payload.triggerDetail}` : null,
            payload.synthesis,
          ]
            .filter(Boolean)
            .join('\n\n'),
        });
      return { sent: true };
    }

    if (action.action === 'create_follow_up') {
      const payload = action.payload as CreateFollowUpPayload;
      if (!action.organizationId || !payload.leadId || !payload.date) {
        return { sent: false, reason: 'unsupported_action' };
      }

      // Mesmo princípio do `create_follow_up_task` da ferramenta de IA (`opsTools.ts`): sem
      // `owner` explícito no payload, o responsável real é o dono do próprio Lead — nunca um
      // nome de IA fabricado. `activityService.create` já rejeitaria o placeholder via
      // `assertRealOwner`, mas resolver aqui evita tratar "sem responsável" como falha
      // genérica (`send_failed`) e dá um motivo específico e acionável.
      let resolvedOwner = payload.owner?.trim();
      if (!resolvedOwner) {
        const lead = await prisma.lead.findFirst({
          where: { id: payload.leadId, organizationId: action.organizationId },
          select: { owner: true },
        });
        resolvedOwner = lead?.owner?.trim() || undefined;
        if (!resolvedOwner) {
          return { sent: false, reason: 'missing_owner' };
        }
      }

      await activityService.create(action.organizationId, {
        leadId: payload.leadId,
        date: payload.date,
        type: payload.type || 'Follow-up',
        status: 'Pendente',
        owner: resolvedOwner,
        observations: payload.observations ?? null,
      });
      return { sent: true };
    }

    if (action.action === 'send_whatsapp_reply') {
      // Negociador de IA em segundo plano (item 3): réplica real ao lead, sempre a partir de uma
      // ação já aprovada por um humano nesta versão — ver o comentário de riskLevel em
      // swarmScheduler.service.ts::maybeProposeNegotiatorReply sobre por que não há caminho de
      // autoexecução para este canal ainda.
      const payload = action.payload as SendWhatsAppReplyPayload;
      const organizationId = cleanCopyIdentifier(action.organizationId);
      const to = cleanCopyIdentifier(payload.to);
      const body = cleanFreeText(payload.body);
      if (!organizationId || !to || !body) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const whatsapp = container.resolve<WhatsAppSenderPort>('WhatsAppSenderPort');
      await whatsapp.sendWhatsAppMessage(organizationId, to, body, undefined, {
        leadId: cleanCopyIdentifier(payload.leadId),
      });
      return { sent: true };
    }

    if (action.action === 'notify_team') {
      // GOV-13: contraparte de execução do `notify_team` proposto pelo OpsAgent
      // (`agents/opsPendingActions.tool.ts`) — antes desta correção o Ops chamava
      // `notificationService.create` direto do tool-calling, sem aprovação humana no meio.
      const payload = action.payload as NotifyTeamPayload;
      if (!action.organizationId || !payload.title) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const notification = await notificationService.create({
        organizationId: action.organizationId,
        title: payload.title,
        body: payload.body ?? null,
        kind: payload.kind ?? 'Info',
        entity: payload.leadId ? 'Lead' : null,
        entityId: payload.leadId ?? null,
      });
      if (!notification) {
        return { sent: false, reason: 'send_failed' };
      }
      return { sent: true };
    }

    if (action.action === 'send_whatsapp') {
      const payload = action.payload as {
        leadId?: string | null;
        recipient?: string;
        to?: string;
        message?: string;
        body?: string;
      };
      const organizationId = cleanCopyIdentifier(action.organizationId);
      const to = cleanCopyIdentifier(payload.recipient) ?? cleanCopyIdentifier(payload.to);
      const text = cleanFreeText(payload.message) ?? cleanFreeText(payload.body);
      if (!organizationId || !to || !text) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const whatsapp = container.resolve<WhatsAppSenderPort>('WhatsAppSenderPort');
      await whatsapp.sendWhatsAppMessage(organizationId, to, text, undefined, {
        leadId: cleanCopyIdentifier(payload.leadId),
      });
      return { sent: true };
    }

    if (action.action === 'send_sms') {
      const payload = action.payload as {
        leadId?: string | null;
        recipient?: string;
        message?: string;
      };
      const organizationId = cleanCopyIdentifier(action.organizationId);
      const leadId = cleanCopyIdentifier(payload.leadId);
      const recipient = cleanCopyIdentifier(payload.recipient);
      const message = cleanFreeText(payload.message);
      if (!organizationId || !recipient || !message) {
        return { sent: false, reason: 'unsupported_action' };
      }
      // SMS é canal telefônico: opt-out de WhatsApp ou de voz do mesmo
      // número bloqueia, como na ferramenta universal de mensageria.
      if (
        await blockedByOptOut(organizationId, { leadId, email: null, phoneE164: recipient }, [
          'whatsapp',
          'voice',
        ])
      ) {
        return { sent: false, reason: 'opt_out_blocked' };
      }
      // Repositório valida que action.organizationId == tenant do requestContext (sem bypassRls)
      // e decifra o webhookUrl (secret no catálogo) só para este fetch.
      // Ilegível ≠ não configurado: falha fechada com motivo próprio (sem fetch).
      const sms = await integrationSettingsRepository.lookup(organizationId, 'sms');
      if (sms.state === 'unreadable') {
        return { sent: false, reason: 'credentials_unreadable' };
      }
      const webhookUrl = sms.state === 'configured' ? (sms.values.webhookUrl?.trim() ?? '') : '';
      if (!webhookUrl) {
        return { sent: false, reason: 'not_configured' };
      }
      // safeFetch valida e fixa a conexão nos endereços já resolvidos (sem DNS rebinding nem
      // redirect para host interno — ver src/shared/security/urlGuard.ts).
      const { assertSafeExternalUrl, safeFetch } = await import(
        '../../../shared/security/urlGuard.js'
      );
      await assertSafeExternalUrl(webhookUrl);
      const res = await safeFetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: recipient,
          text: message,
          leadId,
        }),
        signal: AbortSignal.timeout(10000),
      });
      return res.ok ? { sent: true } : { sent: false, reason: 'send_failed' };
    }

    if (action.action === 'start_cadence') {
      const payload = action.payload as {
        leadId?: string;
        cadenceType?: string;
        channels?: string[];
      };
      if (!action.organizationId || !payload.leadId) {
        return { sent: false, reason: 'unsupported_action' };
      }
      // FIX-LEADS-TENANT-6: sem checar count, lead estrangeiro/soft-deletado
      // recebia a Note mesmo com updateMany afetando 0 linhas.
      const { count } = await prisma.lead.updateMany({
        where: { id: payload.leadId, organizationId: action.organizationId, deletedAt: null },
        data: { status: 'Cadencia_Iniciada' },
      });
      if (count === 0) return { sent: false, reason: 'target_not_found' };
        where: { id: payload.leadId, organizationId: action.organizationId },
      // count 0 = lead de outro tenant (ou inexistente): a Note abaixo usa FK
      // simples e gravaria na timeline alheia mesmo com o update escopado.
      if (count === 0) {
        return { sent: false, reason: 'lead_not_in_tenant' };
      }
      await prisma.note.create({
        data: {
          leadId: payload.leadId,
          content: `Cadência ${payload.cadenceType || 'outbound'} iniciada após aprovação humana. Canais: ${(payload.channels || ['email', 'whatsapp']).join(', ')}.`,
          author: 'Enxame de IA da Birth Hub 360',
        },
      });
      return { sent: true };
    }

    if (action.action === 'update_lead_qualification') {
      // DEM-20261211-011: score/status só mudam depois da aprovação humana; o filtro por
      // organizationId é refeito aqui (a proposta pode ter sido criada antes de o lead sumir).
      const payload = action.payload as UpdateLeadQualificationPayload;
      const status = payload.status;
      if (
        !action.organizationId ||
        !payload.leadId ||
        typeof payload.score !== 'number' ||
        !Number.isFinite(payload.score) ||
        payload.score < 0 ||
        payload.score > 100 ||
        !payload.summary ||
        !status ||
        !QUALIFICATION_STATUSES.has(status)
      ) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const { count } = await prisma.lead.updateMany({
        where: { id: payload.leadId, organizationId: action.organizationId },
        data: {
          score: payload.score,
          status: toPrismaLeadStatus(status as LeadStatus) as never,
          qualification: {
            score: payload.score,
            summary: payload.summary,
            evaluatedAt: new Date().toISOString(),
          },
        },
      });
      return count === 0 ? { sent: false, reason: 'target_not_found' } : { sent: true };
    }

    if (action.action === 'save_prompt') {
      // DEM-20261211-011: o Prompt entra na biblioteca como `approved` porque um humano acabou de
      // aprovar exatamente este conteúdo.
      const payload = action.payload as SavePromptPayload;
      if (
        !action.organizationId ||
        !payload.name?.trim() ||
        !payload.category?.trim() ||
        !payload.content?.trim()
      ) {
        return { sent: false, reason: 'unsupported_action' };
      }
      await prisma.prompt.create({
        data: {
          organizationId: action.organizationId,
          name: payload.name.trim(),
          category: payload.category.trim(),
          version: '1.0.0',
          owner: 'Swarm Script Factory',
          tags: Array.isArray(payload.tags)
            ? payload.tags.filter((t) => typeof t === 'string')
            : [],
          variables: {},
          history: [{ timestamp: new Date().toISOString(), content: payload.content }],
          approved: true,
        },
      });
      return { sent: true };
    }

    if (action.action === 'universal_tasks_and_notes') {
      // DEM-20261211-011: create_task/create_note (CRM interno + sincronização externa) só rodam
      // a partir daqui, depois da aprovação humana.
      if (!action.organizationId) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const parsed = universalTasksAndNotesSchema.safeParse(action.payload);
      if (!parsed.success || !isTasksAndNotesWrite(parsed.data.action)) {
        return { sent: false, reason: 'unsupported_action' };
      }
      const raw = await runApprovedTasksAndNotes(action.organizationId, parsed.data);
      const result = JSON.parse(raw) as { success?: boolean; targetNotFound?: boolean };
      if (result.success === true) {
        return { sent: true };
      }
      return { sent: false, reason: result.targetNotFound ? 'target_not_found' : 'send_failed' };
    }

    return { sent: false, reason: 'unsupported_action' };
  } catch (error: any) {
    if (error instanceof MailerNotConfiguredError) {
      return { sent: false, reason: 'not_configured' };
    }
    logger.error(
      { err: error, actionId: action.id, action: action.action },
      'Falha ao executar AIPendingAction.',
    );
    return { sent: false, reason: 'send_failed' };
  }
}

/** Executa a ação e persiste tentativas, instante, sucesso e erro na própria linha do ledger. */
export async function executeAndRecord(action: ExecutableAction): Promise<ExecutionResult> {
  const result = await executeAction(action);

  const attemptData = {
    attempts: { increment: 1 },
    lastAttemptAt: new Date(),
  };
  await prisma.aIPendingAction.update({
    where: { id: action.id },
    data: result.sent
      ? {
          ...attemptData,
          executed: true,
          executedAt: new Date(),
          executionError: null,
        }
      : {
          ...attemptData,
          executionError:
            result.reason === 'send_failed'
              ? 'Falha ao executar a ação autônoma.'
              : result.reason === 'unsupported_action'
                ? 'Tipo de ação ou payload ainda não suportado pelo executor.'
                : result.reason === 'missing_owner'
                  ? 'Lead sem responsável real definido no CRM — informe o responsável explicitamente para executar esta ação.'
                  : result.reason === 'credentials_unreadable'
                    ? 'Credenciais da integração ilegíveis (falha de decifra) — reconfigure a integração no Hub Universal.'
                    : result.reason === 'target_not_found'
                      ? 'Registro alvo (lead, empresa ou contato) não existe mais nesta organização — nada foi gravado.'
                      : result.reason === 'opt_out_blocked'
                        ? 'Envio bloqueado por opt-out ativo no momento da execução — nada foi enviado.'
                        : null,
        },
  });

  return result;
}

/**
 * HITL — Acopla feedback da decisão humana (aprovação ou rejeição) ao LearningAgent e registra no AuditLog.
 * Permite ao sistema fechar o closed-loop de inteligência com dados reais auditáveis da interação humana.
 */
export async function recordHumanDecisionFeedback(params: {
  organizationId: string;
  actorId: string;
  actionId: string;
  decision: 'APPROVE' | 'REJECT';
  actionType?: string;
  rationale?: string;
  leadId?: string | null;
}): Promise<void> {
  const { organizationId, actorId, actionId, decision, actionType, rationale, leadId } = params;
  try {
    await prisma.auditLog.create({
      data: {
        tenantId: organizationId,
        actorId,
        action:
          decision === 'APPROVE' ? 'AI_PENDING_ACTION_APPROVED' : 'AI_PENDING_ACTION_REJECTED',
        entity: 'AIPendingAction',
        entityId: actionId,
        details: JSON.stringify(
          sanitizeAuditPayload({
            actionType,
            leadId: leadId ?? null,
            decision,
            rationale: rationale ?? null,
            timestamp: new Date().toISOString(),
          }),
        ),
      },
    });

    if (actorId && organizationId) {
      import('../agents/learning.agent.js')
        .then(({ LearningAgent }) => {
          const agent = new LearningAgent();
          return agent.reflectAndLearn(organizationId, actorId);
        })
        .catch((err) => {
          logger.warn(
            { err, actorId, organizationId },
            'LearningAgent reflection background call error',
          );
        });
    }
  } catch (error) {
    logger.error(
      { err: error, actionId, actorId },
      'Falha ao registrar feedback de decisão humana de IA',
    );
  }
}
