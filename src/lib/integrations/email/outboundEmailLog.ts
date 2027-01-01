import { requestContext } from '../../async-context.js';
import { logger } from '../../logger.js';
import { prisma } from '../../prisma.js';
import { findOpenLeadByEmail } from './leadByEmail.js';
import { normalizeMessageId } from './messageId.js';

/**
 * Registro de e-mail OUTBOUND no histórico (`EmailMessage`, `direction: 'outbound'`).
 *
 * Lacuna real encontrada na auditoria do conector (DEM-20261123-001): `sendEmail`
 * (`src/lib/email/mailer.ts`, legado fora do ownership do 55) envia via SMTP mas NADA persiste o
 * envio — `GET /integrations/email/messages` e a classificação de resposta
 * (`priorMessages` em `emailReply.webhook.ts`) só enxergavam mensagens inbound. Este módulo é a
 * porta de escrita idempotente que o caller de envio deve invocar após `sendEmail` resolver
 * (handoff formal emitido — ver `.agents/handoffs/squad-50/`).
 *
 * Idempotência: `@@unique([organizationId, providerMessageId])` no schema + checagem prévia;
 * `providerMessageId` deve ser o `Message-ID` devolvido pelo transporte SMTP (já retornado por
 * `sendEmail` como `SendEmailResult.messageId`). Reentrega/dupla chamada não duplica linha.
 */

export interface RecordOutboundEmailInput {
  organizationId: string;
  /** Message-ID devolvido pelo transporte SMTP — chave de idempotência junto da org. */
  providerMessageId: string;
  /** Header In-Reply-To, quando o envio responde um e-mail recebido (threading). */
  inReplyTo?: string | null;
  fromEmail: string;
  toEmail: string;
  subject?: string | null;
  /** Corpo texto simples — mesmo formato armazenado para inbound. */
  body: string;
  /** Lead conhecido pelo caller; quando ausente, resolve por e-mail do destinatário. */
  leadId?: string | null;
  /** Defaults para `now()` — caller pode fixar o instante real do envio. */
  sentAt?: Date;
}

export type RecordOutboundEmailOutcome = 'recorded' | 'duplicate' | 'invalid';

/** Message-ID do SMTP vem como `<id@host>`; o parser inbound grava sem colchetes.
 * Normalizar aqui é o que faz o threading (inReplyTo) casar com o histórico. */

export async function recordOutboundEmailMessage(
  input: RecordOutboundEmailInput,
): Promise<RecordOutboundEmailOutcome> {
  const organizationId = input.organizationId?.trim();
  const providerMessageId = normalizeMessageId(input.providerMessageId);
  const toEmail = input.toEmail?.trim();
  const fromEmail = input.fromEmail?.trim();
  if (!organizationId || !providerMessageId || !toEmail || !fromEmail) return 'invalid';

  return requestContext.run({ tenantId: organizationId }, async () => {
    const existing = await prisma.emailMessage.findUnique({
      where: {
        organizationId_providerMessageId: { organizationId, providerMessageId },
      },
      select: { id: true },
    });
    if (existing) return 'duplicate';

    let leadId: string | null = null;
    if (input.leadId) {
      // Defesa em profundidade: leadId informado precisa pertencer à mesma org.
      const lead = await prisma.lead.findFirst({
        where: { id: input.leadId, organizationId },
        select: { id: true },
      });
      leadId = lead?.id ?? null;
    } else {
      const lead = await findOpenLeadByEmail(organizationId, toEmail);
      leadId = lead?.id ?? null;
    }

    try {
      await prisma.emailMessage.create({
        data: {
          organizationId,
          providerMessageId,
          inReplyTo: normalizeMessageId(input.inReplyTo),
          direction: 'outbound',
          fromEmail,
          toEmail,
          subject: input.subject ?? null,
          body: input.body,
          leadId,
          receivedAt: input.sentAt ?? new Date(),
        },
      });
    } catch (error: any) {
      // Corrida entre a checagem acima e o insert: a unique constraint resolve — reentrega
      // do mesmo Message-ID vira 'duplicate', não erro 500 para o caller.
      if (error?.code === 'P2002') return 'duplicate';
      throw error;
    }

    if (!leadId) {
      logger.info(
        { organizationId }, // sem providerMessageId: chave de dedupe do cold email carrega o e-mail do titular (PII)
        'E-mail outbound registrado sem lead associado (destinatário não casa com contato aberto).',
      );
    }
    return 'recorded';
  });
}

export interface RecordSentEmailInput {
  organizationId?: string | null;
  /** Message-ID devolvido pelo transporte SMTP; null quando o transporte não devolveu. */
  messageId: string | null;
  /** Chave determinística do disparo (ex.: `cadence:<runId>:<order>`, `ai-action:<id>`) —
   * vira o `providerMessageId` quando não há Message-ID, para retry não duplicar histórico. */
  fallbackKey: string;
  fromEmail: string | null;
  toEmail: string;
  subject?: string | null;
  body: string;
  leadId?: string | null;
}

export type RecordSentEmailOutcome = RecordOutboundEmailOutcome | 'skipped' | 'failed';

/**
 * Porta dos chamadores de envio comercial (F1, Agente 55): grava o histórico outbound
 * DEPOIS de `sendEmail` confirmar, em best-effort — a mensagem já saiu de verdade, então
 * falha de trilha nunca reclassifica o envio como falha (mesma disciplina de
 * Activity/Timeline no dispatcher de cadência e no cold email). Sem organização ou sem
 * remetente efetivo não há linha honesta para gravar: retorna 'skipped' com warn.
 */
export async function recordSentEmailBestEffort(
  input: RecordSentEmailInput,
): Promise<RecordSentEmailOutcome> {
  const organizationId = input.organizationId?.trim();
  const fromEmail = input.fromEmail?.trim();
  if (!organizationId || !fromEmail) {
    logger.warn(
      { hasOrganizationId: Boolean(organizationId), hasFromEmail: Boolean(fromEmail) },
      'E-mail enviado sem registro no histórico outbound (organização ou remetente ausente).',
    );
    return 'skipped';
  }
  try {
    return await recordOutboundEmailMessage({
      organizationId,
      providerMessageId: input.messageId?.trim() || input.fallbackKey,
      fromEmail,
      toEmail: input.toEmail,
      subject: input.subject ?? null,
      body: input.body,
      leadId: input.leadId ?? null,
    });
  } catch (error) {
    logger.warn(
      { err: error, organizationId },
      'E-mail enviado, mas falhou ao registrar no histórico outbound (EmailMessage).',
    );
    return 'failed';
  }
}
