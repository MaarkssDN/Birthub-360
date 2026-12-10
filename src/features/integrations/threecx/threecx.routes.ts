import express, { type NextFunction, type Request, type Response, Router } from 'express';
import { env } from '../../../config/env.js';
import { logger } from '../../../lib/logger.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import {
  claimWebhookDelivery,
  validateWebhookTimestamp,
  webhookDeliveryFingerprint,
} from '../../../shared/security/webhookReplayGuard.js';
import { isUnparsedEmptyBody, isValidSignature } from '../birth-voice/birthVoice.helpers.js';
import { webhookPostOnly } from '../shared/webhookMethodGuard.js';
import {
  connect3CX,
  disconnect3CX,
  list3CXConnections,
  make3CXCall,
  process3CXWebhook,
  test3CXConnection,
} from './threecx.service.js';

const router = Router();
const managementRoles = requireRole(['ADMIN', 'GESTOR']);

// Webhook do PABX 3CX Call Flow: quem chama é o servidor 3CX do cliente, não um usuário logado,
// então não passa por authenticateToken — a autenticidade é provada por uma assinatura HMAC sobre
// os bytes crus do corpo (mesmo esquema do webhook do Birth Voices Hub em birthVoice.webhook.ts).
// Precisa de express.raw() (não express.json()) porque a assinatura é calculada sobre o corpo cru;
// esta rota é montada em server.ts ANTES do express.json() global, então funciona sem parsing prévio.
export const threecxWebhookRouter = Router();
threecxWebhookRouter.post(
  '/',
  express.raw({ type: '*/*', limit: '256kb' }),
  async (req: Request, res: Response) => {
    // Sem assinatura não há o que validar, com ou sem segredo configurado: 401 antes de qualquer
    // verificação de configuração. Evita responder 5xx (e revelar o estado de configuração) a
    // quem nem tentou assinar o corpo; o 503 fica restrito a uma entrega assinada que não temos
    // como verificar.
    const signature = req.header('x-3cx-signature');
    if (!signature) {
      res.status(401).json({ success: false, error: 'Assinatura ausente.' });
      return;
    }

    const secret = env.THREECX_WEBHOOK_SECRET;
    if (!secret) {
      // Fail-closed: sem segredo não há como distinguir o PABX do cliente de qualquer um que
      // descubra esta URL — aceitar o payload deixaria qualquer pessoa injetar eventos de chamada
      // falsos.
      logger.error('Webhook do 3CX recebido, mas THREECX_WEBHOOK_SECRET não está configurado.');
      res.status(503).json({ success: false, error: 'Webhook não configurado.' });
      return;
    }

    const rawBody = req.body;
    if (!Buffer.isBuffer(rawBody)) {
      if (isUnparsedEmptyBody(rawBody)) {
        // express.raw não produz Buffer sem corpo/Content-Type: erro do chamador, não da rota.
        res.status(400).json({ success: false, error: 'Corpo ausente.' });
        return;
      }
      logger.error(
        'Webhook do 3CX sem corpo bruto — a rota precisa ser montada antes do express.json().',
      );
      res.status(500).json({ success: false, error: 'Configuração de rota inválida.' });
      return;
    }

    if (!isValidSignature(rawBody, signature, secret)) {
      logger.warn('Webhook do 3CX com assinatura inválida — descartado.');
      res.status(401).json({ success: false, error: 'Assinatura inválida.' });
      return;
    }

    const timestamp = req.header('x-3cx-timestamp') || req.header('x-timestamp');
    const tsValidation = validateWebhookTimestamp(timestamp);
    if (!tsValidation.valid) {
      logger.warn('Webhook rejeitado por timestamp inválido (Replay Protection)');
      res.status(401).json({ success: false, error: 'Timestamp inválido ou expirado.' });
      return;
    }

    // Mesmo raciocínio de birthVoice.webhook.ts: a assinatura é função do corpo cru, então serve
    // de fingerprint de entrega. Ver webhookReplayGuard.ts.
    const replayCheck = await claimWebhookDelivery('3cx', webhookDeliveryFingerprint(signature));
    if (replayCheck === 'replay') {
      res.status(200).json({ success: true, outcome: 'duplicate-delivery' });
      return;
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      res.status(400).json({ success: false, error: 'Corpo não é JSON válido.' });
      return;
    }

    try {
      const result = await process3CXWebhook(payload);
      res.json({ success: true, data: result });
    } catch (error: any) {
      logger.error({ err: error }, 'Falha ao processar webhook do 3CX.');
      res.status(500).json({ success: false, error: 'Falha ao processar webhook.' });
    }
  },
);

threecxWebhookRouter.all('/', webhookPostOnly);

// Rotas protegidas (exigem autenticação e tenant)
router.get('/connections', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const data = await list3CXConnections(organizationId);
    res.json({ success: true, data });
  } catch (error: any) {
    next(error);
  }
});

router.post(
  '/connect',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await connect3CX(organizationId, req.body);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/connections/:connectionId/test',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await test3CXConnection(
        organizationId,
        routeParam(req.params.connectionId, 'connectionId'),
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/disconnect/:connectionId',
  managementRoles,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      await disconnect3CX(organizationId, routeParam(req.params.connectionId, 'connectionId'));
      res.json({ success: true });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/call',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      // `email` é opcional e só fortalece a checagem de opt-out (ver comentário em
      // make3CXCall/threecx.service.ts) — nunca obrigatório para completar a chamada.
      const { connectionId, phoneNumber, leadId, email } = req.body;
      const data = await make3CXCall(organizationId, connectionId, phoneNumber, leadId, email);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  },
);

export const threecxRoutes = router;
