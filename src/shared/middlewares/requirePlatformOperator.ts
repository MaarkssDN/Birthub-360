import { timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env.js';

const HEADER_NAME = 'x-platform-operator-token';
const COOKIE_NAME = 'platform_operator_token';
// Só o suficiente para não obrigar o operador a repassar o token em toda navegação dentro do
// BullBoard (que faz várias sub-requisições de AJAX sob /admin/queues/**) — curto o bastante para
// não virar uma sessão de longa duração paralela à do Better Auth.
const COOKIE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Núcleo de validação reutilizado por consumidores que não são Express (ex.: o `http.createServer`
 * cru de `worker.ts`, que expõe seu próprio `/metrics` fora do app Express e por isso não pode
 * montar este middleware diretamente).
 */
export function isPlatformOperatorTokenConfigured(): boolean {
  // FIX-AUTH-99 — token só de espaços é "não configurado" (mesma semântica
  // do preprocess de env.ts e do operator-token-rotation): Boolean('   ')
  // tratava branco como segredo válido e quem apresentasse branco passava.
  const token: unknown = env.PLATFORM_OPERATOR_TOKEN;
  return typeof token === 'string' && token.trim().length > 0;
}

export function isValidPlatformOperatorToken(candidate: string | null | undefined): boolean {
  if (!isPlatformOperatorTokenConfigured()) return false;
  // FIX-AUTH-99 — candidato fora da forma string (array de header repetido
  // do http cru, número/objeto de contexto parcial) lançava TypeError em
  // Buffer.from em vez de negar fail-closed.
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  return timingSafeStringEqual(candidate, env.PLATFORM_OPERATOR_TOKEN as string);
}

// Este app não monta `cookie-parser` globalmente (`req.cookies` não existe) — em vez de adicionar
// uma dependência nova só para um único cookie de uso estreito, parseia o header `Cookie` cru.
function readRawCookie(headers: Record<string, unknown>, name: string): string | null {
  const header = headers.cookie;
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const separatorIndex = part.indexOf('=');
    if (separatorIndex === -1) continue;
    const key = part.slice(0, separatorIndex).trim();
    if (key !== name) continue;
    try {
      return decodeURIComponent(part.slice(separatorIndex + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * SEC-001/SEC-002 (Sprint 01/Onda 13) — segunda trava de acesso para superfícies de
 * infraestrutura compartilhada entre TODAS as organizações (BullBoard, `/metrics`), separada do
 * RBAC de negócio (papel ADMIN de uma organização). Um ADMIN de tenant não é automaticamente um
 * operador de infraestrutura — ver `docs/security/SECURITY_GUIDE.md`.
 *
 * Uso:
 *   - `/admin/queues`: compõe com `authenticateToken, requireTenant, requireRole(['ADMIN'])` —
 *     precisa das DUAS coisas (sessão ADMIN de tenant + token de operador).
 *   - `/metrics`: usa sozinho — não há conceito de sessão de usuário para um scraper Prometheus.
 *
 * Sem `PLATFORM_OPERATOR_TOKEN` configurado, nega por padrão (fail-closed) — não existe um "modo
 * aberto" quando o operador esquece de configurar o segredo.
 */
export function requirePlatformOperator(req: Request, res: Response, next: NextFunction): void {
  if (!isPlatformOperatorTokenConfigured()) {
    res.status(503).json({
      success: false,
      code: 'SERVICE_UNAVAILABLE',
      error:
        'Recurso de operador de plataforma não habilitado — configure PLATFORM_OPERATOR_TOKEN.',
      retryable: false,
    });
    return;
  }

  // FIX-AUTH-99 — headers ausentes/não-objeto (mount sem o Express
  // canônico) lançavam TypeError em vez do 403 fail-closed.
  const headers: Record<string, unknown> =
    req.headers != null && typeof req.headers === 'object' && !Array.isArray(req.headers)
      ? (req.headers as Record<string, unknown>)
      : {};
  const headerToken = headers[HEADER_NAME];
  const cookieToken = readRawCookie(headers, COOKIE_NAME);

  const candidate =
    (typeof headerToken === 'string' && headerToken) ||
    (typeof cookieToken === 'string' && cookieToken) ||
    null;

  if (!isValidPlatformOperatorToken(candidate)) {
    res.status(403).json({
      success: false,
      code: 'FORBIDDEN',
      error: 'Acesso negado.',
      retryable: false,
    });
    return;
  }

  // Renova/seta o cookie só quando o token chegou por header — evita reescrever o
  // cookie a cada requisição quando ele já é a própria fonte da validação.
  // Query parameter ?operator_token= foi proibido para evitar vazamento em logs/Referer/histórico.
  if (candidate !== cookieToken) {
    // FIX-AUTH-99 — cookie é só conveniência: se setar lançar (headers já
    // enviados), o operador já validado não vira 500; next segue.
    try {
      res.cookie(COOKIE_NAME, candidate, {
        httpOnly: true,
        secure: env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: COOKIE_MAX_AGE_MS,
      });
    } catch {
      // best-effort, mesma classe do logger das FIX-AUTH-75/78/81/92/94
    }
  }

  next();
}
