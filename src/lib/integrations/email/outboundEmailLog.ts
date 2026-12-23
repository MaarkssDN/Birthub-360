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

/** Message-ID do SMTP vem como `<id@host>`; o parser inbound grava sem colchetes.
 * Normalizar aqui é o que faz o threading (inReplyTo) casar com o histórico. */
function normalizeMessageId(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const bracketed = trimmed.match(/<([^<>\s]+)>/);
  const cleaned = (bracketed ? bracketed[1] : trimmed.replace(/^<|>$/g, '')).trim();
  return cleaned.length > 0 ? cleaned : null;
}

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
        organizationId_providerMessageId: { organizationId }, // sem providerMessageId: chave de dedupe do cold email carrega o e-mail do titular (PII)
        // Chave composta completa (@@unique organizationId+providerMessageId): omitir
        // providerMessageId quebra a validação Prisma e a dedupe prévia (defeito PR #906).
        // PII não vai ao log (abaixo), mas a query precisa dos dois campos.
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
export interface SendEmailAndRecordInput extends SendEmailInput {
  organizationId: string;
  /** Lead conhecido pelo caller; quando ausente, `recordOutboundEmailMessage` resolve por e-mail. */
  /** Header In-Reply-To quando o envio responde um e-mail recebido (threading). */
  inReplyTo?: string | null;
 * Envio SMTP + persistência outbound em `EmailMessage` (ONDA-022/P1-03 item 3 — o órfão
 * `recordOutboundEmailMessage` agora tem caminho real de produção).
 *
 * Ordem e falhas: o e-mail é enviado PRIMEIRO; se a persistência falhar depois disso, o erro é
 * registrado em log + dead-letter (`email-outbound-log`) mas NÃO é relançado — o e-mail já saiu
 * e propagar o erro faria o caller reenviar (duplicando a mensagem ao lead). A escrita é
 * idempotente por `(organizationId, providerMessageId)`, então uma correção/retry manual do
 * registro nunca duplica a linha.
 *
 * Contrato de reentrega (ressalva André 118/PR #639): `sendEmail` (`src/lib/email/mailer.ts`,
 * legado fora do ownership do 55) faz UMA tentativa `sendMail`, sem retry interno e sem
 * timeouts SMTP explícitos (valem os defaults do nodemailer) — declarar timeout explícito
 * é follow-up do dono do mailer. Consequência para o caller: erro lançado por esta função
 * significa que o envio NÃO foi confirmado, mas pode ter sido aceito pelo servidor antes da
 * falha (timeout pós-DATA é ambíguo); reenviar automaticamente nesse caso pode duplicar a
 * mensagem ao lead. Retry seguro só com decisão humana/operacional ou chave de idempotência
 * pré-envio, que o transporte atual não oferece. Já o retry do REGISTRO (dead-letter) é
 * seguro e idempotente pela unique acima.
export async function sendEmailAndRecordCrmMessage(
  input: SendEmailAndRecordInput,
): Promise<SendEmailResult> {
  const { organizationId, leadId, inReplyTo, ...mailInput } = input;
  // Tenant é obrigatório ANTES do envio: sem organizationId o e-mail sairia sem
  // registro possível no histórico da org (recordOutboundEmailMessage devolveria
  // 'invalid' depois do SMTP já ter enviado — perda silenciosa de rastreabilidade).
  if (!organizationId?.trim()) {
    throw new Error('sendEmailAndRecordCrmMessage: organizationId é obrigatório.');
  const result = await sendEmail(mailInput);
  // `?.` defensivo: o contrato de sendEmail garante SendEmailResult, mas um transporte
  // mockado/legado que resolva undefined não pode derrubar o caller com TypeError — cai no
  // mesmo ramo "sem Message-ID" abaixo.
  if (!result?.messageId) {
    // Sem Message-ID não há chave de idempotência — registra a lacuna em vez de gravar uma
    // linha sem `providerMessageId` (o schema exige o campo para dedup).
      { organizationId, toDomain: input.to.split('@')[1] },
      'E-mail outbound enviado sem Message-ID do transporte — não persistido em EmailMessage (sem chave de idempotência).',
    return result;
    const outcome = await recordOutboundEmailMessage({
      providerMessageId: result.messageId,
      inReplyTo: inReplyTo ?? null,
      fromEmail: env.SMTP_FROM || env.SMTP_USER || '',
      toEmail: input.to,
      subject: input.subject,
      body: input.text,
      leadId: leadId ?? null,
    // 'invalid' (ex.: SMTP_FROM/SMTP_USER ausentes → fromEmail vazio) também é
    // falha de persistência: cai no log + dead-letter abaixo em vez de sumir.
    if (outcome === 'invalid') {
      throw new Error('recordOutboundEmailMessage devolveu invalid após o envio SMTP.');
    }
  } catch (error: any) {
    logger.error(
      { err: error, organizationId, providerMessageId: result.messageId },
      'E-mail outbound enviado mas FALHOU ao persistir em EmailMessage — ver dead-letter email-outbound-log.',
    await recordDeadLetter({
      queue: 'email-outbound-log',
      jobId: `outbound:${organizationId}:${result.messageId}`,
      jobName: 'recordOutboundEmailMessage',
      attemptsMade: 1,
      error,
      data: { to: input.to, subject: input.subject, leadId: leadId ?? null },
    }).catch(() => undefined);
  return result;
}
