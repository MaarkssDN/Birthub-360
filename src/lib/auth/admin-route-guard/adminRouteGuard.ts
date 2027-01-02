import { hasRequiredRole, isKnownRole, ROLE_HIERARCHY, type Role } from '../authorization.js';
import { type AdminRouteSurface, getAdminRouteSurface } from './adminRouteSurfaces.js';

/**
 * Guard de rota administrativa por superfície registrada (B-02).
 *
 * Não é um novo sistema de permissão (B-01): a decisão usa exclusivamente
 * `hasRequiredRole`/`ROLE_HIERARCHY` de `src/lib/auth/authorization.ts` (a
 * fonte canônica), com a mesma semântica fail-closed do middleware canônico
 * `requireRole` (`src/shared/middlewares/requireRole.ts`):
 *   - sem usuário autenticado → 401;
 *   - usuário sem tenant válido → 403 (defesa em profundidade);
 *   - papel abaixo do piso da superfície, desconhecido ou malformado → 403;
 *   - contexto malformado nunca lança (500) — nega.
 * O envelope de erro é o mesmo do `requireRole` para o cliente não ver dois
 * formatos. Onde o `requireRole` já está aplicado (mount/router), ele
 * continua sendo a guarda; este guard existe para (a) fechar os `gap` do
 * registro sem cada dono reinventar a checagem e (b) dar ao teste de
 * contrato uma decisão pura, testável sem subir o app.
 *
 * Uso (depois de `authenticateToken` + `requireTenant`):
 *   router.post('/tools/custom', adminRouteGuard('intelligence-custom-tools'), handler)
 * Id não registrado lança no boot — superfície admin sem registro é erro de
 * programação, não decisão de runtime (mesmo espírito da lista ambígua que o
 * `requireRole` recusa ao montar a rota).
 */

export interface AdminAccessContext {
  /** Usuário da sessão autenticada; ausente/`null` = anônimo. */
  user?: { role?: unknown; organizationId?: unknown } | null;
}

export type AdminAccessDecision =
  | { allowed: true; surface: AdminRouteSurface }
  | {
      allowed: false;
      surface: AdminRouteSurface;
      status: 401 | 403;
      code: 'UNAUTHORIZED' | 'FORBIDDEN';
      error: string;
      requiredRoles: readonly Role[];
      userRole?: string;
    };

/** Papéis do piso para cima, na ordem da hierarquia (ex.: GESTOR → [ADMIN, GESTOR]). */
export function requiredRolesForFloor(minimumRole: Role): readonly Role[] {
  const floor = ROLE_HIERARCHY[minimumRole];
  return Object.freeze(
    (Object.entries(ROLE_HIERARCHY) as [Role, number][])
      .filter(([, level]) => level >= floor)
      .sort((a, b) => b[1] - a[1])
      .map(([role]) => role),
  );
}

function resolveSurface(surfaceOrId: AdminRouteSurface | string): AdminRouteSurface {
  if (typeof surfaceOrId !== 'string') return surfaceOrId;
  const found = getAdminRouteSurface(surfaceOrId);
  if (!found) {
    throw new Error(
      `adminRouteGuard: superfície administrativa não registrada: "${surfaceOrId}". ` +
        'Registre em adminRouteSurfaces.ts antes de proteger a rota (B-02).',
    );
  }
  return found;
}

/**
 * Decisão pura de acesso a uma superfície administrativa. Nunca lança por
 * contexto malformado; lança apenas por superfície não registrada (boot).
 */
export function evaluateAdminAccess(
  surfaceOrId: AdminRouteSurface | string,
  context: AdminAccessContext,
): AdminAccessDecision {
  const surface = resolveSurface(surfaceOrId);
  const requiredRoles = requiredRolesForFloor(surface.minimumRole);
  const user = context?.user;

  if (!user || typeof user !== 'object') {
    return {
      allowed: false,
      surface,
      status: 401,
      code: 'UNAUTHORIZED',
      error: 'Authentication required.',
      requiredRoles,
    };
  }

  const safeUserRole =
    typeof user.role === 'string' && user.role.length > 0 ? user.role : undefined;
  const forbidden = (): AdminAccessDecision => ({
    allowed: false,
    surface,
    status: 403,
    code: 'FORBIDDEN',
    error:
      `Insufficient permissions. Required: ${requiredRoles.join(' or ')}. ` +
      `Your role: ${safeUserRole ?? 'UNKNOWN'}.`,
    requiredRoles,
    userRole: safeUserRole,
  });

  // Defesa em profundidade idêntica à do requireRole: sem tenant válido
  // (ausente, não-string ou só espaços) nunca passa, nem ADMIN.
  const organizationId: unknown = user.organizationId;
  if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
    return forbidden();
  }

  if (!isKnownRole(user.role as string) || !hasRequiredRole(user.role as string, requiredRoles)) {
    return forbidden();
  }

  return { allowed: true, surface };
}

interface GuardRequest {
  user?: { role?: unknown; organizationId?: unknown } | null;
}

interface GuardResponse {
  status(code: number): { json(payload: unknown): unknown };
}

/**
 * Middleware Express-compatível (tipos estruturais, sem importar Express na
 * camada lib). Deve rodar depois de `authenticateToken` e `requireTenant`.
 */
export function adminRouteGuard(surfaceOrId: AdminRouteSurface | string) {
  const surface = resolveSurface(surfaceOrId);
  return (req: GuardRequest, res: GuardResponse, next: () => void): void => {
    const decision = evaluateAdminAccess(surface, { user: req?.user });
    if (decision.allowed) {
      next();
      return;
    }
    res.status(decision.status).json({
      success: false,
      code: decision.code,
      error: decision.error,
      ...(decision.status === 403
        ? { requiredRoles: decision.requiredRoles, userRole: decision.userRole }
        : {}),
    });
  };
}
