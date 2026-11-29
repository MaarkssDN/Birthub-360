import { env } from '../../../config/env.js';
import { requestContext } from '../../async-context.js';
import { sendEmail, type SendEmailInput, type SendEmailResult } from '../../email/mailer.js';
import { logger } from '../../logger.js';
import { recordDeadLetter } from '../../queue/deadLetter.js';
import { prisma } from '../../prisma.js';
import { findOpenLeadByEmail } from './leadByEmail.js';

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

export async function recordOutboundEmailMessage(
  input: RecordOutboundEmailInput,
): Promise<RecordOutboundEmailOutcome> {
  const organizationId = input.organizationId?.trim();
  const providerMessageId = input.providerMessageId?.trim();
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
          inReplyTo: input.inReplyTo ?? null,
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
        { organizationId, providerMessageId },
        'E-mail outbound registrado sem lead associado (destinatário não casa com contato aberto).',
      );
    }
    return 'recorded';
  });
}

export interface SendEmailAndRecordInput extends SendEmailInput {
  organizationId: string;
  /** Lead conhecido pelo caller; quando ausente, `recordOutboundEmailMessage` resolve por e-mail. */
  leadId?: string | null;
  /** Header In-Reply-To quando o envio responde um e-mail recebido (threading). */
  inReplyTo?: string | null;
}

/**
 * Envio SMTP + persistência outbound em `EmailMessage` (ONDA-022/P1-03 item 3 — o órfão
 * `recordOutboundEmailMessage` agora tem caminho real de produção).
 *
 * Ordem e falhas: o e-mail é enviado PRIMEIRO; se a persistência falhar depois disso, o erro é
 * registrado em log + dead-letter (`email-outbound-log`) mas NÃO é relançado — o e-mail já saiu
 * e propagar o erro faria o caller reenviar (duplicando a mensagem ao lead). A escrita é
 * idempotente por `(organizationId, providerMessageId)`, então uma correção/retry manual do
 * registro nunca duplica a linha.
 */
export async function sendEmailAndRecordCrmMessage(
  input: SendEmailAndRecordInput,
): Promise<SendEmailResult> {
  const { organizationId, leadId, inReplyTo, ...mailInput } = input;
  const result = await sendEmail(mailInput);

  // `?.` defensivo: o contrato de sendEmail garante SendEmailResult, mas um transporte
  // mockado/legado que resolva undefined não pode derrubar o caller com TypeError — cai no
  // mesmo ramo "sem Message-ID" abaixo.
  if (!result?.messageId) {
    // Sem Message-ID não há chave de idempotência — registra a lacuna em vez de gravar uma
    // linha sem `providerMessageId` (o schema exige o campo para dedup).
    logger.warn(
      { organizationId, toDomain: input.to.split('@')[1] },
      'E-mail outbound enviado sem Message-ID do transporte — não persistido em EmailMessage (sem chave de idempotência).',
    );
    return result;
  }

  try {
    await recordOutboundEmailMessage({
      organizationId,
      providerMessageId: result.messageId,
      inReplyTo: inReplyTo ?? null,
      fromEmail: env.SMTP_FROM || env.SMTP_USER || '',
      toEmail: input.to,
      subject: input.subject,
      body: input.text,
      leadId: leadId ?? null,
    });
  } catch (error: any) {
    logger.error(
      { err: error, organizationId, providerMessageId: result.messageId },
      'E-mail outbound enviado mas FALHOU ao persistir em EmailMessage — ver dead-letter email-outbound-log.',
    );
    await recordDeadLetter({
      queue: 'email-outbound-log',
      jobId: `outbound:${organizationId}:${result.messageId}`,
      jobName: 'recordOutboundEmailMessage',
      organizationId,
      attemptsMade: 1,
      error,
      data: { to: input.to, subject: input.subject, leadId: leadId ?? null },
    }).catch(() => undefined);
  }

  return result;
}
