import type { NextFunction, Request, Response } from 'express';

/**
 * Rate limit das rotas públicas de booking (anti-spam de leads / abuso de
 * enumeração de slots). Janela fixa em memória por IP+slug+método.
 * Limite honesto: por instância — com múltiplas réplicas o teto efetivo
 * multiplica; o limitador distribuído (Redis) é do dono de filas/cache.
 */

export interface BookingRateLimitOptions {
  windowMs: number;
  maxRequests: number;
  now?: () => number;
  /** Força ativo mesmo em NODE_ENV=test (testes do próprio limitador). */
  force?: boolean;
}

interface WindowEntry {
  count: number;
  resetAt: number;
}

export function createBookingRateLimiter(options: BookingRateLimitOptions) {
  const windows = new Map<string, WindowEntry>();
  const now = options.now ?? Date.now;

  return function bookingRateLimiter(req: Request, res: Response, next: NextFunction): void {
    // Suítes de rota disparam muitos POSTs do mesmo IP sintético; o teto é
    // comportamento de produção e tem teste próprio com `force`.
    if (!options.force && process.env.NODE_ENV === 'test') {
      next();
      return;
    }
    const slug = typeof req.params?.slug === 'string' ? req.params.slug : '';
    const key = `${req.method}:${slug}:${req.ip ?? 'unknown'}`;
    const current = now();

    let entry = windows.get(key);
    if (!entry || entry.resetAt <= current) {
      entry = { count: 0, resetAt: current + options.windowMs };
      windows.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > options.maxRequests) {
      const retryAfterSeconds = Math.max(1, Math.ceil((entry.resetAt - current) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        success: false,
        error: 'Muitas tentativas. Aguarde um pouco e tente novamente.',
      });
      return;
    }
    next();
  };
}

/** POST público cria Lead/Activity/e-mail: teto baixo por IP+slug. */
export const publicBookingPostLimiter = createBookingRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 10,
});

/** GET público só lê disponibilidade: teto maior, ainda anti-enumeração. */
export const publicBookingGetLimiter = createBookingRateLimiter({
  windowMs: 15 * 60_000,
  maxRequests: 120,
});
