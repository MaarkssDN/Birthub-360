import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

/**
 * Idempotência do POST público de booking (R7): retry com o mesmo
 * `Idempotency-Key` devolve a resposta 201 original em vez de criar outro
 * Lead/Activity ou bater no conflito de horário. Chave guardada só como hash.
 * Limite honesto: memória por instância com TTL — persistência compartilhada
 * (Redis/banco) é do dono de filas/cache/schema.
 */

interface StoredResponse {
  status: number;
  body: unknown;
  expiresAt: number;
}

export function createBookingIdempotency(options?: { ttlMs?: number; now?: () => number }) {
  const ttlMs = options?.ttlMs ?? 24 * 60 * 60_000;
  const now = options?.now ?? Date.now;
  const store = new Map<string, StoredResponse>();

  return function bookingIdempotency(req: Request, res: Response, next: NextFunction): void {
    const rawKey = req.header('Idempotency-Key')?.trim();
    if (!rawKey) {
      next();
      return;
    }
    const slug = typeof req.params?.slug === 'string' ? req.params.slug : '';
    const key = createHash('sha256').update(`${slug}:${rawKey}`).digest('hex');
    const current = now();

    const stored = store.get(key);
    if (stored && stored.expiresAt > current) {
      res.setHeader('Idempotent-Replay', 'true');
      res.status(stored.status).json(stored.body);
      return;
    }
    if (stored) store.delete(key);

    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      if (res.statusCode === 201) {
        store.set(key, { status: res.statusCode, body, expiresAt: now() + ttlMs });
      }
      return originalJson(body as never);
    };
    next();
  };
}

export const publicBookingIdempotency = createBookingIdempotency();
