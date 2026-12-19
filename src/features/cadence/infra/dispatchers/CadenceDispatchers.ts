import { MailerNotConfiguredError, sendEmail } from '../../../../lib/email/mailer.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import {
  cadenceTemplateRendererService,
  TemplateRenderError,
} from '../../../../services/cadence/templateRenderer.service.js';
import { checkOptOutStatus } from '../../../../shared/services/optOutCheck.service.js';
import { syncActivityToBitrix } from '../../../integrations/bitrix/service/outboundSync.js';
import { sendWhatsAppMessage } from '../../../integrations/whatsapp/whatsapp.service.js';
import {
  prepareOutboundMessage,
  sanitizeFreeTextVariable,
} from '../../../notifications/templates/sanitizer.js';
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

async function resolveLeadPhone(organizationId: string, leadId: string): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { contact: { select: { whatsapp: true, phone: true } } },
  });
  return lead?.contact?.whatsapp ?? lead?.contact?.phone ?? null;
}

async function resolveLeadEmail(organizationId: string, leadId: string): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { contact: { select: { email: true } } },
  });
  return lead?.contact?.email ?? null;
}

async function resolveLeadContactId(
  organizationId: string,
  leadId: string,
): Promise<string | null> {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, organizationId },
    select: { contactId: true },
  });
  return lead?.contactId ?? null;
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
    where: { id: leadId, organizationId },
    select: {
      owner: true,
      contact: { select: { name: true } },
      company: { select: { tradeName: true, legalName: true } },
    },
  });
  const meeting = await prisma.cadenceCalendarEvent.findFirst({
    where: { organizationId, leadId, status: 'scheduled' },
    orderBy: { scheduledStart: 'desc' },
    select: { meetUrl: true, scheduledStart: true },
  });

  let bookingLinkUrl: string | null = null;
  const bookingLink = await prisma.publicBookingLink.findFirst({
    where: {
      organizationId,
      active: true,
      ...(lead?.owner ? { userId: lead.owner } : {}),
    },
    select: { slug: true },
  });
  if (bookingLink?.slug) {
    const baseUrl = process.env.APP_URL?.replace(/\/$/, '') || 'https://app.birthub360.com.br';
    bookingLinkUrl = `${baseUrl}/book/${bookingLink.slug}`;
  }

  // ONDA-022/P1-01b (templates sanitizados): todo valor interpolado no template passa por
  // `sanitizeFreeTextVariable` — remove CPF/cartão/JWT/dados clínicos, tags HTML e sequências
  // `{{ }}` que poderiam injetar placeholder não previsto no texto final. URLs de meeting/
  // booking não casam com nenhum padrão de redação e passam intactas.
  const sanitized = (value: string | null): string | null =>
    value === null ? null : sanitizeFreeTextVariable(value).cleanValue || null;

  return {
    contact_name: sanitized(lead?.contact?.name ?? null),
    company_name: sanitized(lead?.company?.tradeName ?? lead?.company?.legalName ?? null),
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

/**
 * F1 (contrato 67 Teca → 44 Lola): passada final de sanitização sobre o texto
 * JÁ renderizado — PII literal escrita no template (não só a interpolada) é
 * redigida antes de envio e persistência; dado clínico/placeholder residual
 * bloqueia o toque sem enviar nem persistir corpo. O texto aprovado aqui é o
 * único usado em canal, Activity, TimelineEvent e Bitrix. Log só com
 * categorias — nunca corpo, valor ou templateRef. O sufixo de opt-out entra
 * depois desta decisão (não é varrido nem redigido).
 */
function applyFinalSanitizationPass(
  renderedText: string,
  channel: 'whatsapp' | 'email',
  touch: CadenceTouch,
  run: CadenceRunState,
): { body: string } | { error: string } {
  const decision = prepareOutboundMessage(renderedText);
  if (decision.action === 'block') {
    logger.warn(
      {
        organizationId: run.organizationId,
        leadId: run.leadId,
        touchOrder: touch.order,
        channel,
        reason: decision.reason,
        redactedPiiCategories: decision.redactedPiiCategories,
      },
      'Toque de cadência bloqueado pela sanitização de template.',
    );
    return { error: `[TEMPLATE_PII_BLOQUEADO] ${decision.reason}` };
  }
  if (decision.redactedPiiCategories.length > 0) {
    logger.warn(
      {
        organizationId: run.organizationId,
        leadId: run.leadId,
        touchOrder: touch.order,
        channel,
        redactedPiiCategories: decision.redactedPiiCategories,
      },
      'PII literal redigida no template de cadência.',
    );
  }
  return { body: decision.body };
}

/** Rotas para WhatsApp real. Opt-out é verificado pelo interceptor checkOptOutStatus antes do envio para assegurar bloqueio instantâneo e ausência de vazamento multi-tenant (B-13 e §27). */
export const whatsAppCadenceDispatcher: Pick<CadenceDispatcher, 'dispatch'> = {
  async dispatch(touch: CadenceTouch, run: CadenceRunState) {
    if (!touch.templateRef?.trim()) {
      return {
        result: 'failed' as const,
        error: 'Conteúdo da mensagem de cadência não configurado.',
      };
    }
    const contactId = await resolveLeadContactId(run.organizationId, run.leadId);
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
    const sanitized = applyFinalSanitizationPass(rendered.content, 'whatsapp', touch, run);
    if ('error' in sanitized) {
      return { result: 'failed' as const, error: sanitized.error };
    }
    // DEBT-0010: sufixo de opt-out é anexado ao conteúdo REALMENTE enviado — e, por isso, também
    // é o que fica registrado em Activity/TimelineEvent/Bitrix abaixo (registro honesto).
    const messageBody = `${sanitized.body}${WHATSAPP_OPTOUT_SUFFIX}`;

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
            observations: `Toque de cadência WhatsApp enviado (ordem ${touch.order}):\n${messageBody}`,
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
            description: `Disparo de cadência via WhatsApp: "${messageBody.slice(0, 150)}"`,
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
  async dispatch(touch: CadenceTouch, run: CadenceRunState) {
    if (!touch.templateRef?.trim()) {
      return {
        result: 'failed' as const,
        error: 'Conteúdo da mensagem de cadência não configurado.',
      };
    }
    const contactId = await resolveLeadContactId(run.organizationId, run.leadId);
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
    const { subject: rawSubject, body: renderedBody } = splitSubjectAndBody(
      rendered.content,
      run.sequenceId,
    );
    // F1: assunto e corpo passam separadamente pela passada final; se qualquer
    // um bloquear, o toque inteiro bloqueia (sem envio nem persistência).
    const sanitizedSubject = applyFinalSanitizationPass(rawSubject, 'email', touch, run);
    if ('error' in sanitizedSubject) {
      return { result: 'failed' as const, error: sanitizedSubject.error };
    }
    const sanitizedBody = applyFinalSanitizationPass(renderedBody, 'email', touch, run);
    if ('error' in sanitizedBody) {
      return { result: 'failed' as const, error: sanitizedBody.error };
    }
    const subject = sanitizedSubject.body;
    // DEBT-0010: sufixo de opt-out no corpo — processável pelo webhook de e-mail
    // (`isOptOutKeyword` reconhece "SAIR"/"descadastrar" na réplica do lead).
    const body = `${sanitizedBody.body}${EMAIL_OPTOUT_SUFFIX}`;
    try {
      const { messageId } = await sendEmail({ to: email, subject, text: body });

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
    async dispatch(touch: CadenceTouch, run: CadenceRunState) {
      const contactId = await resolveLeadContactId(run.organizationId, run.leadId);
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
        return {
          result: 'pending' as const,
          providerMessageId: result.callSid ?? result.sessionId ?? null,
        };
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
