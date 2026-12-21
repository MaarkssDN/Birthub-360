import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { withTenantContext } from '../../../../src/lib/async-context.js';
import { liveKitTokenLimiter } from '../../../../src/features/voice/livekit.routes.js';

function mockExchange() {
  const headers: Record<string, unknown> = {};
  const res = {
    setHeader: vi.fn((name: string, value: unknown) => {
      headers[name] = value;
    }),
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  } as unknown as Response;
  const req = { ip: '127.0.0.1', baseUrl: '/api/voice/livekit', path: '/token' } as Request;
  const next = vi.fn() as NextFunction;
  return { req, res, next, headers };
}

describe('limite de emissão de token LiveKit por tenant', () => {
  beforeEach(() => {
    liveKitTokenLimiter.reset();
  });

  it('permite até 30 emissões/min por tenant e responde 429 na 31ª', () => {
    const limiter = liveKitTokenLimiter.getRateLimiter();
    withTenantContext('org-sintetica-a', () => {
      for (let i = 0; i < 30; i++) {
        const { req, res, next } = mockExchange();
        limiter(req, res, next);
        expect(next).toHaveBeenCalledTimes(1);
      }
      const blocked = mockExchange();
      limiter(blocked.req, blocked.res, blocked.next);
      expect(blocked.next).not.toHaveBeenCalled();
      expect(blocked.res.status).toHaveBeenCalledWith(429);
      expect(blocked.headers['Retry-After']).toBeDefined();
    });
  });

  it('tenant B não é bloqueado pelo consumo do tenant A', () => {
    const limiter = liveKitTokenLimiter.getRateLimiter();
    withTenantContext('org-sintetica-a', () => {
      for (let i = 0; i < 31; i++) {
        const { req, res, next } = mockExchange();
        limiter(req, res, next);
      }
    });
    withTenantContext('org-sintetica-b', () => {
      const { req, res, next } = mockExchange();
      limiter(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    });
  });
});
