import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('BITRIX_MIN_INTERVAL_MS', '0');
vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/circuitGuard', () => ({
  circuitGuard: { recordSuccess: vi.fn(), recordFailure: vi.fn() },
}));
vi.mock('@/shared/middlewares/errorHandler', () => ({
  AppError: class extends Error {
    constructor(message: string, public statusCode: number) { super(message); }
  },
}));
const safeFetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/shared/security/urlGuard', () => ({
  assertSafeExternalUrl: vi.fn().mockResolvedValue(undefined),
  safeFetch: safeFetchMock,
}));

let callBitrix: typeof import('../service/client.js').callBitrix;
beforeAll(async () => {
  ({ callBitrix } = await import('../service/client.js'));
});
beforeEach(() => vi.clearAllMocks());

const URL_ = 'https://portal.bitrix24.com.br/rest/1/token/';
const resp = (status: number, body: unknown = {}) =>
  ({ status, ok: status < 400, headers: new Headers(), json: async () => body }) as Response;

describe('callBitrix — retry seguro por idempotência', () => {
  it('método de criação (*.add) com 5xx NÃO retenta (resultado ambíguo, duplicaria)', async () => {
    safeFetchMock.mockResolvedValue(resp(503));
    await expect(callBitrix(URL_, 'crm.lead.add', { fields: {} })).rejects.toThrow(/confirmar se o registro foi criado/);
    expect(safeFetchMock).toHaveBeenCalledTimes(1);
  });

  it('método de criação com 429 retenta (chamada comprovadamente não executou)', async () => {
    safeFetchMock
      .mockResolvedValueOnce(resp(429))
      .mockResolvedValueOnce(resp(200, { result: 42 }));
    const out = await callBitrix<{ result: number }>(URL_, 'crm.lead.add', { fields: {} });
    expect(out.result).toBe(42);
    expect(safeFetchMock).toHaveBeenCalledTimes(2);
  });

  it('método de leitura com 5xx retenta normalmente', async () => {
    safeFetchMock
      .mockResolvedValueOnce(resp(503))
      .mockResolvedValueOnce(resp(200, { result: { ID: '1' } }));
    const out = await callBitrix<{ result: { ID: string } }>(URL_, 'crm.lead.get', { id: 1 });
    expect(out.result.ID).toBe('1');
    expect(safeFetchMock).toHaveBeenCalledTimes(2);
  });
});
