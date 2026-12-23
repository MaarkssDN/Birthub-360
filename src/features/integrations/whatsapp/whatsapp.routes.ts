import { createHash, timingSafeEqual } from 'node:crypto';
import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { requestContext } from '../../../lib/async-context.js';
import { organizationIdFromEvolutionInstance } from '../../../lib/integrations/whatsapp/evolution.client.js';
import { logger } from '../../../lib/logger.js';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { redisStoreOrMemory } from '../../../bootstrap/rateLimiters.js';
import { toE164BR } from '../../../lib/phone.js';
import { prisma } from '../../../lib/prisma.js';
import { enqueueWhatsAppCommand } from '../../../lib/queue/whatsappCommand.queue.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { getWhatsAppStatus, recordEvolutionWhatsAppStatus } from './whatsapp.service.js';
import { recordWhatsAppOptIn, revokeWhatsAppOptIn } from './whatsappConsent.service.js';
import { listConversations, persistWhatsAppMessage } from './whatsappMessage.service.js';

const router = Router();
const managementRoles = requireRole(['ADMIN', 'GESTOR']);

/**
 * connect/disconnect dependem do broker (ENABLE_QUEUES + REDIS_URL). Sem ele, o enqueue lança um
 * Error genérico (src/lib/queue/whatsappCommand.queue.ts, dono: Agente 23) que virava 500 com
 * stack. Ambiente sem broker é estado de configuração do servidor → 409 explícito, documentado em
 * docs/openapi.yaml; qualquer outro erro continua propagando para o errorHandler.
 */
async function enqueueSessionCommand(
  type: 'connect' | 'disconnect',
  organizationId: string,
  key: string | undefined,
) {
  try {
    return await enqueueWhatsAppCommand({ type, organizationId }, key);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('WhatsApp command broker unavailable')) {
      throw new AppError(
        'Fila de comandos do WhatsApp indisponível neste ambiente (ENABLE_QUEUES e REDIS_URL são obrigatórios).',
        409,
      );
    }
    throw error;
  }
}
// Piso de leitura das conversas/mensagens/sinais/status: conteúdo de WhatsApp é PII de leads
// (e /status expõe QR da sessão, vetor de sequestro se vazado). VISUALIZADOR não lê
// (auditoria 2026-11-15, P2-03 — antes esses GETs não tinham requireRole algum).
const readRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

function idempotencyKey(req: Request): string | undefined {
  const value = req.header('x-idempotency-key')?.trim();
  // Chave vira parte do jobId no Redis: sem teto, header gigante vira chave gigante.
  if (!value || value.length > 128) return undefined;
  return value;
}

router.get(
  '/conversations',
  readRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const conversations = await listConversations(organizationId);
      res.json({ success: true, data: conversations });
    } catch (error: any) {
      next(error);
    }
  },
);

router.get(
  '/messages',
  readRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const leadId = typeof req.query.leadId === 'string' ? req.query.leadId : undefined;
      const rawPhone = typeof req.query.phone === 'string' ? req.query.phone : undefined;
      const phoneE164 = rawPhone ? toE164BR(rawPhone) : undefined;
      // Telefone inválido NÃO pode degradar para "sem filtro": antes devolvia as 50
      // mensagens mais recentes do tenant inteiro para uma busca que era de um número.
      if (rawPhone && !phoneE164) {
        res.status(400).json({ success: false, error: 'phone inválido.' });
        return;
      }
      const messages = await prisma.whatsAppMessage.findMany({
        where: {
          organizationId,
          ...(leadId ? { leadId } : {}),
          ...(phoneE164 ? { phoneE164 } : {}),
        },
        orderBy: { receivedAt: 'desc' },
        take: 50,
      });
      res.json({ success: true, data: messages });
    } catch (error: any) {
      next(error);
    }
  },
);

router.get(
  '/signals',
  readRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const leadId = typeof req.query.leadId === 'string' ? req.query.leadId : undefined;
      if (!leadId) {
        res.status(400).json({ success: false, error: 'leadId é obrigatório.' });
        return;
      }
      const signals = await prisma.conversationSignal.findMany({
        where: { organizationId, leadId },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      res.json({ success: true, data: signals });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/connect',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const command = await enqueueSessionCommand('connect', organizationId, idempotencyKey(req));
      res
        .status(202)
        .json({ success: true, message: 'WhatsApp connect command queued.', data: command });
    } catch (error: any) {
      next(error);
    }
  },
);

router.get(
  '/status',
  readRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, role } = (req as AuthRequest).user;
      const status = await getWhatsAppStatus(organizationId);
      // QR é credencial de vínculo da sessão: papéis operacionais (CLOSER/SDR) veem só o
      // status, nunca o QR (vetor de sequestro da sessão do tenant).
      const data = role === 'ADMIN' || role === 'GESTOR' ? status : { ...status, qr: null };
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/disconnect',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const command = await enqueueSessionCommand(
        'disconnect',
        organizationId,
        idempotencyKey(req),
      );
      res
        .status(202)
        .json({ success: true, message: 'WhatsApp disconnect command queued.', data: command });
    } catch (error: any) {
      next(error);
    }
  },
);

// Limiter dedicado do envio manual, por organização (SEC-008b): o apiLimiter genérico
// (600/15min por IP) deixa enfileirar ordens de magnitude acima da cadência anti-ban de
// despacho (3–8s por mensagem via Baileys) — a fila viraria backlog de spam e o número do
// tenant, alvo de banimento. 60 envios/15min por org cobre o uso manual da tela com folga;
// campanha em massa não passa por esta rota. Em produção com Redis o contador é global
// (prefixo rl:wa-send:, isolado dos demais limiters por org); sem Redis cai no
// MemoryStore por processo e o teto efetivo é 60×nº de instâncias (fallback declarado).
export const WHATSAPP_SEND_RATE_LIMIT_MAX = 60;
const sendLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: WHATSAPP_SEND_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) =>
    (req as AuthRequest).user?.organizationId || ipKeyGenerator(req.ip || 'unknown'),
  store: redisStoreOrMemory('rl:wa-send:'),
  message: {
    success: false,
    error: 'Muitos envios de WhatsApp enfileirados. Tente novamente em 15 minutos.',
  },
});

router.post(
  '/send',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  sendLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { number, text } = (req.body ?? {}) as { number?: unknown; text?: unknown };
      // Tipos/tamanhos na borda: objeto/número virando job quebra o worker (500/DLQ)
      // em vez de 400; texto sem teto vira payload abusivo na fila e no provedor.
      if (
        typeof number !== 'string' ||
        typeof text !== 'string' ||
        !number.trim() ||
        !text.trim() ||
        number.length > 32 ||
        text.length > 4096
      ) {
        res.status(400).json({
          success: false,
          error:
            'number e text são obrigatórios (texto, number até 32 e text até 4096 caracteres).',
        });
        return;
      }

      const command = await enqueueWhatsAppCommand(
        {
          type: 'send',
          organizationId,
          number,
          text,
        },
        idempotencyKey(req),
      );
      res
        .status(202)
        .json({ success: true, message: 'Mensagem enfileirada para envio.', data: command });
    } catch (error: any) {
      next(error);
    }
  },
);

/**
 * PEND-135: registro/revogação do consentimento OPT-IN de WhatsApp do titular
 * (`Contact.customFields.whatsappOptIn` + cadeia de auditoria). É o caminho operacional para
 * um operador registrar que o titular autorizou mensagens iniciadas pela empresa — sem ele,
 * os envios automatizados com `requireOptInConsent` permanecem bloqueados (fail-closed).
 * Body: { action: 'grant' | 'revoke', contactId?, leadId?, phone?, source? }.
 */
router.post(
  '/consent',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const { action, contactId, leadId, phone, source, channel, manifestedAt, termsVersion } =
        (req.body ?? {}) as {
          action?: string;
          contactId?: string;
          leadId?: string;
          phone?: string;
          source?: string;
          channel?: string;
          manifestedAt?: string;
          termsVersion?: string;
        };

      if (action !== 'grant' && action !== 'revoke') {
        res.status(400).json({
          success: false,
          error: "action é obrigatório e deve ser 'grant' ou 'revoke'.",
        });
        return;
      }
      // Tipos na borda: valor não-string (número, objeto...) → 400, nunca 500 em `phone.replace`.
      for (const [field, value] of Object.entries({
        contactId,
        leadId,
        phone,
        source,
        channel,
        manifestedAt,
        termsVersion,
      })) {
        if (value !== undefined && value !== null && typeof value !== 'string') {
      for (const [field, value] of Object.entries({ contactId, leadId, phone, source })) {
        if (
          value !== undefined &&
          value !== null &&
          (typeof value !== 'string' || value.length > 256)
        ) {
          res.status(400).json({ success: false, error: `Campo "${field}" deve ser texto.` });
          return;
        }
      }
      if (!contactId && !leadId && !phone) {
        res.status(400).json({
          success: false,
          error: 'Informe ao menos um identificador do titular: contactId, leadId ou phone.',
        });
        return;
      }
      // `source` é persistido em customFields e na cadeia de auditoria — rótulo curto de
      // origem, nunca texto livre ilimitado (evita despejar PII/lixo na prova de consentimento).
      if (source && source.trim().length > 120) {
        res.status(400).json({ success: false, error: 'Campo "source" excede 120 caracteres.' });
        return;
      }

      const subject = {
        contactId: contactId ?? null,
        leadId: leadId ?? null,
        phoneE164: phone ? toE164BR(phone) : null,
      };

      const result =
        action === 'grant'
          ? await recordWhatsAppOptIn(organizationId, {
              ...subject,
              source: source ?? null,
              channel: channel ?? null,
              manifestedAt: manifestedAt ?? null,
              termsVersion: termsVersion ?? null,
              grantedByUserId: userId,
            })
          : await revokeWhatsAppOptIn(organizationId, subject);

      if (!result.recorded && result.reason === 'evidence_required') {
        res.status(400).json({
          success: false,
          error:
            'Grant exige evidência da manifestação do titular: source e channel das listas permitidas e manifestedAt (ISO, não futuro).',
        });
        return;
      }
      if (!result.recorded && result.reason === 'audit_chain_failed') {
        res.status(503).json({
          success: false,
          error: 'Prova de consentimento indisponível no momento; grant não registrado.',
        });
        return;
      }
      if (!result.recorded && result.reason === 'contact_not_found') {
        res.status(404).json({
          success: false,
          error: 'Nenhum contato do titular encontrado nesta organização.',
        });
        return;
      }

      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  },
);

/**
 * Webhook de entrada da Evolution API 2.3.8 (Blueprint 45 Onda 1, Agente 56).
 *
 * Montado em `src/bootstrap/routes.ts` ANTES do mount autenticado de `/api/whatsapp`:
 * quem chama é o container da Evolution (rede interna/loopback), não um usuário. A
 * autenticação é o segredo compartilhado em header (`x-evolution-webhook-secret`,
 * configurado na criação da instância), comparado em tempo constante; sem segredo
 * configurado no servidor, responde 503 e nada é escrito. O tenant é resolvido da
 * instância (`bh-<organizationId>`) e validado contra organização existente ANTES de
 * qualquer escrita. Mensagem entra só por `persistWhatsAppMessage` — o mesmo caminho do
 * Baileys, incluindo STOP/SAIR → opt-out + purga de fila + revogação de opt-in (69 Eli).
 * Replay é idempotente pela unicidade `organizationId+waMessageId` da persistência.
 * Corpo/telefone nunca são logados aqui.
 */
const evolutionWebhookSchema = z.object({
  event: z.string().min(1).max(64),
  instance: z.string().min(1).max(160),
  data: z.unknown().optional(),
});

const EVOLUTION_WEBHOOK_EVENTS = new Set([
  'MESSAGES_UPSERT',
  'CONNECTION_UPDATE',
  'QRCODE_UPDATED',
]);

function evolutionWebhookSecretMatches(provided: string | undefined): boolean {
  const expected = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!expected || !provided) return false;
  // Hash dos dois lados: timingSafeEqual exige buffers do mesmo tamanho e o comprimento
  // do segredo não vaza pelo tempo de comparação.
  const a = createHash('sha256').update(provided).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function evolutionMessageText(data: Record<string, unknown>): string | null {
  const message = asRecord(data.message);
  if (!message) return null;
  const extended = asRecord(message.extendedTextMessage);
  const image = asRecord(message.imageMessage);
  const video = asRecord(message.videoMessage);
  for (const candidate of [message.conversation, extended?.text, image?.caption, video?.caption]) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  return null;
}

export const evolutionWebhookRoutes = Router();

evolutionWebhookRoutes.post(
  '/evolution/webhook',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!process.env.EVOLUTION_WEBHOOK_SECRET?.trim()) {
        res.status(503).json({ success: false, error: 'Webhook Evolution não configurado.' });
        return;
      }
      if (!evolutionWebhookSecretMatches(req.header('x-evolution-webhook-secret'))) {
        res.status(401).json({ success: false, error: 'Não autorizado.' });
        return;
      }

      const parsed = evolutionWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ success: false, error: 'Payload inválido.' });
        return;
      }
      const event = parsed.data.event.toUpperCase().replace(/\./g, '_');
      if (!EVOLUTION_WEBHOOK_EVENTS.has(event)) {
        // Evento fora da allowlist: aceito e ignorado, sem escrita.
        res.json({ success: true, data: { ignored: true } });
        return;
      }

      const organizationId = organizationIdFromEvolutionInstance(parsed.data.instance);
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Instância inválida.' });
        return;
      }
      const organization = await prisma.organization.findUnique({
        where: { id: organizationId },
        select: { id: true },
      });
      if (!organization) {
        // Não revela se a organização existe para quem não conhece o segredo — aqui o
        // segredo já foi validado, então 404 é só diagnóstico operacional.
        res.status(404).json({ success: false, error: 'Organização não encontrada.' });
        return;
      }

      const data = asRecord(parsed.data.data) ?? {};

      if (event === 'CONNECTION_UPDATE') {
        const state = typeof data.state === 'string' ? data.state : null;
        if (state === 'open') {
          await recordEvolutionWhatsAppStatus(organizationId, 'connected', null);
        } else if (state === 'connecting') {
          await recordEvolutionWhatsAppStatus(organizationId, 'connecting', null);
        } else if (state === 'close') {
          await recordEvolutionWhatsAppStatus(organizationId, 'disconnected', null);
        }
        res.json({ success: true, data: { handled: event } });
        return;
      }

      if (event === 'QRCODE_UPDATED') {
        const qrcode = asRecord(data.qrcode);
        const qr =
          (typeof data.base64 === 'string' && data.base64) ||
          (typeof qrcode?.base64 === 'string' && qrcode.base64) ||
          null;
        await recordEvolutionWhatsAppStatus(organizationId, 'connecting', qr);
        res.json({ success: true, data: { handled: event } });
        return;
      }

      // MESSAGES_UPSERT
      const key = asRecord(data.key);
      const waMessageId = typeof key?.id === 'string' ? key.id : null;
      const remoteJid = typeof key?.remoteJid === 'string' ? key.remoteJid : null;
      if (!waMessageId || !remoteJid) {
        res.status(400).json({ success: false, error: 'Payload de mensagem inválido.' });
        return;
      }
      await requestContext.run({ tenantId: organizationId }, () =>
        persistWhatsAppMessage({
          organizationId,
          waMessageId,
          direction: key?.fromMe === true ? 'outbound' : 'inbound',
          remoteJid,
          body: evolutionMessageText(data),
        }),
      );
      logger.info({ organizationId, event }, '[whatsapp] Webhook Evolution processado');
      res.json({ success: true, data: { handled: event } });
    } catch (error: any) {
      next(error);
    }
  },
);

export const whatsappRoutes = router;
