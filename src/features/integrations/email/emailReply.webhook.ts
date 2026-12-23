import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { type Request, type Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { requestContext } from '../../../lib/async-context.js';
import { findOpenLeadByEmail } from '../../../lib/integrations/email/leadByEmail.js';
import type { SenderAuthResults } from '../../../lib/integrations/email/rawEmailParser.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import {
  handleEmailReply,
  type InboundEmailReply,
  isGenuineLeadReply,
} from '../../../shared/domain/replyTracking.js';
import { readRawWebhookBody } from '../../../shared/http/rawWebhookBody.js';
import { prismaOptOutRepository } from '../../../shared/infra/PrismaOptOutRepository.js';
import {
  claimWebhookDelivery,
  releaseWebhookDelivery,
  validateWebhookTimestamp,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';
import { isOptOutKeyword, recordOptOut } from '../../../shared/services/optOutService.js';
import { emailIntentClassifier } from '../../cadence/infra/emailIntentClassifier.js';
import { prismaConversationSignalPort } from '../../cadence/infra/PrismaConversationSignalPort.js';
import { sanitizeInboundEmailBody } from './emailSanitizer.js';

export { sanitizeInboundEmailBody } from './emailSanitizer.js';

/**
 * CYC-003 (onda 26) — transporte de ENTRADA de e-mail, hoje um stub: nenhum provedor real
 * (IMAP/webhook de inbound-parse, ex. SendGrid/Postmark/Mailgun) está conectado ainda, então este
 * endpoint aceita diretamente o payload que uma integração desses provedores entregaria depois de
 * já ter resolvido a organização (decisão explícita do dono do produto: "construir com stub,
 * plugar depois" — mesmo padrão de CYC-004/CYC-006). Tudo a partir daqui — assinatura,
 * idempotência, filtro de auto-resposta (`isGenuineLeadReply`), classificação de intenção e
 * gravação de `ConversationSignal`/`EmailMessage` — é real, não simulado: plugar um provedor real
 * depois é só apontar o webhook dele para cá com o payload no mesmo formato.
 *
 * Sem `organizationId` explícito não há como resolver o tenant: diferente do WhatsApp (um único
 * número/QR code por organização já dá o tenant) e do voice (o `request_data` que nós mesmos
 * enviamos ao iniciar a ligação), este projeto não tem hoje uma caixa de e-mail dedicada por
 * organização (`SMTP_*` é uma conta compartilhada, ver `src/lib/email/mailer.ts`) — a integração
 * real, quando plugada, precisa resolver isso antes de chamar este endpoint (ex.: endereço de
 * resposta com tag por tenant, ou uma caixa dedicada por organização).
 */

interface EmailInboundPayload {
  organizationId?: unknown;
  /** Dica direta de lead, quando o provedor já souber (ex.: endereço de resposta com tag). Resolvido por e-mail do contato quando ausente. */
  leadId?: unknown;
  providerMessageId?: unknown;
  inReplyTo?: unknown;
  fromEmail?: unknown;
  toEmail?: unknown;
  subject?: unknown;
  body?: unknown;
  autoSubmittedHeader?: unknown;
  receivedAt?: unknown;
  /** Vereditos SPF/DKIM/DMARC (ex.: vindos de `Authentication-Results` via parser MIME ou do
   * provedor). Observacional: nunca rejeita sozinho — o HMAC do transporte já autenticou a
   * entrega; um `fail` aqui é sinal de spoofing para auditoria/rate-limit futuro. */
  senderAuth?: unknown;
}

/**
 * Artefato de cópia (PDF/planilha/página/provedor/importação) não é outra
 * identidade: largura total dobra para ASCII (NFKC, incl. NBSP→espaço) e
 * zero-width/BOM/hífen suave somem. Sem isso, tenant/lead/Message-Id/e-mail
 * na variante consultavam fantasma, a dedupe não casava e a gravação em
 * tenant inexistente falhava ANTES do registro do opt-out (R626-2).
 * Só-invisível vale como ausente.
 */
function cleanCopyValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

function cleanCopyEmail(value: unknown): string | null {
  return cleanCopyValue(value)?.toLowerCase() ?? null;
}

/** Texto livre (assunto/corpo): grafia preservada, só o invisível sai. */
function cleanFreeText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
  return cleaned.trim() ? cleaned : null;
}

function asString(value: unknown): string | null {
  return cleanCopyValue(value);
}

/** Provedores entregam Message-ID/In-Reply-To com ou sem `<...>`; o parser MIME e o
 * registro outbound gravam sem colchetes. Normalizar na entrada mantém dedup e
 * threading consistentes entre os três caminhos. */
function normalizeMessageId(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const bracketed = trimmed.match(/<([^<>\s]+)>/);
  const cleaned = (bracketed ? bracketed[1] : trimmed.replace(/^<|>$/g, '')).trim();
  return cleaned.length > 0 ? cleaned : null;
}

/** Comparação em tempo constante da assinatura HMAC — mesmo esquema de `birthVoice.webhook.ts`. */
function isValidSignature(
  rawBody: Buffer,
  receivedSignature: string | undefined,
  secret: string,
): boolean {
  if (!receivedSignature) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'), 'utf8');
  const received = Buffer.from(receivedSignature, 'utf8');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

type HandleOutcome =
  | { status: 'ignored-auto-reply' }
  | { status: 'duplicate' }
  | { status: 'lead-not-found' }
  | { status: 'recorded'; leadId: string };

async function recordInboundEmail(
  rawOrganizationId: string,
  rawEmail: InboundEmailReply,
  rawToEmail: string,
  rawLeadIdHint: string | null,
): Promise<HandleOutcome> {
  // Porta programática (sync IMAP) também normaliza: quem chama direto não
  // pode consultar/gravar tenant, lead ou Message-Id fantasma.
  const organizationId = cleanCopyValue(rawOrganizationId);
  const providerMessageId = cleanCopyValue(rawEmail.providerMessageId);
  const fromEmail = cleanCopyEmail(rawEmail.fromEmail);
  if (!organizationId || !providerMessageId || !fromEmail) {
    throw new Error(
      'organizationId, providerMessageId e fromEmail reais são obrigatórios na réplica de e-mail.',
    );
  }
  const email: InboundEmailReply = {
    ...rawEmail,
    organizationId,
    leadId: cleanCopyValue(rawEmail.leadId) ?? '',
    providerMessageId,
    inReplyTo: cleanCopyValue(rawEmail.inReplyTo),
    fromEmail,
    subject: cleanFreeText(rawEmail.subject),
    body: cleanFreeText(rawEmail.body) ?? '',
    autoSubmittedHeader: cleanCopyValue(rawEmail.autoSubmittedHeader),
  };
  const toEmail = cleanCopyEmail(rawToEmail) ?? '';
  const leadIdHint = cleanCopyValue(rawLeadIdHint);
  return requestContext.run({ tenantId: organizationId }, async () => {
    // Filtro de auto-resposta/bounce ANTES de qualquer escrita — o próprio módulo de domínio
    // (`replyTracking.ts`) documenta que isso nunca deve virar sinal nem persistência.
    if (!isGenuineLeadReply(email)) {
      return { status: 'ignored-auto-reply' };
    }

    const existing = await prisma.emailMessage.findUnique({
      where: {
        organizationId_providerMessageId: {
          organizationId,
          providerMessageId: email.providerMessageId,
        },
      },
      select: { id: true },
    });
    if (existing) return { status: 'duplicate' };

    const lead = leadIdHint
      ? await prisma.lead.findFirst({
          where: { id: leadIdHint, organizationId },
          select: { id: true },
        })
      : await findOpenLeadByEmail(organizationId, email.fromEmail);

    await prisma.emailMessage.create({
      data: {
        organizationId,
        providerMessageId: email.providerMessageId,
        inReplyTo: email.inReplyTo,
        direction: 'inbound',
        fromEmail: email.fromEmail,
        toEmail,
        subject: email.subject,
        body: email.body,
        leadId: lead?.id,
        receivedAt: email.receivedAt,
      },
    });

    const isOptOut = isOptOutKeyword(email.subject) || isOptOutKeyword(email.body);
    if (isOptOut) {
      await recordOptOut(prismaOptOutRepository, {
        organizationId,
        scope: 'global',
        subject: { leadId: lead?.id ?? null, email: email.fromEmail },
        originChannel: 'email',
        reason: 'Solicitação de descadastro/opt-out via réplica de e-mail',
        evidence: email.subject || email.body?.slice(0, 500) || null,
      }).catch((err) => {
        logger.error(
          { err, leadId: lead?.id, email: email.fromEmail },
          'Falha ao registrar opt-out vindo de e-mail.',
        );
      });

      if (lead) {
        const leadWithContact = await prisma.lead.findFirst({
          where: { id: lead.id, organizationId },
          select: { contactId: true, customFields: true },
        });
        const currentLeadFields = (leadWithContact?.customFields as Record<string, unknown>) || {};
        await prisma.lead.update({
          where: { id: lead.id },
          data: {
            customFields: { ...currentLeadFields, optOut: true, optOutEmail: true },
          },
        });
        if (leadWithContact?.contactId) {
          const contact = await prisma.contact.findFirst({
            where: { id: leadWithContact.contactId, organizationId },
            select: { customFields: true },
          });
          const contactFields = (contact?.customFields as Record<string, unknown>) || {};
          await prisma.contact.update({
            where: { id: leadWithContact.contactId },
            data: {
              customFields: {
                ...contactFields,
                optOut: true,
                optOutEmail: true,
                optedOutAt: new Date().toISOString(),
                optOutReason: 'Solicitação de opt-out via e-mail',
              },
            },
          });
        }
      }
    }

    if (!lead) return { status: 'lead-not-found' };

    const priorMessages = await prisma.emailMessage.findMany({
      where: {
        organizationId,
        leadId: lead.id,
        providerMessageId: { not: email.providerMessageId },
      },
      orderBy: { receivedAt: 'asc' },
      take: 40,
      select: { direction: true, body: true },
    });

    const outcome = await handleEmailReply(
      { ...email, leadId: lead.id },
      priorMessages as Array<{ direction: 'inbound' | 'outbound'; body: string | null }>,
      emailIntentClassifier,
    );

    if (outcome.signalDraft) {
      await prismaConversationSignalPort.record(outcome.signalDraft);
    }

    await prisma.timelineEvent
      .create({
        data: {
          type: 'email',
          description: email.subject
            ? `Resposta recebida por e-mail: "${email.subject.slice(0, 200)}"`
            : 'Resposta recebida por e-mail.',
          leadId: lead.id,
        },
      })
      .catch((error) => {
        // A mensagem já foi persistida acima — a falha aqui não pode apagar essa evidência.
        logger.error(
          { err: error, leadId: lead.id },
          'Falha ao registrar réplica de e-mail no timeline do lead.',
        );
      });

    return { status: 'recorded', leadId: lead.id };
  });
}

/**
 * Porta programática de ingestão — usada pelo caminho HTTP abaixo e, no futuro, por um sync
 * IMAP que monta `InboundEmailReply` via `src/lib/integrations/email/inboundAdapter.ts` sem
 * passar por HTTP. Aplica exatamente o mesmo pipeline (auto-reply → dedup → lead → opt-out →
 * classificação → timeline); nenhum passo é duplicado.
 *
 * `senderAuth` é observacional: `fail`/`permerror` em SPF, DKIM ou DMARC gera warn de auditoria,
 * nunca rejeição — no caminho HTTP o HMAC já autenticou o provedor, e no caminho IMAP a
 * decisão de rejeição por autenticação de domínio cabe à política do sync (Squad 20), não a
 * esta função.
 */
export async function ingestInboundEmailReply(
  email: InboundEmailReply,
  toEmail: string,
  leadIdHint: string | null,
  senderAuth?: SenderAuthResults | null,
): Promise<HandleOutcome> {
  if (senderAuth) {
    const failed = (['spf', 'dkim', 'dmarc'] as const).filter(
      (k) => senderAuth[k] === 'fail' || senderAuth[k] === 'permerror',
    );
    if (failed.length > 0) {
      logger.warn(
        { organizationId: email.organizationId, fromEmail: email.fromEmail, failed },
        'E-mail inbound com veredito de autenticação de domínio reprovado (observacional).',
      );
    }
  }
  return recordInboundEmail(email.organizationId, email, toEmail, leadIdHint);
}

function asSenderAuth(value: unknown): SenderAuthResults | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const pick = (k: string) =>
    k === 'raw' ? cleanFreeText(v[k]) : (cleanCopyValue(v[k])?.toLowerCase() ?? null);
  return { spf: pick('spf'), dkim: pick('dkim'), dmarc: pick('dmarc'), raw: pick('raw') };
}

async function handleInboundEmail(req: Request, res: Response): Promise<void> {
  const secret = env.EMAIL_INBOUND_WEBHOOK_SECRET;
  if (!secret) {
    // Fail-closed: sem segredo configurado, aceitar o payload deixaria qualquer um que
    // descobrisse esta URL forjar réplicas de e-mail em nome de um lead.
    logger.error(
      'Webhook de e-mail de entrada recebido, mas EMAIL_INBOUND_WEBHOOK_SECRET não está configurado.',
    );
    // 401 (não 5xx): sem segredo a entrega é não autenticável; a falha de configuração fica no log.
    res.status(401).json({ success: false, error: 'Assinatura inválida.' });
    return;
  }

  const rawBody = readRawWebhookBody(req);
  if (!rawBody) {
    logger.error(
      'Webhook de e-mail de entrada sem corpo bruto — a rota precisa ser montada antes do express.json().',
    );
    res.status(500).json({ success: false, error: 'Configuração de rota inválida.' });
    return;
  }

  if (!isValidSignature(rawBody, req.header('x-email-inbound-signature'), secret)) {
    logger.warn('Webhook de e-mail de entrada com assinatura inválida — descartado.');
    res.status(401).json({ success: false, error: 'Assinatura inválida.' });
    return;
  }

  const timestamp = req.header('x-email-timestamp') || req.header('x-timestamp');
  const tsValidation = validateWebhookTimestamp(timestamp);
  if (!tsValidation.valid) {
    logger.warn('Webhook rejeitado por timestamp inválido (Replay Protection)');
    res.status(401).json({ success: false, error: 'Timestamp inválido ou expirado.' });
    return;
  }

  let payload: EmailInboundPayload;
  try {
    payload = JSON.parse(rawBody.toString('utf8'));
  } catch {
    res.status(400).json({ success: false, error: 'Corpo não é JSON válido.' });
    return;
  }

  const organizationId = asString(payload.organizationId);
  const providerMessageId = asString(payload.providerMessageId);
  const fromEmail = cleanCopyEmail(payload.fromEmail);
  const toEmail = cleanCopyEmail(payload.toEmail) ?? '';
  const body = cleanFreeText(payload.body);
  const providerMessageId = normalizeMessageId(asString(payload.providerMessageId));
  const fromEmail = asString(payload.fromEmail);
  const toEmail = asString(payload.toEmail) ?? '';
  const body = asString(payload.body);

  if (
    !organizationId ||
    !providerMessageId ||
    !fromEmail ||
    !/^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(fromEmail.trim())
  ) {
    res.status(400).json({
      success: false,
      error: 'organizationId, providerMessageId e fromEmail são obrigatórios.',
    });
    return;
  }

  const fp = webhookDeliveryFingerprint(organizationId, providerMessageId);
  const replayResult = await claimWebhookDelivery('email', fp);
  if (replayResult === 'replay') {
    logger.warn({ organizationId, providerMessageId }, 'Webhook de e-mail duplicado — descartado.');
    res.status(200).json({ success: true, outcome: 'duplicate' });
    return;
  }

  const sanitizedBody = sanitizeInboundEmailBody(body);

  const email: InboundEmailReply = {
    organizationId,
    leadId: asString(payload.leadId) ?? '',
    providerMessageId,
    inReplyTo: normalizeMessageId(asString(payload.inReplyTo)),
    fromEmail,
    subject: cleanFreeText(payload.subject),
    // Assunto é cabeçalho (RFC 5322: linha ≤998 octetos); sem teto, um payload
    // assinado poderia persistir ~1 MB de "assunto" e poluir timeline/classificação.
    subject: asString(payload.subject)?.slice(0, 998) ?? null,
    body: sanitizedBody,
    autoSubmittedHeader: asString(payload.autoSubmittedHeader),
    receivedAt: (() => {
      const raw = asString(payload.receivedAt);
      const parsed = raw ? new Date(raw) : new Date();
      if (Number.isNaN(parsed.getTime())) return new Date();
      // Mesmo critério do inboundAdapter (caminho IMAP): Date além de 5 min no
      // futuro é relógio/forja do remetente — vira o instante de recebimento,
      // senão envenena ordenação do histórico e a janela de mensagens prévias.
      return parsed.getTime() > Date.now() + 5 * 60_000 ? new Date() : parsed;
    })(),
  };

  try {
    const outcome = await ingestInboundEmailReply(
      email,
      toEmail,
      asString(payload.leadId),
      asSenderAuth(payload.senderAuth),
    );

    res.status(200).json({ success: true, outcome: outcome.status });
  } catch (error: any) {
    // Libera o claim de replay: sem isto a reentrega do provedor (após o 5xx abaixo)
    // seria descartada como duplicada e a mensagem se perderia por 30 min.
    if (replayResult === 'fresh') await releaseWebhookDelivery('email', fp);
    // 5xx de propósito: um provedor real reentrega com backoff, e a idempotência por
    // providerMessageId garante que a reentrega não duplica a mensagem já persistida.
    logger.error(
      { err: error, organizationId },
      'Falha ao processar webhook de e-mail de entrada.',
    );
    res.status(500).json({ success: false, error: 'Falha ao processar réplica de e-mail.' });
  }
}

const router = Router();

// express.raw porque a assinatura HMAC é calculada sobre os bytes exatos do corpo — mesmo esquema
// de birthVoice.webhook.ts. Rota montada antes do express.json() global em server.ts.
router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), handleInboundEmail);

export const emailReplyWebhookRoutes = router;
