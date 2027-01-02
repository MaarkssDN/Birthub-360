import { afterEach, describe, expect, it, vi } from 'vitest';
import { CrmCircuitOpenError, DefinitiveCrmError, resetCrmCircuitBreakersForTests, resilientCrmFetch, TransientCrmError } from './resilient-fetch.js';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const silentLogger = { warn: () => {}, error: () => {} };
const fastOptions = { baseBackoffMs: 1, maxBackoffMs: 2, logger: silentLogger };

describe('resilientCrmFetch', () => {
  afterEach(() => {
    resetCrmCircuitBreakersForTests();
    vi.restoreAllMocks();
  });

  it('devolve o corpo em uma chamada bem-sucedida sem retry', async () => {
    const request = vi.fn(async () => jsonResponse(200, { result: 'ok' }));
    const result = await resilientCrmFetch<{ result: string }>(request, fastOptions);
    expect(result).toEqual({ result: 'ok' });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('retenta em 429 e devolve sucesso quando uma tentativa posterior funciona', async () => {
    let attempt = 0;
    const request = vi.fn(async () => {
      attempt += 1;
      return attempt < 3 ? jsonResponse(429, { error: 'rate_limited' }) : jsonResponse(200, { result: 'ok' });
    });
    const result = await resilientCrmFetch<{ result: string }>(request, { ...fastOptions, maxAttempts: 4 });
    expect(result).toEqual({ result: 'ok' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('retenta em 5xx e lança TransientCrmError quando todas as tentativas se esgotam', async () => {
    const request = vi.fn(async () => jsonResponse(503, { error: 'unavailable' }));
    await expect(resilientCrmFetch(request, { ...fastOptions, maxAttempts: 2 })).rejects.toBeInstanceOf(TransientCrmError);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('nunca retenta um 401/403 — falha na primeira tentativa', async () => {
    const request = vi.fn(async () => jsonResponse(401, { error: 'unauthorized' }));
    await expect(resilientCrmFetch(request, { ...fastOptions, maxAttempts: 4 })).rejects.toBeInstanceOf(DefinitiveCrmError);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('usa `parseError` para extrair mensagem de um 200 que na verdade é um erro de negócio', async () => {
    const request = vi.fn(async () => jsonResponse(200, { error: 'INVALID_FILTER', error_description: 'Campo inválido' }));
    await expect(
      resilientCrmFetch(request, { ...fastOptions, parseError: (body) => (body as { error_description?: string })?.error_description }),
    ).rejects.toMatchObject({ message: 'Campo inválido' });
  });

  it('abre o circuito depois de falhas 401 consecutivas na mesma chave, falhando rápido sem chamar a rede', async () => {
    const circuitKey = 'test-circuit-1';
    const request = vi.fn(async () => jsonResponse(401, { error: 'unauthorized' }));

    for (let i = 0; i < 5; i++) {
      await expect(resilientCrmFetch(request, { ...fastOptions, circuitKey })).rejects.toBeInstanceOf(DefinitiveCrmError);
    }
    expect(request).toHaveBeenCalledTimes(5);

    await expect(resilientCrmFetch(request, { ...fastOptions, circuitKey })).rejects.toBeInstanceOf(CrmCircuitOpenError);
    // A 6ª falha abriu o circuito — a chamada seguinte não deveria ter tocado a rede de novo.
    expect(request).toHaveBeenCalledTimes(5);
  });

  it('uma conexão diferente (circuitKey diferente) não é afetada pelo circuito aberto de outra', async () => {
    const requestA = vi.fn(async () => jsonResponse(401, { error: 'unauthorized' }));
    for (let i = 0; i < 5; i++) {
      await expect(resilientCrmFetch(requestA, { ...fastOptions, circuitKey: 'conn-a' })).rejects.toBeInstanceOf(DefinitiveCrmError);
    }

    const requestB = vi.fn(async () => jsonResponse(200, { result: 'ok' }));
    const result = await resilientCrmFetch<{ result: string }>(requestB, { ...fastOptions, circuitKey: 'conn-b' });
    expect(result).toEqual({ result: 'ok' });
    expect(requestB).toHaveBeenCalledTimes(1);
  });

  it('propaga um erro inesperado (bug de código) sem tentar classificá-lo como transiente/definitivo', async () => {
    const request = vi.fn(async () => {
      throw new TypeError('bug real no código do adapter');
    });
    await expect(resilientCrmFetch(request, fastOptions)).rejects.toBeInstanceOf(TypeError);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('retenta erro de rede do fetch (fetch failed) e timeout, sem mascarar bug', async () => {
    let attempt = 0;
    const request = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) throw new TypeError('fetch failed');
      if (attempt === 2) throw new DOMException('timed out', 'TimeoutError');
      return jsonResponse(200, { result: 'ok' });
    });
    const result = await resilientCrmFetch<{ result: string }>(request, { ...fastOptions, maxAttempts: 4 });
    expect(result).toEqual({ result: 'ok' });
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('retryable=false (criação não-idempotente) não retenta 503', async () => {
    const request = vi.fn(async () => jsonResponse(503, { error: 'unavailable' }));
    await expect(resilientCrmFetch(request, { ...fastOptions, maxAttempts: 4, retryable: false })).rejects.toBeInstanceOf(TransientCrmError);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('passa um AbortSignal de timeout para a requisição', async () => {
    const request = vi.fn(async (signal: AbortSignal) => {
      expect(signal).toBeInstanceOf(AbortSignal);
      return jsonResponse(200, { result: 'ok' });
    });
    await resilientCrmFetch(request, { ...fastOptions, timeoutMs: 1000 });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
