import {
  effectiveFromEmail,
  MailerNotConfiguredError,
  sendEmail,
} from '../../../../lib/email/mailer.js';
import { recordSentEmailBestEffort } from '../../../../lib/integrations/email/outboundEmailLog.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import {
  cadenceTemplateRendererService,
  TemplateRenderError,
} from '../../../../services/cadence/templateRenderer.service.js';
import { checkOptOutStatus } from '../../../../shared/services/optOutCheck.service.js';
import { syncActivityToBitrix } from '../../../integrations/bitrix/service/outboundSync.js';
import { sendWhatsAppMessage } from '../../../integrations/whatsapp/whatsapp.service.js';
import { sanitizeFreeTextVariable } from '../../../notifications/templates/sanitizer.js';
import type { CadenceDispatcher } from '../../application/cadenceService.js';
import type { CadenceRunState, CadenceTouch } from '../../domain/cadence.js';

/**
 * Dispatchers reais de canal (CYC-008, onda-19) — a peça que faltava para `advanceCadenceRun`
 * (dom\u00ednio puro, entregue na Onda 10) sair do papel: até aqui a única implementação de
 * `CadenceDispatcher` do repo era `ScriptedDispatcher`, só em teste.
 *
 * Limitação conhecida e ainda real: `CadenceTouch.templateRef` não tem nenhum sistema de
 * template por trás — é tratado aqui como o texto final da mensagem (corpo, ou
 * "assunto\n\ncorpo" para e-mail). Autoria de conteúdo de cadência é uma decisão de produto que
 * este runtime não toma sozinho.
 *
 * Reconciliação 2026-11 (handoff 05-para-17 / DIV-AGENTE-05-001): o comentário acima ficou
 * desatualizado — os playbooks de `domain/cadenceTemplates.ts` JÁ usam placeholders
 * (`{{contact_name}}`, `{{company_name}}`, `{{meeting_url}}`, `{{meeting_time}}`,
 * `{{booking_link}}`), que antes deste ponto iam literalmente para o lead. O
 * `CadenceTemplateRendererService` (`src/services/cadence/templateRenderer.service.ts`) agora é
 * o renderizador oficial neste pipeline, em modo `strict`: placeholder sem valor e sem fallback
 * `| default:` bloqueia o toque (`result: 'failed'` com erro descritivo) em vez de enviar tag
 * crua ou mensagem com buraco. `booking_link` ainda não tem fonte de dados (link de
 * agendamento self-service não existe — ver `application/scheduleMeeting.ts`), então toques que
 * o exijam falham de forma explícita até o produto definir a origem.
 */

// ─── Contrato de porta para voz (CYC-004/ACH-17-03) ────────────────────────
// Espelha só o método que o dispatcher de cadência consome de `birthVoice.service.ts::callLead`.
// Seguindo o mesmo padrão de `booking.routes.ts` × `google.service.ts`: interface local resolvida
// via DI em `cadenceRun.worker.ts`, sem import direto de src/features/integrations/** (regra
// no-cross-feature-imports). O tipo agentType é fixo em 'sdr' para toques de cadência — futuros
// tipos (nps, reactivation) entram no CadenceTouch se o produto decidir.
export interface VoiceCallPort {
  callLead(
    organizationId: string,
    leadId: string,
    agentType?: 'sdr' | 'nps' | 'reactivation',
  ): Promise<{ sessionId: string; callSid: string; status: string }>;
}

// ─────────────────────────────────────────────────────────────────────────────

/**
 * Campo de contato/empresa gravado só com espaços (importação/IA) não é
 * valor: sem aparar, `whatsapp: '  '` bloqueava o fallback para `phone`
 * (`??` só cai em null/undefined) e o toque falhava "sem telefone" com
 * telefone válido cadastrado; `email: '  '` é truthy e ia cru ao provedor.
 */
function nonBlank(value: string | null | undefined): string | null {
  // Idem para artefato invisível de cópia (zero-width/BOM/hífen suave):
  // contato só com invisível bloqueava o fallback e id de provedor só
  // com invisível provava envio fantasma (`trim()` não os remove).
  // FIX-CADENCIAS-39: NFKC dobra largura total/NBSP para ASCII — tenant/lead/
  // contato/telefone/e-mail copiados de PDF/planilha/página casam a forma
  // limpa em vez de consultar fantasma (e pular a checagem de opt-out) ou
  // ir crus ao provedor; só-invisível vale como ausente.
  const trimmed = value
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return trimmed ? trimmed : null;
}

/**
 * Run com tenant/lead limpos, ou `null` quando algum dos dois é só-invisível:
 * sem tenant/lead real não há como verificar opt-out nem resolver contato —
 * fail-closed (R626-2), nunca envio consultando fantasma.
 */
function cleanRunIdentity(run: CadenceRunState): CadenceRunState | null {
  const organizationId = nonBlank(run.organizationId);
  const leadId = nonBlank(run.leadId);
  if (!organizationId || !leadId) return null;
  return { ...run, organizationId, leadId };
}

async function resolveLeadPhone(organizationId: string, leadId: string): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { contact: { select: { whatsapp: true, phone: true } } },
  });
  return nonBlank(lead?.contact?.whatsapp) ?? nonBlank(lead?.contact?.phone);
}

async function resolveLeadEmail(organizationId: string, leadId: string): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { contact: { select: { email: true } } },
  });
  return nonBlank(lead?.contact?.email);
}

async function resolveLeadContactId(
  organizationId: string,
  leadId: string,
): Promise<{ contactId: string | null; unverifiable: boolean }> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: { contactId: true },
  });
  const rawContactId = lead?.contactId ?? null;
  const contactId = nonBlank(rawContactId);
  // contactId presente mas só-invisível/branco: o interceptor consultaria um
  // contato fantasma e liberaria — opt-out não verificável é fail-closed,
  // diferente de lead sem contato vinculado (null), que segue o fluxo atual.
  return { contactId, unverifiable: rawContactId !== null && contactId === null };
}

const MEETING_TIME_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * DEBT-0010 — instrução de opt-out obrigatória em TODA mensagem outbound de cadência.
 * Sem ela, o lead não tinha como saber que pode pedir descadastro — e o registro unificado de
 * opt-out (entrega 1) só funciona se o titular souber que existe. As palavras usadas ("SAIR",
 * "descadastrar") são exatamente as que `isOptOutKeyword`
 * (`src/shared/services/optOutCheck.service.ts`) já reconhece nas respostas — o webhook de
 * WhatsApp (`whatsappMessage.service.ts`) e o de e-mail (`emailReply.webhook.ts`) convertem a
 * resposta em `OptOutRecord` sem nenhum código novo. Não usamos header `List-Unsubscribe`:
 * `sendEmail` (`src/lib/email/mailer.ts`) não expõe headers e não existe endpoint de
 * descadastro self-service para a URL apontar — a instrução textual é o mecanismo real de
 * descadastro hoje, e é processável de ponta a ponta.
 */
const WHATSAPP_OPTOUT_SUFFIX = '\n\nPara não receber mais mensagens como esta, responda SAIR.';
const EMAIL_OPTOUT_SUFFIX =
  '\n\n--\nPara não receber mais e-mails como este, responda esta mensagem com "SAIR" ou "descadastrar".';

/**
 * Monta o contexto de placeholders dos templates de cadência (`{{contact_name}}`,
 * `{{company_name}}`, `{{meeting_url}}`, `{{meeting_time}}`, `{{booking_link}}`).
 * `booking_link` é resolvido a partir do PublicBookingLink ativo do vendedor/organização
 * (`/book/:slug`). Se ausente, toques que o usem devem contar com fallback `| default:`
 * para não falharem em strict mode.
 */
async function resolveCadenceTemplateContext(
  organizationId: string,
  leadId: string,
): Promise<Record<string, unknown>> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId, deletedAt: null },
    select: {
      owner: true,
      contact: { select: { name: true } },
      company: { select: { tradeName: true, legalName: true } },
    },
  });
  // Próxima reunião futura: sem o recorte, um evento 'scheduled' já passado
  // (nunca marcado como concluído) ou a reunião mais distante preenchiam
  // meeting_time/meeting_url da confirmação com data/link errados.
  const meeting = await prisma.cadenceCalendarEvent.findFirst({
    where: { organizationId, leadId, status: 'scheduled', scheduledStart: { gte: new Date() } },
    orderBy: { scheduledStart: 'asc' },
    select: { meetUrl: true, scheduledStart: true },
  });

  let bookingLinkUrl: string | null = null;
  const bookingLink = await prisma.publicBookingLink.findFirst({
    where: {
      organizationId,
      active: true,
      ...(nonBlank(lead?.owner) ? { userId: nonBlank(lead?.owner) as string } : {}),
    },
    select: { slug: true },
  });
  if (nonBlank(bookingLink?.slug)) {
    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://app.birthub360.com.br';
    bookingLinkUrl = `${baseUrl}/book/${nonBlank(bookingLink?.slug)}`;
  }

  // ONDA-022/P1-01b (templates sanitizados): todo valor interpolado no template passa por
  // `sanitizeFreeTextVariable` — remove CPF/cartão/JWT/dados clínicos, tags HTML e sequências
  // `{{ }}` que poderiam injetar placeholder não previsto no texto final. URLs de meeting/
  // booking não casam com nenhum padrão de redação e passam intactas.
  const sanitized = (value: string | null): string | null =>
    value === null ? null : sanitizeFreeTextVariable(value).cleanValue || null;

  return {
    contact_name: sanitized(lead?.contact?.name ?? null),
    // tradeName só-espaços não bloqueia o fallback para a razão social.
    company_name: sanitized(
      nonBlank(lead?.company?.tradeName) ?? nonBlank(lead?.company?.legalName),
    ),
    meeting_url: sanitized(meeting?.meetUrl ?? null),
    meeting_time: meeting ? MEETING_TIME_FORMAT.format(meeting.scheduledStart) : null,
    booking_link: sanitized(bookingLinkUrl),
  };
}

/**
 * Renderiza `templateRef` com o `CadenceTemplateRendererService` em modo strict (default do
 * serviço). `TemplateRenderError` é traduzido para `{ result: 'failed' }` — o toque fica
 * registrado com erro descritivo e a cadência segue sua política de retry, em vez de enviar
 * placeholder cru/vazio ao lead.
 */
async function renderCadenceTouchContent(
  touch: CadenceTouch,
  run: CadenceRunState,
): Promise<{ content: string } | { error: string }> {
  const context = await resolveCadenceTemplateContext(run.organizationId, run.leadId);
  try {
    return {
      content: cadenceTemplateRendererService.render(touch.templateRef ?? '', context, {
        strict: true,
      }),
    };
  } catch (err) {
    if (err instanceof TemplateRenderError) {
      logger.warn(
        {
          organizationId: run.organizationId,
          leadId: run.leadId,
          touchOrder: touch.order,
          missingVariables: err.missingVariables,
        },
        'Toque de cadência bloqueado: template com placeholder sem valor nem fallback.',
      );
      return {
        error: `Template de cadência com variável(éis) sem valor ou fallback: ${err.missingVariables.join(', ')}.`,
      };
    }
    throw err;
  }
}

/** Rotas para WhatsApp real. Opt-out é verificado pelo interceptor checkOptOutStatus antes do envio para assegurar bloqueio instantâneo e ausência de vazamento multi-tenant (B-13 e §27). */
export const whatsAppCadenceDispatcher: Pick<CadenceDispatcher, 'dispatch'> = {
  async dispatch(touch: CadenceTouch, rawRun: CadenceRunState) {
    // Template só-invisível é truthy no trim() e enviaria só o sufixo de opt-out.
    if (!nonBlank(touch.templateRef)) {
      return {
        result: 'failed' as const,
        error: 'Conteúdo da mensagem de cadência não configurado.',
      };
    }
    const run = cleanRunIdentity(rawRun);
    if (!run) {
      return {
        result: 'failed' as const,
        error:
          'Run de cadência sem tenant/lead verificável — opt-out não checável, toque não enviado.',
      };
    }
    const { contactId, unverifiable } = await resolveLeadContactId(run.organizationId, run.leadId);
    if (unverifiable) {
      return {
        result: 'failed' as const,
        error:
          'Contato do lead sem identificador verificável — opt-out não checável, toque não enviado.',
      };
    }
    if (contactId) {
      const optOutCheck = await checkOptOutStatus(contactId, 'whatsapp', run.organizationId);
      if (optOutCheck.blocked) {
        logger.warn(
          {
            organizationId: run.organizationId,
            leadId: run.leadId,
            contactId,
            code: optOutCheck.code,
          },
          'Toque de cadência WhatsApp barrado: contato suprimido por opt-out (OPT_OUT_SUPPRESSED).',
        );
        return {
          result: 'failed' as const,
          error: `[OPT_OUT_SUPPRESSED] ${optOutCheck.reason}`,
        };
      }
    }

    const rendered = await renderCadenceTouchContent(touch, run);
    if ('error' in rendered) {
      return { result: 'failed' as const, error: rendered.error };
    }
    // Template não-vazio pode renderizar vazio (placeholder com default ""):
    // sem esta trava, o lead receberia só o sufixo de opt-out, sem conteúdo.
    if (!nonBlank(rendered.content)) {
      return {
        result: 'failed' as const,
        error: 'Conteúdo da mensagem de cadência renderizou vazio.',
      };
    }
    // DEBT-0010: sufixo de opt-out é anexado ao conteúdo REALMENTE enviado — e, por isso, também
    // é o que fica registrado em Activity/TimelineEvent/Bitrix abaixo (registro honesto).
    const messageBody = `${rendered.content}${WHATSAPP_OPTOUT_SUFFIX}`;

    const phone = await resolveLeadPhone(run.organizationId, run.leadId);
    if (!phone) {
      return {
        result: 'failed' as const,
        error: 'Lead sem telefone/WhatsApp cadastrado no contato.',
      };
    }
    try {
      await sendWhatsAppMessage(run.organizationId, phone, messageBody, undefined, {
        leadId: run.leadId,
        // PEND-135: toque de cadência é envio proativo/automatizado — exige consentimento
        // opt-in do titular (Contact.customFields.whatsappOptIn), fail-closed sem ele.
        requireOptInConsent: true,
        // ONDA-022/P1-01b: trava de janela comercial reavaliada no momento real do disparo
        // (o contexto atravessa a fila WhatsApp). A decisão de cadência já checa janela, mas
        // com fuso fixo SP — esta flag aplica o fuso DO DESTINATÁRIO como segunda camada.
        enforceBusinessWindow: true,
      });

      // Registra Activity e TimelineEvent de saída para visualização no CRM
      await prisma.activity
        .create({
          data: {
            organizationId: run.organizationId,
            leadId: run.leadId,
            type: 'WhatsApp' as never,
            status: 'Concluida' as never,
            owner: 'Cadência Multicanal',
            date: new Date(),
            observations: `Toque de cadência WhatsApp despachado para envio, sem confirmação do provedor (ordem ${touch.order}):\n${messageBody}`,
          },
        })
        .catch((err) =>
          logger.warn(
            { err, leadId: run.leadId },
            'Falha ao registrar Activity de WhatsApp da cadência',
          ),
        );

      await prisma.timelineEvent
        .create({
          data: {
            type: 'whatsapp',
            description: `Despacho de cadência via WhatsApp (confirmação do provedor pendente): "${messageBody.slice(0, 150)}"`,
            leadId: run.leadId,
          },
        })
        .catch((err) =>
          logger.warn(
            { err, leadId: run.leadId },
            'Falha ao registrar TimelineEvent de WhatsApp da cadência',
          ),
        );

      syncActivityToBitrix(run.organizationId, run.leadId, {
        type: 'whatsapp',
        subject: `Cadência: WhatsApp toque #${touch.order}`,
        description: messageBody,
        completed: true,
        direction: 'outbound',
      }).catch((err) =>
        logger.warn(
          { err, leadId: run.leadId },
          'Falha ao espelhar atividade de WhatsApp da cadência no Bitrix24',
        ),
      );

      // sendWhatsAppMessage devolve `true` tanto para envio direto quanto para comando
      // apenas enfileirado no broker, sem identificador do provedor (contrato de
      // integrações — residual Luna/G4). O toque avança como despachado, mas NENHUM
      // registro acima afirma entrega confirmada; providerMessageId segue null de
      // propósito para não fabricar prova.
      logger.warn(
        { organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order },
        'Toque WhatsApp despachado sem identificador/confirmação do provedor (enfileirado ou enviado).',
      );
      return { result: 'sent' as const, providerMessageId: null };
    } catch (err: any) {
      const message = err instanceof Error ? err.message : String(err);
      logger.warn(
        { err, organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order },
        'Falha ao despachar toque de cadência via WhatsApp.',
      );
      return { result: 'failed' as const, error: message };
    }
  },
};

function splitSubjectAndBody(
  templateRef: string | null | undefined,
  sequenceName: string,
): { subject: string; body: string } {
  if (!templateRef)
    return {
      subject: `Continuando nosso contato — ${sequenceName}`,
      body: '(mensagem de cadência sem conteúdo configurado)',
    };
  const [firstLine, ...rest] = templateRef.split('\n');
  if (rest.length === 0)
    return { subject: `Continuando nosso contato — ${sequenceName}`, body: firstLine };
  return { subject: firstLine, body: rest.join('\n').trimStart() };
}

/** Rotas para e-mail real via SMTP (`sendEmail`). Interceptor checkOptOutStatus valida opt-out e consentimento antes do disparo (B-13 e §27). */
export const emailCadenceDispatcher: Pick<CadenceDispatcher, 'dispatch'> = {
  async dispatch(touch: CadenceTouch, rawRun: CadenceRunState) {
    if (!nonBlank(touch.templateRef)) {
      return {
        result: 'failed' as const,
        error: 'Conteúdo da mensagem de cadência não configurado.',
      };
    }
    const run = cleanRunIdentity(rawRun);
    if (!run) {
      return {
        result: 'failed' as const,
        error:
          'Run de cadência sem tenant/lead verificável — opt-out não checável, toque não enviado.',
      };
    }
    const { contactId, unverifiable } = await resolveLeadContactId(run.organizationId, run.leadId);
    if (unverifiable) {
      return {
        result: 'failed' as const,
        error:
          'Contato do lead sem identificador verificável — opt-out não checável, toque não enviado.',
      };
    }
    if (contactId) {
      const optOutCheck = await checkOptOutStatus(contactId, 'email', run.organizationId);
      if (optOutCheck.blocked) {
        logger.warn(
          {
            organizationId: run.organizationId,
            leadId: run.leadId,
            contactId,
            code: optOutCheck.code,
          },
          'Toque de cadência e-mail barrado: contato suprimido por opt-out (OPT_OUT_SUPPRESSED).',
        );
        return {
          result: 'failed' as const,
          error: `[OPT_OUT_SUPPRESSED] ${optOutCheck.reason}`,
        };
      }
    }

    const rendered = await renderCadenceTouchContent(touch, run);
    if ('error' in rendered) {
      return { result: 'failed' as const, error: rendered.error };
    }

    const email = await resolveLeadEmail(run.organizationId, run.leadId);
    if (!email) {
      return { result: 'failed' as const, error: 'Lead sem e-mail cadastrado no contato.' };
    }
    const { subject, body: renderedBody } = splitSubjectAndBody(rendered.content, run.sequenceId);
    // Idem WhatsApp: placeholder com default "" pode esvaziar assunto ou corpo
    // depois da renderização — e-mail sem assunto/corpo não é toque válido.
    if (!nonBlank(subject) || !nonBlank(renderedBody)) {
      return {
        result: 'failed' as const,
        error: 'Assunto ou corpo do e-mail de cadência renderizou vazio.',
      };
    }
    // DEBT-0010: sufixo de opt-out no corpo — processável pelo webhook de e-mail
    // (`isOptOutKeyword` reconhece "SAIR"/"descadastrar" na réplica do lead).
    const body = `${renderedBody}${EMAIL_OPTOUT_SUFFIX}`;
    try {
      const sendResult = await sendEmail({ to: email, subject, text: body });
      // messageId só-espaços é truthy mas não é prova do provedor.
      const messageId = nonBlank(sendResult?.messageId);
      const { messageId: rawMessageId } = await sendEmail({ to: email, subject, text: body });
      const messageId = nonBlank(rawMessageId);
      if (!messageId) {
        return {
          result: 'failed' as const,
          error: 'Envio de e-mail não comprovado: provedor não devolveu messageId.',
        };
      }

      // F1 (Agente 55): histórico outbound real em EmailMessage — sem isto a classificação
      // de resposta só enxergava inbound/cold. Best-effort: o e-mail já saiu.
      await recordSentEmailBestEffort({
        organizationId: run.organizationId,
        messageId,
        fallbackKey: `cadence:${run.id}:${touch.order}`,
        fromEmail: effectiveFromEmail(),
        toEmail: email,
        subject,
        body,
        leadId: run.leadId,
      });

      // Registra Activity e TimelineEvent de saída para visualização no CRM
      await prisma.activity
        .create({
          data: {
            organizationId: run.organizationId,
            leadId: run.leadId,
            type: 'Email' as never,
            status: 'Concluida' as never,
            owner: 'Cadência Multicanal',
            date: new Date(),
            observations: `Toque de cadência E-mail enviado (ordem ${touch.order}):\nAssunto: ${subject}\n\n${body}`,
          },
        })
        .catch((err) =>
          logger.warn(
            { err, leadId: run.leadId },
            'Falha ao registrar Activity de E-mail da cadência',
          ),
        );

      await prisma.timelineEvent
        .create({
          data: {
            type: 'email',
            description: `Disparo de cadência via E-mail: "${subject}"`,
            leadId: run.leadId,
          },
        })
        .catch((err) =>
          logger.warn(
            { err, leadId: run.leadId },
            'Falha ao registrar TimelineEvent de E-mail da cadência',
          ),
        );

      syncActivityToBitrix(run.organizationId, run.leadId, {
        type: 'email',
        subject: `Cadência: E-mail - ${subject}`,
        description: body,
        completed: true,
        direction: 'outbound',
      }).catch((err) =>
        logger.warn(
          { err, leadId: run.leadId },
          'Falha ao espelhar atividade de E-mail da cadência no Bitrix24',
        ),
      );

      return { result: 'sent' as const, providerMessageId: messageId };
    } catch (err: any) {
      const message =
        err instanceof MailerNotConfiguredError
          ? 'Envio de e-mail não configurado (SMTP_HOST ausente).'
          : err instanceof Error
            ? err.message
            : String(err);
      logger.warn(
        { err, organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order },
        'Falha ao despachar toque de cadência via e-mail.',
      );
      return { result: 'failed' as const, error: message };
    }
  },
};

/**
 * Dispatcher de voz (CYC-004/ACH-17-03). Recebe uma porta `VoiceCallPort` via injeção — o
 * worker passa a implementação real (`birthVoice.service.ts::callLead`) sem que este arquivo
 * precise importar diretamente `src/features/integrations/birth-voice/**`. Opt-out e PII
 * consent são verificados pelo interceptor checkOptOutStatus e callLead (B-13 e §27).
 */
export function buildVoiceCadenceDispatcher(
  voicePort: VoiceCallPort,
): Pick<CadenceDispatcher, 'dispatch'> {
  return {
    async dispatch(touch: CadenceTouch, rawRun: CadenceRunState) {
      const run = cleanRunIdentity(rawRun);
      if (!run) {
        return {
          result: 'failed' as const,
          error:
            'Run de cadência sem tenant/lead verificável — opt-out não checável, toque não enviado.',
        };
      }
      const { contactId, unverifiable } = await resolveLeadContactId(
        run.organizationId,
        run.leadId,
      );
      if (unverifiable) {
        return {
          result: 'failed' as const,
          error:
            'Contato do lead sem identificador verificável — opt-out não checável, toque não enviado.',
        };
      }
      if (contactId) {
        const optOutCheck = await checkOptOutStatus(contactId, 'voice', run.organizationId);
        if (optOutCheck.blocked) {
          logger.warn(
            {
              organizationId: run.organizationId,
              leadId: run.leadId,
              contactId,
              code: optOutCheck.code,
            },
            'Toque de cadência voz barrado: contato suprimido por opt-out (OPT_OUT_SUPPRESSED).',
          );
          return {
            result: 'failed' as const,
            error: `[OPT_OUT_SUPPRESSED] ${optOutCheck.reason}`,
          };
        }
      }

      try {
        const result = await voicePort.callLead(run.organizationId, run.leadId, 'sdr');
        // callSid só-espaços não é prova nem pode bloquear o fallback sessionId.
        const providerMessageId = nonBlank(result.callSid) ?? nonBlank(result.sessionId);
        if (!providerMessageId) {
          // Pending sem identificador persiste como skipped+null, que NÃO conta como
          // pendência (isPendingConfirmation) — o run re-despacharia a ligação em loop
          // a cada tick. Sem prova, é falha honesta com política normal de retry.
          return {
            result: 'failed' as const,
            error: 'Ligação não comprovada: provedor de voz não devolveu callSid/sessionId.',
          };
        }
        return { result: 'pending' as const, providerMessageId };
      } catch (err: any) {
        const message = err instanceof Error ? err.message : String(err);
        logger.warn(
          { err, organizationId: run.organizationId, leadId: run.leadId, touchOrder: touch.order },
          'Falha ao despachar toque de cadência via voz (Birth Voices).',
        );
        return { result: 'failed' as const, error: message };
      }
    },
  };
}

/**
 * Roteia pelo canal do toque. `voicePort` é opcional: se não injetado (ambientes sem Birth
 * Voices configurado), voz continua falhando de forma honesta em vez de silenciosa.
 */
export function buildProductionCadenceDispatcher(voicePort?: VoiceCallPort): CadenceDispatcher {
  const voiceDispatcher = voicePort ? buildVoiceCadenceDispatcher(voicePort) : null;

  return {
    async dispatch(touch, run) {
      switch (touch.channel) {
        case 'whatsapp':
          return whatsAppCadenceDispatcher.dispatch(touch, run);
        case 'email':
          return emailCadenceDispatcher.dispatch(touch, run);
        case 'voice':
          if (voiceDispatcher) {
            return voiceDispatcher.dispatch(touch, run);
          }
          return {
            result: 'failed',
            error: 'Canal de voz não configurado neste ambiente (BIRTH_VOICES_API_KEY ausente).',
          };
      }
    },
  };
}

/**
 * @deprecated Use `buildProductionCadenceDispatcher(voicePort)` para ter voz real.
 * Mantido para retrocompatibilidade enquanto `cadenceRun.worker.ts` é migrado para injetar o voicePort.
 */
export const productionCadenceDispatcher: CadenceDispatcher = buildProductionCadenceDispatcher();
