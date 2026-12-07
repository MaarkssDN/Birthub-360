import { beforeEach, describe, expect, it, vi } from 'vitest';

const getPaidProspectingKeyMock = vi.fn();
vi.mock('../../../../config/prospecting-integrations.js', () => ({
  getPaidProspectingKey: (...args: unknown[]) => getPaidProspectingKeyMock(...args),
}));
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
const fetchMock = vi.fn();
vi.mock('../../../../lib/enrichment/providerFetch.js', () => ({
  fetchWithProviderRetry: (...args: unknown[]) => fetchMock(...args),
}));

import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { searchGooglePlacesCandidates } from '../places.service.js';

beforeEach(() => vi.clearAllMocks());

describe('searchGooglePlacesCandidates — configuração', () => {
  it('lança AppError 409 (não Error genérico → 500) quando GOOGLE_MAPS_API_KEY está ausente', async () => {
    getPaidProspectingKeyMock.mockReturnValue(undefined);

    const error = await searchGooglePlacesCandidates('Transportadora em Niterói', 5).catch(
      (e) => e,
    );

    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('com chave configurada, consulta o provedor e devolve os candidatos', async () => {
    getPaidProspectingKeyMock.mockReturnValue('chave-de-teste');
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ places: [{ displayName: { text: 'Acme Logística' } }] }),
    });

    const result = await searchGooglePlacesCandidates('Transportadora em Niterói', 5);

    expect(result[0]?.tradeName).toBe('Acme Logística');
  });
});
