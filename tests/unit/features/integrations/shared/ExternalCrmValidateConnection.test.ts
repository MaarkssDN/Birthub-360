import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CrmProviderUnavailableError,
  getCrmProvider,
} from '@/features/integrations/shared/CrmProvider.js';
import '@/features/integrations/hubspot/HubspotProvider.js';
import '@/features/integrations/monday/MondayProvider.js';
import '@/features/integrations/pipedrive/PipedriveProvider.js';
import '@/features/integrations/rdstation/RdStationProvider.js';

// Residual PR-835: rede fora/provider indisponível não pode virar
// "credenciais inválidas" (false/400). Só recusa de credencial é `false`;
// transporte/timeout/429/5xx lança CrmProviderUnavailableError genérico,
// sem body/segredo do provider na mensagem.
const fetchMock = vi.fn();
const SYNTHETIC_SECRET = 'synthetic-secret-never-leak';

function httpResponse(status: number, body: unknown = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'Synthetic',
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
    json: async () => body,
  };
}

const PROVIDERS = [
  { key: 'hubspot', config: { accessToken: SYNTHETIC_SECRET } },
  { key: 'monday', config: { apiKey: SYNTHETIC_SECRET } },
  { key: 'pipedrive', config: { apiKey: SYNTHETIC_SECRET } },
  { key: 'rdstation', config: { accessToken: SYNTHETIC_SECRET } },
] as const;

describe('validateConnection — credencial recusada × provider indisponível', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
  });

  it.each(PROVIDERS)('$key: 401 do provider é credencial inválida (false)', async ({ key, config }) => {
    fetchMock.mockResolvedValue(httpResponse(401, { detail: SYNTHETIC_SECRET }));
    await expect(getCrmProvider(key).validateConnection(config)).resolves.toBe(false);
  });

  it.each(PROVIDERS)('$key: 503 lança indisponibilidade genérica, sem vazar body', async ({ key, config }) => {
    fetchMock.mockResolvedValue(httpResponse(503, { detail: SYNTHETIC_SECRET }));
    const err = await getCrmProvider(key)
      .validateConnection(config)
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CrmProviderUnavailableError);
    expect((err as CrmProviderUnavailableError).code).toBe('CRM_PROVIDER_UNAVAILABLE');
    expect((err as CrmProviderUnavailableError).providerKey).toBe(key);
    expect((err as CrmProviderUnavailableError).status).toBe(503);
    expect((err as Error).message).not.toContain(SYNTHETIC_SECRET);
  });

  it.each(PROVIDERS)('$key: falha de rede lança indisponibilidade, não false', async ({ key, config }) => {
    fetchMock.mockRejectedValue(new TypeError('fetch failed'));
    await expect(getCrmProvider(key).validateConnection(config)).rejects.toBeInstanceOf(
      CrmProviderUnavailableError,
    );
  });

  it('monday: erro GraphQL de autenticação (HTTP 200) é credencial inválida', async () => {
    fetchMock.mockResolvedValue(
      httpResponse(200, { errors: [{ message: 'Not authenticated' }] }),
    );
    await expect(
      getCrmProvider('monday').validateConnection({ apiKey: SYNTHETIC_SECRET }),
    ).resolves.toBe(false);
  });

  it('monday: erro GraphQL não-auth é indisponibilidade genérica', async () => {
    fetchMock.mockResolvedValue(
      httpResponse(200, { errors: [{ message: `Internal error ${SYNTHETIC_SECRET}` }] }),
    );
    const err = await getCrmProvider('monday')
      .validateConnection({ apiKey: SYNTHETIC_SECRET })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CrmProviderUnavailableError);
    expect((err as Error).message).not.toContain(SYNTHETIC_SECRET);
  });

  it('hubspot: sucesso continua true', async () => {
    fetchMock.mockResolvedValue(httpResponse(200, { results: [] }));
    await expect(
      getCrmProvider('hubspot').validateConnection({ accessToken: SYNTHETIC_SECRET }),
    ).resolves.toBe(true);
  });
});
