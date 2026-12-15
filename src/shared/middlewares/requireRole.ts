import type { NextFunction, Request, Response } from 'express';
import { hasRequiredRole, isKnownRole, ROLE_HIERARCHY } from '../../lib/auth/authorization.js';
import type { AuthRequest } from './authenticateToken.js';

/**
 * RBAC middleware — ÚNICO middleware de autorização por papel das rotas HTTP (DEM-20261211-009 b).
 * Deve ser usado APÓS `authenticateToken` (e, nas rotas de tenant, `requireTenant`).
 *
 * Fonte canônica da hierarquia de papéis (ADMIN > GESTOR > CLOSER > SDR > VISUALIZADOR):
 * `src/lib/auth/authorization.ts`. Não duplicar a hierarquia aqui.
 *
 * Unificação com `enforceRole` (`src/lib/auth/rbac/enforcer.ts`): o comportamento dos dois foi
 * reunido aqui — mesma regra hierárquica (`hasRequiredRole`), a defesa em profundidade de tenant
 * que só o `enforceRole` tinha (usuário sem `organizationId` nunca passa) e um único envelope de
 * erro (`RoleAuthorizationErrorResponse`). As mensagens em `error` continuam as que o
 * `requireRole` sempre devolveu, porque testes de contrato e integração as verificam literalmente.
 *
 * SEMÂNTICA DA LISTA — "papel mínimo", não "conjunto exato": o acesso é liberado para quem tem
 * nível >= ao MENOR papel da lista. Por isso `requireRole(['SDR', 'ADMIN'])` aceitaria também
 * CLOSER e GESTOR. Para essa armadilha nunca entrar sem ninguém perceber, `requireRole` recusa NO
 * BOOT (lança ao montar a rota) qualquer lista ambígua:
 *   - um único papel → piso explícito (ex.: `['GESTOR']` = GESTOR e ADMIN; `['VISUALIZADOR']` =
 *     qualquer papel real);
 *   - mais de um papel → precisa ser exatamente o conjunto "do piso para cima"
 *     (ex.: `['ADMIN', 'GESTOR']`, `['ADMIN', 'GESTOR', 'CLOSER', 'SDR']`);
 *   - papel fora da hierarquia canônica (ex.: `'admin'`, `'SUPER_ADMIN'`) → erro.
 *
 * Exemplo de uso:
 *   router.delete('/:id', authenticateToken, requireRole(['ADMIN', 'GESTOR']), handler)
 */

export interface RoleAuthorizationErrorResponse {
  success: false;
  code: 'UNAUTHORIZED' | 'FORBIDDEN';
  error: string;
  requiredRoles?: readonly string[];
  userRole?: string;
}

/**
 * Valida a lista de papéis de uma checagem (ver "SEMÂNTICA DA LISTA" acima). Exportada para os
 * testes e para quem montar a lista dinamicamente; devolve a lista normalizada (sem duplicatas).
 */
export function assertUnambiguousRoleList(allowedRoles: readonly string[]): readonly string[] {
  const unique = [...new Set(allowedRoles)];
  if (unique.length === 0) {
    throw new Error('requireRole: lista de papéis vazia.');
  }
  const unknown = unique.filter((role) => !isKnownRole(role));
  if (unknown.length > 0) {
    throw new Error(
      `requireRole: papel desconhecido [${unknown.join(', ')}]. Use papéis de ROLE_HIERARCHY: ${Object.keys(ROLE_HIERARCHY).join(', ')}.`,
    );
  }
  if (unique.length === 1) return unique;

  const levels = unique.map((role) => ROLE_HIERARCHY[role as keyof typeof ROLE_HIERARCHY]);
  const floor = Math.min(...levels);
  const upwardClosed = Object.entries(ROLE_HIERARCHY)
    .filter(([, level]) => level >= floor)
    .map(([role]) => role);
  const missing = upwardClosed.filter((role) => !unique.includes(role));
  if (missing.length > 0) {
    throw new Error(
      `requireRole: lista ambígua [${unique.join(', ')}]. A checagem é por papel mínimo, então ela também liberaria [${missing.join(', ')}]. Liste o conjunto completo do piso para cima ou passe só o papel mínimo.`,
    );
  }
  return unique;
}

/** Envelope 401 único das checagens de papel. */
export function sendUnauthorized(res: Response): void {
  const payload: RoleAuthorizationErrorResponse = {
    success: false,
    code: 'UNAUTHORIZED',
    error: 'Authentication required.',
  };
  res.status(401).json(payload);
}

/** Envelope 403 único das checagens de papel. */
export function sendForbidden(
  res: Response,
  requiredRoles: readonly string[],
  userRole: string | undefined,
): void {
  const payload: RoleAuthorizationErrorResponse = {
    success: false,
    code: 'FORBIDDEN',
    error: `Insufficient permissions. Required: ${requiredRoles.join(' or ')}. Your role: ${userRole ?? 'UNKNOWN'}.`,
    requiredRoles,
    userRole,
  };
  res.status(403).json(payload);
}

export function requireRole(allowedRoles: readonly string[]) {
  const requiredRoles = assertUnambiguousRoleList(allowedRoles);

  return (req: Request, res: Response, next: NextFunction): void => {
    const authReq = req as unknown as AuthRequest;

    // authenticateToken deve ter sido chamado antes deste middleware
    if (!authReq.user) {
      sendUnauthorized(res);
      return;
    }

    // Defesa em profundidade herdada do `enforceRole` (B-01/B-02): um `req.user` sem tenant
    // (mount sem o middleware canônico, contexto de autenticação parcial) nunca passa.
    if (!authReq.user.organizationId) {
      sendForbidden(res, requiredRoles, authReq.user.role);
      return;
    }

    if (!hasRequiredRole(authReq.user.role, requiredRoles)) {
      sendForbidden(res, requiredRoles, authReq.user.role);
      return;
    }

    next();
  };
}
