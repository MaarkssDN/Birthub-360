import { fromNodeHeaders } from 'better-auth/node';
import type { NextFunction, Request, Response } from 'express';
import { isAuthorizedLoginEmail, normalizeLoginEmail } from '../../config/access-policy.js';
import { requestContext } from '../../lib/async-context.js';
import { UNVERIFIED_ROLE } from '../../lib/auth/authorization.js';
import { isAccountLocked } from '../../lib/auth/login-lockout.js';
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
      res.status(401).json({
        success: false,
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária.',
        retryable: false,
      });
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

    // FIX-AUTH-90: lockedUntil/organizationId/role já eram normalizados
    // abaixo (FIX-AUTH-87/88/89), mas o id propagava cru para
    // req.user.id e para o contexto (userId) — '', só espaços,
    // ['user-1'], objeto com toString, número/boolean de sessão
    // malformada abriam rota autenticada sem identidade na forma
    // string, e lookup/comparação a jusante pode coagir ['user-1']
    // para 'user-1'. Identidade fora da forma é sessão inválida:
    // mesmo 401 genérico de sem sessão, sem ecoar detalhe.
    const userId: unknown = user.id;
    if (typeof userId !== 'string' || userId.trim().length === 0) {
      res.status(401).json({ success: false, error: 'Autenticação necessária.' });
      return;
    }

    // FIX-AUTH-87: a checagem duplicada com `new Date(...).getTime()` era
    // fail-open para lockedUntil fora da forma Date/string ISO — string
    // inválida, Date inválida, número/objeto/array viravam NaN e
    // NaN > Date.now() é falso: conta com bloqueio registrado malformado
    // passava em toda rota autenticada, ao contrário do isAccountLocked
    // canônico (FIX-AUTH-57/73), que trata malformado como bloqueada.
    // Reusar a fonte única: Date decide direto, string ISO serializada é
    // parseada antes (inválida cai no fail-closed do canônico) e qualquer
    // outro valor registrado é bloqueio malformado. null/ausente segue
    // livre; futuro/pastado válidos exatamente como antes.
    const lockedUntil: unknown = user.lockedUntil;
    const locked =
      lockedUntil == null
        ? false
        : lockedUntil instanceof Date
          ? isAccountLocked(lockedUntil)
          : typeof lockedUntil === 'string' && lockedUntil.trim().length > 0
            ? isAccountLocked(new Date(lockedUntil))
            : true;
    if (locked) {
      res
        .status(403)
        .json({ success: false, error: 'Conta temporariamente bloqueada por segurança.' });
      return;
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
    if (user.lockedUntil) {
      const lockedTime = new Date(user.lockedUntil).getTime();
      if (lockedTime > Date.now()) {
        // Retry-After (segundos até o desbloqueio): cliente não precisa adivinhar quando tentar.
        res.setHeader('Retry-After', Math.ceil((lockedTime - Date.now()) / 1000));
        res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Conta temporariamente bloqueada por segurança.',
          retryable: false,
        });
        res
          .status(403)
          .json({
            success: false,
            code: 'FORBIDDEN',
            error: 'Conta temporariamente bloqueada por segurança.',
            retryable: false,
          });
        return;
      }
    }

    if (!isAuthorizedLoginEmail(user.email)) {
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Acesso restrito ao e-mail autorizado.',
        retryable: false,
      });
      return;
    }
    // FIX-AUTH-91: a validação acima roda sobre a forma normalizada
    // (trim + minúsculas dentro de isAuthorizedLoginEmail), mas o e-mail
    // gravado em req.user era o cru da sessão — ' Pessoa@Example.COM '
    // passava e propagava com espaços/caixa para comparações e exibição
    // a jusante, divergindo da identidade de login normalizada. Gravar a
    // forma canônica da mesma fonte (normalizeLoginEmail); e-mail já
    // normalizado segue idêntico.
    const email = normalizeLoginEmail(user.email);

    // FIX-AUTH-88: a FIX-AUTH-70 fechou tenant só de espaços/não-string
    // no requireRole/enforceRole, mas aqui a checagem era só falsy —
    // '   ', ['org-1'], número/objeto truthy da sessão malformada
    // passavam, gravavam req.user.organizationId fora da forma e abriam
    // o contexto com tenantId em branco/malformado; rota autenticada sem
    // requireRole rodava sem vínculo real. Mesma semântica da 70: só
    // string não-vazia (após trim) é tenant, sem aparar o valor real.
    const organizationId: unknown = user.organizationId;
    if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
      res.status(403).json({ success: false, error: 'Usuário sem organização vinculada.' });
    if (!user.organizationId) {
      res.status(403).json({
        success: false,
        code: 'FORBIDDEN',
        error: 'Usuário sem organização vinculada.',
        retryable: false,
      });
      return;
    }
    // FIX-AUTH-91: a validação acima roda sobre a forma normalizada
    // (trim + minúsculas dentro de isAuthorizedLoginEmail), mas o e-mail
    // gravado em req.user era o cru da sessão — ' Pessoa@Example.COM '
    // passava e propagava com espaços/caixa para comparações e exibição
    // a jusante, divergindo da identidade de login normalizada. Gravar a
    // forma canônica da mesma fonte (normalizeLoginEmail); e-mail já
    // normalizado segue idêntico.
    const email = normalizeLoginEmail(user.email);

    // 'GUEST' era um papel do sistema de permissões divergente já removido (ver
    // src/lib/auth/authorization.ts) — nunca era um papel real de User.role. UNVERIFIED_ROLE
    // é o fallback fail-closed canônico: fica fora de ROLE_HIERARCHY, então nunca satisfaz
    // nenhuma checagem de `requireRole`. Na prática isto não deveria disparar: `src/lib/auth.ts`
    // sempre grava um `role` default válido ("VISUALIZADOR") na criação do usuário.
    // FIX-AUTH-89: o fallback só cobria role falsy — ['ADMIN'], objeto com
    // toString, número/boolean truthy da sessão malformada propagavam para
    // req.user.role e para o contexto, e lookup por chave a jusante
    // (ex.: allowedActions[user.role]) coage ['ADMIN'] para 'ADMIN'. As
    // FIX-AUTH-71/85 fecharam a coerção nos consumidores canônicos; aqui a
    // fonte normaliza: só string não-vazia (após trim) é papel, sem aparar
    // o valor real; o resto cai no UNVERIFIED nos dois lugares.
    const rawRole: unknown = user.role;
    const role =
      typeof rawRole === 'string' && rawRole.trim().length > 0 ? rawRole : UNVERIFIED_ROLE;
    // FIX-AUTH-88: a FIX-AUTH-70 fechou tenant só de espaços/não-string
    // no requireRole/enforceRole, mas aqui a checagem era só falsy —
    // '   ', ['org-1'], número/objeto truthy da sessão malformada
    // passavam, gravavam req.user.organizationId fora da forma e abriam
    // o contexto com tenantId em branco/malformado; rota autenticada sem
    // requireRole rodava sem vínculo real. Mesma semântica da 70: só
    // string não-vazia (após trim) é tenant, sem aparar o valor real.
    const organizationId: unknown = user.organizationId;
    if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
      res.status(403).json({ success: false, error: 'Usuário sem organização vinculada.' });
      return;
    }

    // 'GUEST' era um papel do sistema de permissões divergente já removido (ver
    // src/lib/auth/authorization.ts) — nunca era um papel real de User.role. UNVERIFIED_ROLE
    // é o fallback fail-closed canônico: fica fora de ROLE_HIERARCHY, então nunca satisfaz
    // nenhuma checagem de `requireRole`. Na prática isto não deveria disparar: `src/lib/auth.ts`
    // sempre grava um `role` default válido ("VISUALIZADOR") na criação do usuário.
    // FIX-AUTH-89: o fallback só cobria role falsy — ['ADMIN'], objeto com
    // toString, número/boolean truthy da sessão malformada propagavam para
    // req.user.role e para o contexto, e lookup por chave a jusante
    // (ex.: allowedActions[user.role]) coage ['ADMIN'] para 'ADMIN'. As
    // FIX-AUTH-71/85 fecharam a coerção nos consumidores canônicos; aqui a
    // fonte normaliza: só string não-vazia (após trim) é papel, sem aparar
    // o valor real; o resto cai no UNVERIFIED nos dois lugares.
    const rawRole: unknown = user.role;
    const role =
      typeof rawRole === 'string' && rawRole.trim().length > 0 ? rawRole : UNVERIFIED_ROLE;

    (req as unknown as AuthRequest).user = {
      id: userId,
      email,
      role,
      organizationId: user.organizationId,
    };

    requestContext.run({ tenantId: user.organizationId, userId, role }, () => {
      next();
    });
  } catch (err: any) {
    // FIX-AUTH-92: o registro vinha antes da resposta — se logger.error
    // lançasse (transporte/serialização quebrados), a exceção propagava
    // e o 401 genérico nunca era enviado: falha de sessão virava
    // 500/handler genérico em vez da resposta fail-closed. Logger não
    // derruba a decisão (mesma classe das FIX-AUTH-75/78/81).
    try {
      logger.error({ err }, 'Authentication middleware error');
    } catch {
      // best-effort: a resposta 401 abaixo é o contrato
    }
    res.status(401).json({ success: false, error: 'Invalid session.' });
    logger.error({ err }, 'Authentication middleware error');
    res.status(401).json({
      success: false,
      code: 'UNAUTHORIZED',
      error: 'Invalid session.',
      retryable: false,
    });
  }
};
