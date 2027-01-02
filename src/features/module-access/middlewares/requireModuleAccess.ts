import type { NextFunction, Request, Response } from 'express';
import { isModuleKey, type ModuleKey } from '../../../config/module-catalog.js';
import { logger } from '../../../lib/logger.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { listGrantedModulesForUser } from '../services/moduleAccess.service.js';

/**
 * Enforcement de BACKEND do controle de acesso por módulo (`ModuleAccessGrant`) — DEM-20261211-009 (a).
 *
 * Até aqui a concessão por usuário só era aplicada no frontend (`RequireModuleAccess` em
 * `App.tsx` + `useModuleAccess`): as rotas HTTP dos módulos controlados (ex.:
 * `/api/social-selling`) exigiam apenas `authenticateToken` + `requireTenant`, então qualquer
 * usuário autenticado do tenant chamava a API direto, sem a concessão. Este middleware fecha esse
 * buraco no servidor usando a MESMA regra que alimenta o frontend
 * (`listGrantedModulesForUser`): ADMIN acessa todos os módulos do catálogo; os demais papéis só
 * com `ModuleAccessGrant` explícito na própria organização.
 *
 * Fail-closed: sem `req.user`/`organizationId` → 401/403; erro ao consultar as concessões → segue
 * para o `errorHandler` (500), nunca libera. Deve ser montado DEPOIS de `authenticateToken` e
 * `requireTenant`.
 */
export interface ModuleAccessLookup {
  listGrantedModulesForUser(
    organizationId: string,
    userId: string,
    role: string,
  ): Promise<readonly string[]>;
}

const defaultLookup: ModuleAccessLookup = { listGrantedModulesForUser };

export interface ModuleAccessDeniedResponse {
  success: false;
  code: 'FORBIDDEN';
  error: string;
  moduleKey: ModuleKey;
}

export function requireModuleAccess(
  moduleKey: ModuleKey,
  lookup: ModuleAccessLookup = defaultLookup,
) {
  // Chave inválida é erro de programação no mount, não de runtime: falha no boot, não por request.
  if (!isModuleKey(moduleKey)) {
    throw new Error(`requireModuleAccess: moduleKey desconhecida "${String(moduleKey)}".`);
  }

  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as unknown as AuthRequest;
    const user = authReq.user;

    if (!user?.id || !user.role) {
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária para acessar este recurso.',
      });
      return;
    }

    const deny = (): void => {
      const payload: ModuleAccessDeniedResponse = {
        success: false,
        code: 'FORBIDDEN',
        error: `Acesso negado ao módulo "${moduleKey}". Peça a um administrador para conceder o acesso.`,
        moduleKey,
      };
      res.status(403).json(payload);
    };

    if (!user.organizationId) {
      deny();
      return;
    }

    try {
      const granted = await lookup.listGrantedModulesForUser(
        user.organizationId,
        user.id,
        user.role,
      );
      if (!granted.includes(moduleKey)) {
        logger.warn(
          { userId: user.id, organizationId: user.organizationId, moduleKey },
          'Module access denied: no ModuleAccessGrant',
        );
        deny();
        return;
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
