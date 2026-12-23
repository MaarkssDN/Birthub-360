import type { NextFunction, Request, Response } from 'express';
import { logger } from '../../lib/logger.js';
import { getTenantPrisma } from '../../lib/tenant-prisma.js';
import type { AuthRequest } from './authenticateToken.js';
// Nota de RBAC: este arquivo já teve `requirePermission`/`requireAnyPermission`, baseados num
// sistema de permissões (SUPER_ADMIN/TENANT_OWNER/.../GUEST) que nunca esteve conectado a nenhuma
// rota e divergia do papel realmente gravado no banco (User.role, ADMIN/GESTOR/CLOSER/SDR/
// VISUALIZADOR). Removidos na unificação de RBAC - usar `requireRole` (`./requireRole.js`), que é
// o middleware de autorização por papel efetivamente usado em todas as rotas, com fonte canônica
// em `src/lib/auth/authorization.ts`.

export const requireTenant = (req: Request, res: Response, next: NextFunction): void => {
  const authReq = req as unknown as AuthRequest;
  // FIX-AUTH-93: a FIX-AUTH-70 fechou tenant só de espaços/não-string no
  // requireRole/enforceRole e a 88 no authenticateToken, mas aqui a
  // checagem era só falsy — '   ', ['org-1'], número/objeto truthy de
  // contexto parcial/malformado (mount sem o portão canônico) iam para
  // getTenantPrisma, que lança, e o usuário sem tenant válido recebia
  // 500 em vez do 403 fail-closed: a defesa em profundidade não negava
  // por si. Mesma semântica da 70/88: só string não-vazia (após trim) é
  // tenant, sem aparar o valor real passado ao client.
  const organizationId: unknown = authReq.user?.organizationId;
  if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
    // FIX-AUTH-94: logger best-effort — se lançar, a exceção propagava e o
    // 403 fail-closed nunca era enviado (mesma classe das FIX-AUTH-75/78/81/92).
    try {
      logger.warn({ userId: authReq.user?.id }, 'Access denied: Tenant ID missing');
    } catch {
      // Registro é acessório; a negação segue.
    }
    res
      .status(403)
      .json({ success: false, error: 'User is not associated with any tenant/organization.' });
  // Defesa em profundidade: mounts como /api/agent, /api/intelligence, /api/knowledge e
  // /api/bug-reports recebem authenticateToken no rate limiter (bootstrap/rateLimiters.ts),
  // não no mount da rota. Se essa ordem mudar, a ausência de usuário é 401 (não autenticado),
  // nunca 403 — e o envelope segue o padrão code/retryable do errorHandler.
  if (!authReq.user) {
    logger.warn('Access denied: unauthenticated request reached requireTenant');
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Autenticação necessária.',
      retryable: false,
    });
    return;
  }
  if (!authReq.user.organizationId) {
    logger.warn({ userId: authReq.user.id }, 'Access denied: Tenant ID missing');
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN',
      error: 'User is not associated with any tenant/organization.',
      retryable: false,
    });
    return;
  }
  try {
    authReq.db = getTenantPrisma(organizationId);
    next();
  } catch (err: any) {
    try {
      logger.error({ err }, 'Failed to set db instance');
    } catch {
      // FIX-AUTH-94: idem — o 500 genérico segue mesmo com logger quebrado.
    }
    res.status(500).json({ success: false, error: 'Internal Server Error.' });
    logger.error({ err }, 'Failed to set db instance');
    res.status(500).json({
      success: false,
      code: 'INTERNAL_ERROR',
      error: 'Internal Server Error.',
      retryable: true,
    });
  }
};
