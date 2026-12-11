import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';
import { isAuthorizedLoginEmail } from '../../config/access-policy.js';
import { requestContext } from '../../lib/async-context.js';
import { UNVERIFIED_ROLE } from '../../lib/auth/authorization.js';
import {
  isAllowedWhilePasswordChangeRequired,
  isPasswordChangeRequired,
  PASSWORD_CHANGE_REQUIRED_CODE,
  PASSWORD_CHANGE_REQUIRED_MESSAGE,
} from '../../lib/auth/must-change-password.js';
import { auth } from '../../lib/auth.js';
import { logger } from '../../lib/logger.js';
import type { getTenantPrisma } from '../../lib/tenant-prisma.js';

export interface AuthUser {
  id: string;
  email: string;
  role: string;
  organizationId: string;
}

export type AuthRequest = Omit<Request, 'user'> & {
  user: AuthUser;
  db?: ReturnType<typeof getTenantPrisma>;
};

export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    // Assim como as rotas /api/auth/* (server.ts), esta busca de sessão roda antes de
    // sabermos o tenant do usuário — getSession() precisa localizar Session/User por conta
    // própria, e essas tabelas têm FORCE ROW LEVEL SECURITY. Sem o bypass aqui, toda requisição
    // com sessão seria rejeitada como sessão inválida sob RLS.
    const session = await requestContext.run({ bypassRls: true }, () =>
      auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
      }),
    );

    if (!session?.user) {
      res.status(401).json({ success: false, error: 'Autenticação necessária.' });
      return;
    }

    const user = session.user as unknown as {
      id: string;
      email: string;
      role: string;
      organizationId: string;
      lockedUntil?: string | Date | null;
      mustChangePassword?: unknown;
    };

    if (user.lockedUntil) {
      const lockedTime = new Date(user.lockedUntil).getTime();
      if (lockedTime > Date.now()) {
        res
          .status(403)
          .json({ success: false, error: 'Conta temporariamente bloqueada por segurança.' });
        return;
      }
    }

    // DEM-20261211-005: senha temporária/padrão não opera a API — só troca de senha, sign-out e
    // get-session ficam liberados (ver must-change-password.ts).
    if (
      isPasswordChangeRequired(user.mustChangePassword) &&
      !isAllowedWhilePasswordChangeRequired(req.originalUrl)
    ) {
      res.status(403).json({
        success: false,
        code: PASSWORD_CHANGE_REQUIRED_CODE,
        error: PASSWORD_CHANGE_REQUIRED_MESSAGE,
      });
      return;
    }

    if (!isAuthorizedLoginEmail(user.email)) {
      res.status(403).json({ success: false, error: 'Acesso restrito ao e-mail autorizado.' });
      return;
    }

    if (!user.organizationId) {
      res.status(403).json({ success: false, error: 'Usuário sem organização vinculada.' });
      return;
    }

    (req as unknown as AuthRequest).user = {
      id: user.id,
      email: user.email,
      // 'GUEST' era um papel do sistema de permissões divergente já removido (ver
      // src/lib/auth/authorization.ts) — nunca era um papel real de User.role. UNVERIFIED_ROLE
      // é o fallback fail-closed canônico: fica fora de ROLE_HIERARCHY, então nunca satisfaz
      // nenhuma checagem de `requireRole`. Na prática isto não deveria disparar: `src/lib/auth.ts`
      // sempre grava um `role` default válido ("VISUALIZADOR") na criação do usuário.
      role: user.role || UNVERIFIED_ROLE,
      organizationId: user.organizationId,
    };

    requestContext.run({ tenantId: user.organizationId, userId: user.id, role: user.role }, () => {
      next();
    });
  } catch (err: any) {
    logger.error({ err }, 'Authentication middleware error');
    res.status(401).json({ success: false, error: 'Invalid session.' });
  }
};
