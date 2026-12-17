import { describe, expect, it } from 'vitest';
import { applyHttpTimeouts, resolveHttpTimeouts } from '../httpTimeouts.js';

describe('resolveHttpTimeouts', () => {
  it('defaults explícitos', () => {
    expect(resolveHttpTimeouts({})).toEqual({
      headersTimeoutMs: 60_000,
      requestTimeoutMs: 180_000,
      keepAliveTimeoutMs: 5_000,
    });
  });

  it('clampa env inválida/extrema e headers nunca passa do request', () => {
    const t = resolveHttpTimeouts({
      HTTP_REQUEST_TIMEOUT_MS: '30000',
      HTTP_HEADERS_TIMEOUT_MS: '999999',
      HTTP_KEEP_ALIVE_TIMEOUT_MS: 'abc',
    });
    expect(t.requestTimeoutMs).toBe(30_000);
    expect(t.headersTimeoutMs).toBe(30_000);
    expect(t.keepAliveTimeoutMs).toBe(5_000);
  });

  it('applyHttpTimeouts grava no servidor', () => {
    const server = {} as any;
    const applied = applyHttpTimeouts(server, {});
    expect(server.headersTimeout).toBe(applied.headersTimeoutMs);
    expect(server.requestTimeout).toBe(applied.requestTimeoutMs);
    expect(server.keepAliveTimeout).toBe(applied.keepAliveTimeoutMs);
  });
});
