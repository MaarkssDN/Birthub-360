import { toNodeHandler } from 'better-auth/node';
import type { Express } from 'express';
import { requestContext } from '../lib/async-context.js';
import { auth } from '../lib/auth.js';
import { checkAuthMailerAtBoot } from '../lib/auth/mailer-alert.js';
import { logger } from '../lib/logger.js';
import {
  STANDARD_METHODS,
  expressAllowedMethods,
  fullPath,
  respondIfMethodNotAllowed,
  toAllowHeader,
} from '../shared/http/methodNotAllowed.js';

/**
 * Monta o handler do Better Auth em /api/auth. As tabelas Organization/user/session/account/
 * verification têm tenant_isolation_policy via RLS (app.current_tenant_id = organizationId).
 * Login e validação de sessão acontecem ANTES de descobrir o tenant do usuário — sem bypass
 * explícito, a própria consulta que descobriria o tenant é bloqueada pelo RLS, e login por
 * e-mail/senha nunca consegue ler o usuário (ver bypassRls em src/lib/async-context.ts e o
 * allowlist de models em src/lib/prisma.ts, que restringe esse bypass só às tabelas de
 * identidade do Better Auth). O isolamento de dados de negócio (companies, leads, etc.) continua
 * real: essas rotas passam por authenticateToken, que só concede tenantId real da sessão.
 */
/** Hostname DNS com ao menos um ponto e TLD alfabético — mesma regra de docs/openapi.yaml. */
const HOSTNAME_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Domínios cujo login corporativo é Microsoft Entra ID (host exato ou subdomínio). */
const MICROSOFT_SSO_DOMAINS = [
  'microsoft.com',
  'onmicrosoft.com',
  'outlook.com',
  'live.com',
  'hotmail.com',
] as const;

/**
 * Extrai um hostname puro de "empresa.com.br" ou "user@empresa.com.br". Faz parse com `new URL`
 * e exige que o host parseado seja idêntico à entrada: qualquer path, query, porta, userinfo ou
 * barra (ex.: `evil.com/?x=outlook.com`) faz a entrada ser rejeitada (null).
 */
function parseCorporateDomain(input: string): string | null {
  const candidate = input.includes('@') ? input.slice(input.lastIndexOf('@') + 1) : input;
  if (!HOSTNAME_RE.test(candidate)) return null;
  try {
    const { hostname } = new URL(`https://${candidate}`);
    return hostname === candidate ? hostname : null;
  } catch {
    return null;
  }
}

function isMicrosoftDomain(host: string): boolean {
  return MICROSOFT_SSO_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

interface AuthEndpointLike {
  path?: unknown;
  options?: { method?: unknown };
}

/** Converte `/callback/:id` do Better Auth em regex (segmentos `:param` casam qualquer valor). */
function endpointPathMatcher(pattern: string): RegExp {
  const escaped = pattern
    .split('/')
    .map((seg) => (seg.startsWith(':') ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  return new RegExp(`^${escaped}/?$`);
}

/** Métodos declarados pelo Better Auth (`auth.api.*`) para `subPath` (relativo a /api/auth). */
export function betterAuthAllowedMethods(subPath: string): Set<string> {
  const out = new Set<string>();
  try {
    for (const endpoint of Object.values((auth.api ?? {}) as Record<string, unknown>)) {
      const { path, options } = endpoint as AuthEndpointLike;
      if (typeof path !== 'string' || !endpointPathMatcher(path).test(subPath)) continue;
      const method = options?.method;
      const declared = Array.isArray(method) ? method : [method];
      for (const m of declared) {
        if (m === '*') for (const std of STANDARD_METHODS) out.add(std);
        else if (typeof m === 'string') out.add(m.toUpperCase());
      }
    }
  } catch (err: unknown) {
    // Falha aberta (ver methodNotAllowed.ts): introspecção nunca vira 500.
    logger.warn(
      { err: err instanceof Error ? { name: err.name, message: err.message } : 'unknown' },
      'AUTH_METHOD_INTROSPECTION_FAILED',
    );
    return new Set<string>();
  }
  return out;
}

interface SignInGuardResponse {
  statusCode: number;
  headersSent: boolean;
  writeHead: (...args: never[]) => unknown;
  end: (...args: never[]) => unknown;
  removeHeader: (name: string) => void;
  setHeader: (name: string, value: string) => void;
}

/** ST101: 500 interno do sign-in vira 401 genérico. Exportado para teste unitário. */
export function guardSignIn500(path: string, res: SignInGuardResponse): boolean {
  // ST101: erro interno do Better Auth no sign-in (ex.: lookup de credencial
  // pré-tenant) não pode sair como 500 vazio — vira 401 genérico documentado,
  // anti-enumeração, sem ecoar detalhe interno. Só nesta rota.
  if (path.endsWith('/sign-in/email')) {
    const originalWriteHead = res.writeHead.bind(res) as (...args: unknown[]) => typeof res;
    const originalEnd = res.end.bind(res) as (...args: unknown[]) => typeof res;
    let rewritten = false;
    res.writeHead = ((statusCode: number, ...rest: unknown[]) => {
      if (statusCode >= 500) {
        rewritten = true;
        res.removeHeader('Content-Length');
        return originalWriteHead(401, { 'Content-Type': 'application/json' });
      }
      return originalWriteHead(statusCode, ...rest);
    }) as typeof res.writeHead;
    res.end = ((...args: unknown[]) => {
      if (rewritten || res.statusCode >= 500) {
        if (!res.headersSent) {
          res.statusCode = 401;
          res.setHeader('Content-Type', 'application/json');
        }
        logger.warn('sign-in: erro interno convertido em 401 genérico (ST101)');
        return originalEnd(
          JSON.stringify({ success: false, error: 'Invalid email or password' }),
        );
      }
      return originalEnd(...args);
    }) as typeof res.end;
  }
  return path.endsWith('/sign-in/email');
}

export function mountAuthHandler(app: Express): void {
  // DEM-20261211-012 (c): produção sem SMTP_HOST sai como `error` no boot (alerta), porque reset
  // de senha e verificação de e-mail falham em silêncio para o usuário (resposta neutra).
  checkAuthMailerAtBoot({ smtpHost: process.env.SMTP_HOST, nodeEnv: process.env.NODE_ENV }, logger);

  // Endpoints declarados de SSO Corporativo — audita provedores reais e evita simulação fictícia
  app.get('/api/auth/sso-providers', (_req, res) => {
    const google = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
    const microsoft = Boolean(
      process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
    );
    res.json({
      success: true,
      providers: {
        google: { id: 'google', name: 'Google Workspace', configured: google },
        microsoft: { id: 'microsoft', name: 'Microsoft Entra ID', configured: microsoft },
      },
    });
  });

  app.post('/api/auth/sso-discover', (req, res) => {
    const rawInput =
      typeof req.body?.domain === 'string'
        ? req.body.domain
        : typeof req.body?.email === 'string'
          ? req.body.email
          : '';
    const trimmed = rawInput.trim().toLowerCase();

    if (!trimmed) {
      res.status(400).json({
        success: false,
        error: 'Informe um domínio corporativo válido (ex: empresa.com.br).',
      });
      return;
    }

    const domain = parseCorporateDomain(trimmed);
    if (!domain) {
      res.status(400).json({
        success: false,
        error: 'Domínio corporativo inválido. Formato esperado: suaempresa.com.br.',
      });
      return;
    }

    const googleConfigured = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
    );
    const microsoftConfigured = Boolean(
      process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET,
    );

    const provider = isMicrosoftDomain(domain) ? 'microsoft' : 'google';
    const isConfigured = provider === 'microsoft' ? microsoftConfigured : googleConfigured;
    const providerName = provider === 'microsoft' ? 'Microsoft Entra ID' : 'Google Workspace';

    if (!isConfigured) {
      res.status(409).json({
        success: false,
        code: 'SSO_NOT_CONFIGURED',
        provider,
        providerName,
        domain,
        error: `O provedor SSO corporativo (${providerName}) ainda não foi ativado com credenciais empresariais (CLIENT_ID / CLIENT_SECRET) neste ambiente. Utilize autenticação por E-mail Corporativo ou contate o administrador do tenant.`,
      });
      return;
    }

    res.json({
      success: true,
      domain,
      provider,
      providerName,
      configured: true,
    });
  });

  const authHandler = toNodeHandler(auth);
  // CORREÇÃO: app.all captura todos os métodos HTTP, incluindo CONNECT e TRACE.
  // app.use é mais correto aqui: deixa o Better Auth decidir quais métodos aceita.
  app.use('/api/auth', (req, res) => {
    // TRACE/CONNECT nunca são suportados pelo Better Auth e derrubavam o handler em 500 (fuzz
    // Schemathesis, PR #567): devolvem 405 explícito, com `Allow`, sem tocar no handler de auth.
    if (req.method === 'TRACE' || req.method === 'CONNECT') {
      res.setHeader('Allow', 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS');
      res.status(405).json({ success: false, error: 'Método não permitido.' });
      return;
    }
    // Método não declarado numa rota existente (QUERY /auth/sign-out, DELETE /auth/sso-providers...):
    // 405 + Allow em vez do 404 do Better Auth (ST204). Rota inexistente segue para o handler (404).
    const allowed = new Set([
      ...betterAuthAllowedMethods(req.path),
      ...expressAllowedMethods(app, fullPath(req)),
    ]);
    if (respondIfMethodNotAllowed(req, res, allowed)) return;
    // O próprio Better Auth pode recusar com 405 um método que declara (ex.: POST /get-session) e
    // sem `Allow` (RFC 9110 §15.5.6 exige). Completa o cabeçalho na resposta, sem alterar o corpo.
    if (allowed.size > 0) {
      const refused = req.method;
      const originalWriteHead = res.writeHead.bind(res) as (...args: unknown[]) => typeof res;
      res.writeHead = ((...args: unknown[]) => {
        if (res.statusCode === 405 && !res.getHeader('Allow')) {
          const others = [...allowed].filter((m) => m !== refused);
          if (others.length > 0) res.setHeader('Allow', toAllowHeader(others));
        }
        return originalWriteHead(...args);
      }) as typeof res.writeHead;
    }
    guardSignIn500(req.path, res as never);
    requestContext.run({ bypassRls: true }, async () => {
      try {
        await authHandler(req, res);
      } catch (err: unknown) {
        // Handoff 15→01 (BT360-DT-0072 residual): nunca logar o objeto de erro cru —
        // ele pode carregar contexto da request (headers/query com token de
        // verify-email/reset). O pino aplica LOGGER_REDACT_PATHS, mas payload
        // mínimo é defesa em profundidade. A resposta 500 também não ecoa
        // err.message (pode conter detalhe interno).
        logger.error(
          {
            err: err instanceof Error ? { message: err.message, name: err.name } : 'Unknown error',
          },
          'MOUNT_AUTH_HANDLER_CAUGHT_ERROR',
        );
        if (!res.headersSent) {
          const status =
            (err as { statusCode?: number; status?: number })?.statusCode ??
            (err as { status?: number })?.status;
          if (status && status >= 400 && status < 500) {
            res.status(status).json({
              success: false,
              error: err instanceof Error ? err.message : 'Requisição inválida',
            });
          } else {
            res.status(500).json({ success: false, error: 'Erro interno no servidor' });
          }
        }
      }
    });
  });
}
