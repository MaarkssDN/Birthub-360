import { type NextFunction, type Request, type Response, Router } from 'express';
import { toE164BR } from '../../../lib/phone.js';
import { prisma } from '../../../lib/prisma.js';
import { enqueueWhatsAppCommand } from '../../../lib/queue/whatsappCommand.queue.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { getWhatsAppStatus } from './whatsapp.service.js';
import { recordWhatsAppOptIn, revokeWhatsAppOptIn } from './whatsappConsent.service.js';
import { listConversations } from './whatsappMessage.service.js';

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
  const value = req.header('x-idempotency-key');
  return value?.trim() || undefined;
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
      const phoneE164 = typeof req.query.phone === 'string' ? toE164BR(req.query.phone) : undefined;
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
      const { organizationId } = (req as AuthRequest).user;
      const status = await getWhatsAppStatus(organizationId);
      res.json({ success: true, data: status });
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

router.post(
  '/send',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const { number, text } = req.body;
      if (!number || !text) {
        res.status(400).json({ success: false, error: 'number e text são obrigatórios.' });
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
      const { action, contactId, leadId, phone, source } = (req.body ?? {}) as {
        action?: string;
        contactId?: string;
        leadId?: string;
        phone?: string;
        source?: string;
      };

      if (action !== 'grant' && action !== 'revoke') {
        res.status(400).json({
          success: false,
          error: "action é obrigatório e deve ser 'grant' ou 'revoke'.",
        });
        return;
      }
      // Tipos na borda: valor não-string (número, objeto...) → 400, nunca 500 em `phone.replace`.
      for (const [field, value] of Object.entries({ contactId, leadId, phone, source })) {
        if (value !== undefined && value !== null && typeof value !== 'string') {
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

      const subject = {
        contactId: contactId ?? null,
        leadId: leadId ?? null,
        phoneE164: phone ? toE164BR(phone) : null,
      };

      const result =
        action === 'grant'
          ? await recordWhatsAppOptIn(organizationId, {
              ...subject,
              source: source ?? 'manual_record',
              grantedByUserId: userId,
            })
          : await revokeWhatsAppOptIn(organizationId, subject);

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

export const whatsappRoutes = router;
