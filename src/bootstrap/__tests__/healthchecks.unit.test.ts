import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryRawMock = vi.fn();
const pingMock = vi.fn();

vi.mock('../../lib/prisma.js', () => ({
  prisma: {
    $queryRaw: (...args: unknown[]) => queryRawMock(...args),
  },
}));

vi.mock('../../lib/queue/redis.js', () => ({
  connection: {
    ping: (...args: unknown[]) => pingMock(...args),
  },
  queuesEnabled: true,
}));

vi.mock('../../lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
  },
}));

import { handleLiveness, handleReadiness, handleVersion } from '../healthchecks.js';

function createMockResponse() {
  const res: Partial<Response> = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res as Response & { status: ReturnType<typeof vi.fn>; json: ReturnType<typeof vi.fn> };
}

describe('Health Checks (src/bootstrap/healthchecks.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('handleLiveness', () => {
    it('retorna 200 OK com status ok, versao e timestamp', () => {
      const req = {} as Request;
      const res = createMockResponse();

      handleLiveness(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'ok',
          version: expect.any(String),
          commit: expect.any(String),
          timestamp: expect.any(String),
        }),
      );
    });
  });

  describe('handleReadiness', () => {
    it('retorna 200 OK quando Database e Redis estao saudaveis', async () => {
      queryRawMock.mockResolvedValue([{ 1: 1 }]);
      pingMock.mockResolvedValue('PONG');
      const req = {} as Request;
      const res = createMockResponse();

      await handleReadiness(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'ok',
          dependencies: expect.objectContaining({
            database: 'connected',
            redis: 'connected',
          }),
        }),
      );
    });

    it('retorna 503 com status error quando Database falha', async () => {
      queryRawMock.mockRejectedValue(new Error('PostgreSQL connection timeout'));
      pingMock.mockResolvedValue('PONG');
      const req = {} as Request;
      const res = createMockResponse();

      await handleReadiness(req, res);

      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          dependencies: expect.objectContaining({
            database: 'unavailable',
            redis: 'connected',
          }),
        }),
      );
    });

    it('retorna 503 com status error quando Redis falha', async () => {
      queryRawMock.mockResolvedValue([{ 1: 1 }]);
      pingMock.mockRejectedValue(new Error('Redis connection refused'));
      const req = {} as Request;
      const res = createMockResponse();

      await handleReadiness(req, res);

      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'error',
          dependencies: expect.objectContaining({
            database: 'connected',
            redis: 'unavailable',
          }),
        }),
      );
    });
  });

  describe('handleVersion', () => {
    it('retorna 200 OK com metadados de deploy e versao', () => {
      const req = {} as Request;
      const res = createMockResponse();

      handleVersion(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'ok',
          version: expect.any(String),
          commit: expect.any(String),
          environment: expect.any(String),
        }),
      );
    });
  });
});

describe('handleReadiness — probe pendurado (FIX-TIMEOUT-LLM-20261215)', () => {
  it('retorna 503 dentro do teto quando o probe do banco nunca resolve', async () => {
    vi.useFakeTimers();
    try {
      queryRawMock.mockReturnValue(new Promise(() => {}));
      pingMock.mockResolvedValue('PONG');
      const res = createMockResponse();
      const pending = handleReadiness({} as Request, res);
      await vi.advanceTimersByTimeAsync(2_500);
      await pending;
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          dependencies: expect.objectContaining({ database: 'unavailable', redis: 'connected' }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('handleReadiness — storage sondado e status degraded (FIX-SERVICOS-2-20261215)', () => {
  it('storage inalcançável degrada (200 degraded), não derruba o readiness', async () => {
    process.env.STORAGE_ENDPOINT = 'http://storage.invalid:9000';
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    try {
      queryRawMock.mockResolvedValue([{ 1: 1 }]);
      pingMock.mockResolvedValue('PONG');
      const res = createMockResponse();
      await handleReadiness({} as Request, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'degraded',
          dependencies: expect.objectContaining({ storage: 'unavailable' }),
        }),
      );
    } finally {
      delete process.env.STORAGE_ENDPOINT;
      vi.unstubAllGlobals();
    }
  });
});

describe('handleReadiness — storage 5xx não é connected (FIX-SERVICOS-10)', () => {
  it('HEAD com 500 degrada; HEAD com 403 prova alcance', async () => {
    process.env.STORAGE_ENDPOINT = 'http://storage.local:9000';
    try {
      queryRawMock.mockResolvedValue([{ 1: 1 }]);
      pingMock.mockResolvedValue('PONG');

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 500 }));
      const res500 = createMockResponse();
      await handleReadiness({} as Request, res500);
      expect(res500.json).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'degraded',
          dependencies: expect.objectContaining({ storage: 'unavailable' }),
        }),
      );

      vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ status: 403 }));
      const res403 = createMockResponse();
      await handleReadiness({} as Request, res403);
      expect(res403.json).toHaveBeenCalledWith(
        expect.objectContaining({
          dependencies: expect.objectContaining({ storage: 'connected' }),
        }),
      );
    } finally {
      delete process.env.STORAGE_ENDPOINT;
      vi.unstubAllGlobals();
    }
  });
});
