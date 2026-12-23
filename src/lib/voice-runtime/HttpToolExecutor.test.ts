import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_TOOL_TIMEOUT_MS,
  executeHttpTool,
  isSafeToolUrl,
  MAX_TOOL_RETRY_LIMIT,
  MAX_TOOL_TIMEOUT_MS,
} from './HttpToolExecutor.js';

const lookupMock = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
vi.mock('node:dns/promises', () => ({
  default: { lookup: (...args: unknown[]) => lookupMock(...(args as [])) },
}));

const originalFetch = global.fetch;
const originalEnv = process.env.NODE_ENV;

beforeEach(() => {
  process.env.NODE_ENV = 'production';
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
});

afterEach(() => {
  global.fetch = originalFetch;
  process.env.NODE_ENV = originalEnv;
  vi.restoreAllMocks();
});

describe('isSafeToolUrl (SSRF defense reused from src/lib/security/ssrfGuard.ts)', () => {
  it('rejects loopback/private/link-local/cloud-metadata literal hosts', () => {
    expect(isSafeToolUrl('https://127.0.0.1/internal')).toBe(false);
    expect(isSafeToolUrl('https://localhost/internal')).toBe(false);
    expect(isSafeToolUrl('https://10.0.0.5/internal')).toBe(false);
    expect(isSafeToolUrl('https://192.168.1.1/internal')).toBe(false);
    expect(isSafeToolUrl('https://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeToolUrl('https://100.64.0.1/internal')).toBe(false);
    expect(isSafeToolUrl('https://service.internal/internal')).toBe(false);
  });

  it('rejects plain HTTP in production but allows it outside production', () => {
    expect(isSafeToolUrl('http://api.example.com/data')).toBe(false);
    process.env.NODE_ENV = 'test';
    expect(isSafeToolUrl('http://api.example.com/data')).toBe(true);
  });

  it('rejects a malformed URL instead of throwing', () => {
    expect(isSafeToolUrl('not a url')).toBe(false);
  });

  it('allows a public HTTPS host', () => {
    expect(isSafeToolUrl('https://api.example.com/crm/lookup')).toBe(true);
  });
});

describe('executeHttpTool', () => {
  it('refuses a private/reserved target before ever calling fetch', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://169.254.169.254/latest/meta-data',
    });

    expect(result).toEqual({ ok: false, error: 'blocked_url' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses an unsupported HTTP method before calling fetch', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'TRACE',
      endpoint: 'https://api.example.com/data',
    });

    expect(result).toEqual({ ok: false, error: 'unsupported_method' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('returns the response body on a 2xx response', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{"status":"ok"}', { status: 200, statusText: 'OK' }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
    });

    expect(result).toEqual({ ok: true, status: 200, body: '{"status":"ok"}' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('never waits indefinitely: a hung request is aborted by the timeout', async () => {
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init.signal;
          signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'TimeoutError';
            reject(err);
          });
        }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/slow',
      timeoutMs: 50,
    });

    expect(result).toEqual({ ok: false, error: 'timeout' });
  }, 10_000);

  it('retries on failure up to retryLimit and succeeds on the last attempt', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
      retryLimit: 1,
    });

    expect(result).toEqual({ ok: true, status: 200, body: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up after exhausting retries and reports the failure without throwing', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
      retryLimit: 1,
    });

    expect(result).toEqual({ ok: false, error: 'network_error' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a non-2xx response as an http_<status> failure instead of throwing', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('nope', { status: 503, statusText: 'Unavailable' }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
    });

    expect(result).toEqual({ ok: false, error: 'http_503' });
  });

  it('clamps an absurd tenant-configured timeout/retryLimit instead of trusting it verbatim', async () => {
    const fetchMock = vi.fn().mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => {
            const err = new Error('aborted');
            err.name = 'TimeoutError';
            reject(err);
          });
        }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const start = Date.now();
    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
      timeoutMs: 10 * 60 * 1000,
      retryLimit: 999,
    });
    const elapsed = Date.now() - start;

    expect(result.error).toBe('timeout');
    // Worst case is MAX_TOOL_TIMEOUT_MS * (MAX_TOOL_RETRY_LIMIT + 1); give generous slack for CI jitter.
    expect(elapsed).toBeLessThan(MAX_TOOL_TIMEOUT_MS * (MAX_TOOL_RETRY_LIMIT + 1) + 2000);
  }, 20_000);

  it('revalidates redirects manually and refuses a redirect to a private host', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: 'https://169.254.169.254/latest/meta-data' },
      }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/redirect',
    });

    expect(result).toEqual({ ok: false, error: 'blocked_url' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.redirect).toBe('manual');
  });

  it('follows a bounded public redirect and strips credentials cross-origin', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { Location: 'https://other.example.net/final' },
        }),
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'POST',
      endpoint: 'https://api.example.com/start',
      headers: { Authorization: 'Bearer secret', 'X-Trace': '1' },
      bodyPayload: { a: 1 },
    });

    expect(result).toEqual({ ok: true, status: 200, body: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [secondUrl, secondInit] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(secondUrl).toBe('https://other.example.net/final');
    expect(secondInit.method).toBe('POST');
    expect(secondInit.body).toBe('{"a":1}');
    expect(secondInit.headers).not.toHaveProperty('Authorization');
    expect(secondInit.headers).toHaveProperty('X-Trace', '1');
  });

  it('gives up after a bounded number of redirects', async () => {
    const fetchMock = vi.fn().mockImplementation(
      async () =>
        new Response(null, {
          status: 302,
          headers: { Location: 'https://api.example.com/loop' },
        }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/loop',
    });

    expect(result).toEqual({ ok: false, error: 'too_many_redirects' });
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('never retries a non-idempotent method or a 4xx response', async () => {
    const postFetch = vi.fn().mockResolvedValue(new Response('no', { status: 503 }));
    global.fetch = postFetch as unknown as typeof fetch;
    await expect(
      executeHttpTool({
        method: 'POST',
        endpoint: 'https://api.example.com/data',
        bodyPayload: { a: 1 },
        retryLimit: 1,
      }),
    ).resolves.toEqual({ ok: false, error: 'http_503' });
    expect(postFetch).toHaveBeenCalledTimes(1);

    const getFetch = vi.fn().mockResolvedValue(new Response('no', { status: 404 }));
    global.fetch = getFetch as unknown as typeof fetch;
    await expect(
      executeHttpTool({ method: 'GET', endpoint: 'https://api.example.com/data', retryLimit: 1 }),
    ).resolves.toEqual({ ok: false, error: 'http_404' });
    expect(getFetch).toHaveBeenCalledTimes(1);
  });

  it('retries an idempotent method on 5xx', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('no', { status: 503 }))
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      executeHttpTool({ method: 'GET', endpoint: 'https://api.example.com/data', retryLimit: 1 }),
    ).resolves.toEqual({ ok: true, status: 200, body: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('caps the response body while streaming instead of reading it whole', async () => {
    let cancelled = false;
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > 10) {
          controller.close();
          return;
        }
        controller.enqueue(new TextEncoder().encode('x'.repeat(3000)));
      },
      cancel() {
        cancelled = true;
      },
    });
    const fetchMock = vi.fn().mockResolvedValue(new Response(stream, { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/big',
    });

    expect(result.ok).toBe(true);
    expect(result.body).toHaveLength(4000);
    expect(cancelled).toBe(true);
  });

  it('exposes sane, bounded defaults', () => {
    expect(DEFAULT_TOOL_TIMEOUT_MS).toBeGreaterThan(0);
    expect(DEFAULT_TOOL_TIMEOUT_MS).toBeLessThanOrEqual(MAX_TOOL_TIMEOUT_MS);
  });

  it('refuses a public hostname that resolves to a private IP (DNS SSRF)', async () => {
    lookupMock.mockResolvedValue([{ address: '10.0.0.5', family: 4 }]);
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
    });
    expect(result).toEqual({ ok: false, error: 'blocked_url' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not follow a redirect into private space', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { location: 'https://169.254.169.254/latest' },
        }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
    });
    expect(result).toEqual({ ok: false, error: 'blocked_url' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((fetchMock.mock.calls[0][1] as RequestInit).redirect).toBe('manual');
  });

  it('strips sensitive headers on cross-origin redirect', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 307,
          headers: { location: 'https://other.example.net/hook' },
        }),
      )
      .mockResolvedValueOnce(new Response('ok', { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'POST',
      endpoint: 'https://api.example.com/data',
      headers: { Authorization: 'Bearer x', 'X-Custom': 'keep' },
      bodyPayload: { a: 1 },
    });
    expect(result.ok).toBe(true);
    const secondHeaders = (fetchMock.mock.calls[1][1] as RequestInit).headers as Record<
      string,
      string
    >;
    expect(secondHeaders.Authorization).toBeUndefined();
    expect(secondHeaders['X-Custom']).toBe('keep');
  });

  it('never retries a non-idempotent POST, even on 5xx/network failure', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('err', { status: 503 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'POST',
      endpoint: 'https://api.example.com/data',
      bodyPayload: { a: 1 },
      retryLimit: 1,
    });
    expect(result).toEqual({ ok: false, error: 'http_503' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not retry a 4xx response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('bad', { status: 400 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
      retryLimit: 1,
    });
    expect(result).toEqual({ ok: false, error: 'http_400' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('caps the response body while streaming', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('x'.repeat(20000), { status: 200 }));
    global.fetch = fetchMock as unknown as typeof fetch;
    const result = await executeHttpTool({
      method: 'GET',
      endpoint: 'https://api.example.com/data',
    });
    expect(result.ok).toBe(true);
    expect(result.body).toHaveLength(4000);
  });
});
