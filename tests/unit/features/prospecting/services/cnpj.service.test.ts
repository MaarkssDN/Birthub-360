/**
 * ONDA-029-T02 — SSRF (CodeQL js/request-forgery #173/#174): `fetchCnpjPublicData`
 * deve (a) rejeitar qualquer CNPJ que não tenha exatamente 14 dígitos antes de
 * montar a URL e (b) chamar o provedor via `fetchWithTimeout` com `allowedHosts`
 * fixo — o host nunca é derivado de input, só o path.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const fetchWithTimeoutMock = vi.fn();
vi.mock('../../../../../src/lib/http.js', () => ({
  fetchWithTimeout: (...args: unknown[]) => fetchWithTimeoutMock(...args),
  DisallowedHostError: class DisallowedHostError extends Error {},
  HttpTimeoutError: class HttpTimeoutError extends Error {},
}));

const { fetchCnpjPublicData } = await import(
  '../../../../../src/features/prospecting/services/cnpj.js'
);

beforeEach(() => {
  vi.clearAllMocks();
});

describe('fetchCnpjPublicData — validação de entrada e host (SSRF)', () => {
  it('retorna null sem chamar o provedor quando o CNPJ não tem exatamente 14 dígitos', async () => {
    for (const input of ['', '123', '11.222.333/0001-8', '112223330001811', 'abc']) {
      await expect(fetchCnpjPublicData(input)).resolves.toBeNull();
    }
    expect(fetchWithTimeoutMock).not.toHaveBeenCalled();
  });

  it('chama BrasilAPI com host fixo allowlistado e path = apenas os 14 dígitos', async () => {
    fetchWithTimeoutMock.mockResolvedValue({
      ok: true,
      json: async () => ({ razao_social: 'Empresa Teste LTDA' }),
    });

    const result = await fetchCnpjPublicData('11.222.333/0001-81');

    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(1);
    const [url, , timeoutMs, allowedHosts] = fetchWithTimeoutMock.mock.calls[0];
    expect(url).toBe('https://brasilapi.com.br/api/cnpj/v1/11222333000181');
    expect(timeoutMs).toBe(4000);
    expect(allowedHosts).toEqual(['brasilapi.com.br']);
    expect(result?.source).toBe('brasilapi');
    expect(result?.razao_social).toBe('Empresa Teste LTDA');
  });

  it('faz fallback para Minha Receita com host fixo allowlistado quando BrasilAPI falha', async () => {
    fetchWithTimeoutMock
      .mockRejectedValueOnce(new Error('brasilapi down'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ razao_social: 'Empresa Fallback LTDA' }),
      });

    const result = await fetchCnpjPublicData('11222333000181');

    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(2);
    const [url2, , , allowedHosts2] = fetchWithTimeoutMock.mock.calls[1];
    expect(url2).toBe('https://minhareceita.org/11222333000181');
    expect(allowedHosts2).toEqual(['minhareceita.org']);
    expect(result?.source).toBe('minhareceita');
  });

  it('retorna null quando ambas as fontes falham (sem fabricação)', async () => {
    fetchWithTimeoutMock.mockRejectedValue(new Error('rede indisponível'));
    await expect(fetchCnpjPublicData('11222333000181')).resolves.toBeNull();
    expect(fetchWithTimeoutMock).toHaveBeenCalledTimes(2);
  });
});
