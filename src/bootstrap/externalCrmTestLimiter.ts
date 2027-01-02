import type { Request } from 'express';
import rateLimit, { ipKeyGenerator, type Store } from 'express-rate-limit';
import type { AuthRequest } from '../shared/middlewares/authenticateToken.js';

/**
 * Rate limit dedicado do POST /api/integrations/external-crm/:id/test (PR-835 residual).
 * Cada chamada dispara uma requisição autenticada ao CRM externo com a credencial
 * armazenada do tenant — sem limite próprio, só o apiLimiter genérico por IP
 * (600/15min) continha abuso/enumeração de credenciais. Chave por tenant+usuário
 * (mesmo raciocínio SEC-008b do aiLimiter: NAT compartilhado não mistura cotas),
 * com fallback por IP quando a identidade ainda não está no request.
 */
export function externalCrmTestRateLimitKey(req: Request): string {
  const user = (req as Partial<AuthRequest>).user;
  if (user?.organizationId && user?.id) {
    return `external-crm-test:${user.organizationId}:${user.id}`;
  }
  return ipKeyGenerator(req.ip || 'unknown');
}

/** Só o POST .../:id/test consome a cota; demais rotas do router passam direto.
 * req.path chega relativo ao mount (/api/integrations/external-crm), mas a
 * forma completa também é aceita; sem :id ou aninhada não consome a cota. */
export function isExternalCrmTestRequest(req: Request): boolean {
  return (
    req.method === 'POST' &&
    /^(?:\/api\/integrations\/external-crm)?\/[^/]+\/test\/?$/.test(req.path)
  );
}

export function createExternalCrmTestLimiter(max: number, store?: Store) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: externalCrmTestRateLimitKey,
    skip: (req) => !isExternalCrmTestRequest(req),
    store,
    message: {
      success: false,
      valid: false,
      code: 'RATE_LIMITED',
      error: 'Muitos testes de conexão solicitados. Tente novamente em 15 minutos.',
    },
  });
}
