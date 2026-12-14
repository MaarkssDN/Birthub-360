import express, { type RequestHandler, Router } from 'express';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { logger } from '../../lib/logger.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { TenantRateLimiter } from '../../shared/middlewares/tenantRateLimiter.js';
import {
  issueLiveKitAgentToken,
  issueLiveKitToken,
  liveKitConfigStatus,
} from './livekit-token.service.js';
import { verifyLiveKitWebhook } from './livekit-webhook.service.js';

/**
 * POST /api/voice/livekit/token — token de sala LiveKit para o navegador.
 * POST /api/voice/livekit/agent-token — token do participante agente
 * (worker de voz), somente ADMIN/GESTOR.
 *
 * Montado atrás de authenticateToken + requireTenant (bootstrap/routes.ts):
 * organizationId e userId vêm exclusivamente da sessão. Qualquer
 * organizationId no corpo é ignorado de propósito — o tenant nunca é
 * escolhido pelo cliente. Sem SIP/PSTN e sem gravação nesta entrega
 * (gravação/retenção seguem o consentimento já decidido — ressalva R2 do G4).
 */
export const liveKitRoutes = Router();

/**
 * Limite de emissão por tenant (janela fixa em memória por processo — em
 * múltiplas instâncias o teto efetivo é por instância; o limitador global
 * de /api continua valendo por cima). Token é credencial de sala: emissão
 * em massa é abuso, não uso normal (TTL de 10 min, reconexão esparsa).
 */
export const liveKitTokenLimiter = new TenantRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Limite de emissão de tokens LiveKit atingido para esta organização.',
});
const limitTokenIssuance = liveKitTokenLimiter.getRateLimiter();

function handleToken(issue: typeof issueLiveKitToken, role: 'browser' | 'agent'): RequestHandler {
  return (req, res, next) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const sessionId = (req.body as { sessionId?: unknown } | undefined)?.sessionId;
      if (typeof sessionId !== 'string' || !sessionId.trim()) {
        throw new AppError('sessionId é obrigatório para emitir o token LiveKit.', 400);
      }
      const result = issue({ organizationId, userId, sessionId: sessionId.trim() });
      // Auditoria sem credencial: sala/identidade/papel/expiração, nunca o
      // token nem a chave/segredo (custódia Marcelo + Safira, R1 do G4).
      logger.info(
        { roomName: result.roomName, identity: result.identity, role, expiresAt: result.expiresAt },
        '[LiveKit] Token de sala emitido',
      );
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };
}

// Status de homologação: só gestão, só booleanos (sem credencial/URL).
liveKitRoutes.get('/status', requireRole(['ADMIN', 'GESTOR']), (_req, res) => {
  res.status(200).json({ success: true, data: liveKitConfigStatus() });
});

liveKitRoutes.post('/token', limitTokenIssuance, handleToken(issueLiveKitToken, 'browser'));
liveKitRoutes.post(
  '/agent-token',
  requireRole(['ADMIN', 'GESTOR']),
  limitTokenIssuance,
  handleToken(issueLiveKitAgentToken, 'agent'),
);

/**
 * POST /api/voice/livekit/webhook — eventos do servidor LiveKit.
 * Montado SEM authenticateToken (bootstrap/routes.ts): quem autentica é a
 * assinatura HS256 + hash do corpo bruto, verificados fail-closed no
 * serviço. Só registra tipo/sala/identidade; nenhum áudio é persistido.
 */
export const liveKitWebhookRoutes = Router();

liveKitWebhookRoutes.post('/', express.raw({ type: '*/*', limit: '256kb' }), (req, res, next) => {
  try {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const event = verifyLiveKitWebhook(rawBody, req.headers.authorization);
    logger.info({ ...event }, '[LiveKit] Webhook recebido');
    res.status(200).json({ success: true, data: { received: true } });
  } catch (error) {
    next(error);
  }
});
