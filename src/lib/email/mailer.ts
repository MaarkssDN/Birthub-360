import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../../config/env.js';

/** SMTP_HOST ausente — sem isto, o transporte real não existe; quem chamou decide o fallback. */
export class MailerNotConfiguredError extends Error {}

/** SMTP recusou todos os destinatários — envio NÃO aconteceu, apesar de `sendMail` resolver. */
export class EmailDeliveryRejectedError extends Error {}

export interface SendEmailInput {
  to: string;
  subject: string;
  /** Corpo em texto simples — os rascunhos gerados pela IA já vêm como texto, sem HTML, e é o
   * fallback exibido por clientes de e-mail sem suporte a HTML. */
  text: string;
  /** Corpo HTML opcional — usado hoje só pelo convite de reunião (ver `email/meetingInvite.ts`). */
  html?: string;
  /** Anexo de convite de calendário (ICS) — nodemailer monta o `Content-Type: text/calendar`
   * correto a partir disto; o conteúdo do `.ics` em si vem de `email/meetingInvite.ts`. */
  icalEvent?: { filename: string; method: 'REQUEST' | 'CANCEL' | 'REPLY'; content: string };
}

/** Remetente efetivo de todo envio (`SMTP_FROM` ou, na ausência, `SMTP_USER`) — fonte única
 * para quem grava o histórico outbound não divergir do `from` real. Null = não configurado. */
export function effectiveFromEmail(): string | null {
  return env.SMTP_FROM || env.SMTP_USER || null;
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (!env.SMTP_HOST) {
    throw new MailerNotConfiguredError('Envio de e-mail não configurado (SMTP_HOST ausente).');
  }
  if (cachedTransporter) return cachedTransporter;

  cachedTransporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    // 587/STARTTLS: exigir TLS — sem isto o STARTTLS é oportunista e um downgrade
    // enviaria AUTH/corpo em claro. 465/secure já é TLS implícito (requireTLS ignorado).
    requireTLS: !env.SMTP_SECURE,
    // Timeouts explícitos: sem eles vale o default da lib (socket de minutos), que
    // segura request/worker síncrono num SMTP pendurado. Socket generoso p/ DATA,
    // conexão/greeting curtos. Sem retry interno (contrato: retry é do chamador/fila).
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 60_000,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return cachedTransporter;
}

export interface SendEmailResult {
  /** Message-Id devolvido pelo transporte SMTP — correlação para suporte/depuração, nunca usado para decidir estado. */
  messageId: string | null;
}

/** Envia um e-mail de verdade via SMTP. Lança `MailerNotConfiguredError` quando SMTP_HOST não está definido. */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  // Header injection: CRLF em destinatário/assunto nunca é legítimo e poderia injetar
  // cabeçalhos/destinatários extras no envelope SMTP.
  if (/[\r\n]/.test(input.to) || /[\r\n]/.test(input.subject)) {
    throw new EmailDeliveryRejectedError('Destinatário/assunto inválido (quebra de linha em cabeçalho).');
  }
  const transporter = getTransporter();
  const info = await transporter.sendMail({
    from: effectiveFromEmail() ?? undefined,
    to: input.to,
    subject: input.subject,
    text: input.text,
    ...(input.html ? { html: input.html } : {}),
    ...(input.icalEvent ? { icalEvent: input.icalEvent } : {}),
  });
  // Verdade de envio: o nodemailer resolve mesmo quando o servidor SMTP recusa o
  // destinatário (info.rejected) — sem esta checagem, chamadores marcavam como
  // "enviado" um e-mail que nunca saiu. Nenhuma credencial entra na mensagem de erro.
  const accepted = Array.isArray(info.accepted) ? info.accepted : null;
  const rejected = Array.isArray(info.rejected) ? info.rejected : null;
  if ((rejected && rejected.length > 0 && (!accepted || accepted.length === 0)) ||
      (accepted && accepted.length === 0)) {
    throw new EmailDeliveryRejectedError('Servidor SMTP recusou o destinatário; e-mail não enviado.');
  }
  return { messageId: info.messageId ?? null };
}
