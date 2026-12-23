/**
 * Enforcer central de RBAC do Birth Hub 360° (Bloqueadores B-01 e B-02).
 *
 * Garante autorização hierárquica fail-closed única baseada na hierarquia canônica
 * definida em `src/lib/auth/authorization.ts` (ADMIN > GESTOR > CLOSER > SDR > VISUALIZADOR).
 *
 * Toda violação gera 403 Forbidden padronizado com envelope RFC-compatível.
 */

import type { NextFunction, Request, Response } from 'express';
import {
  COMMERCIAL_INTELLIGENCE_ROLES,
  COPILOTO_IA_ROLES,
  hasRequiredRole,
  type Role,
} from '../authorization.js';

export interface AuthenticatedUser {
  id: string;
  organizationId: string;
  role: string;
  email?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

export interface ForbiddenErrorResponse {
  success: false;
  code: 'FORBIDDEN';
  error: string;
  requiredRoles: readonly string[];
  userRole?: string;
}

/**
 * Cria resposta 403 padronizada para tentativas de acesso não autorizadas.
 */
export function sendForbiddenResponse(
  res: Response,
  requiredRoles: readonly string[],
  userRole?: string,
): void {
  // FIX-AUTH-83: lista malformada já nega em hasRequiredRole (FIX-AUTH-76),
  // mas o envelope chamava requiredRoles.join direto — null/string/objeto
  // virava TypeError (500) em vez do 403 fail-closed, inclusive no ramo de
  // tenant ausente. Só array de strings entra no envelope; userRole
  // não-string (inclusive objeto com toString que lança) vira ANÔNIMO.
  const safeRequiredRoles: readonly string[] = Array.isArray(requiredRoles)
    ? requiredRoles.filter((role): role is string => typeof role === 'string')
    : [];
  const safeUserRole =
    typeof userRole === 'string' && userRole.length > 0 ? userRole : undefined;
  const payload: ForbiddenErrorResponse = {
    success: false,
    code: 'FORBIDDEN',
    error: `Acesso negado. Nível de permissão insuficiente. Necessário: [${safeRequiredRoles.join(', ')}]. Seu cargo: ${safeUserRole || 'ANÔNIMO'}.`,
    requiredRoles: safeRequiredRoles,
    userRole: safeUserRole,
  };
  res.status(403).json(payload);
}

/**
 * Middleware central que valida se o usuário autenticado possui o papel requerido.
 * Fail-closed: se req.user estiver ausente ou role for desconhecido/menor, bloqueia.
 */
export function enforceRole(allowedRoles: readonly Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as AuthenticatedRequest;

    if (!authReq.user || !authReq.user.role) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária para acessar este recurso.',
      });
      return;
    }

    // Defesa em profundidade B-01/B-02 (ONDA3-97-RBAC): `enforceRole` é export público e não
    // pode depender exclusivamente de `requireTenant`/`authenticateToken` upstream para garantir
    // o vínculo de tenant. Um `req.user` sem `organizationId` (mount futuro sem o middleware
    // canônico, ou contexto de autenticação parcial) nunca deve passar na checagem de papel.
    // FIX-AUTH-70: só espaços ou não-string também é tenant ausente.
    const organizationId: unknown = authReq.user.organizationId;
    if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
      sendForbiddenResponse(res, allowedRoles, authReq.user.role);
      return;
    }

    if (!hasRequiredRole(authReq.user.role, allowedRoles)) {
      sendForbiddenResponse(res, allowedRoles, authReq.user.role);
      return;
    }

    next();
  };
}

/**
 * Middleware exclusivo para rotas administrativas críticas (B-01/B-02).
 * Exige papel ADMIN estrito.
 */
export const enforceAdminOnly = () => enforceRole(['ADMIN']);

/**
 * Middleware para rotas executivas / liderança comercial.
 * Exige GESTOR ou ADMIN.
 */
export const enforceGestorOrAbove = () => enforceRole(['ADMIN', 'GESTOR']);

/**
 * Middleware para Revenue Intelligence / Cockpit Executivo.
 */
export const enforceCommercialIntelligence = () =>
  enforceRole(COMMERCIAL_INTELLIGENCE_ROLES as readonly Role[]);

/**
 * Middleware para recursos avançados do Copiloto IA.
 */
export const enforceCopilotoIa = () => enforceRole(COPILOTO_IA_ROLES as readonly Role[]);
