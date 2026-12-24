/**
 * `places.service.ts` não tinha teste dedicado. Cobre o achado corrigido (Onda 2, Agente 05):
 * `searchGooglePlace` devolvia `null` tanto para "não achamos esse lugar" quanto para "a Google
 * Places quebrou" (401/500/timeout) — indistinguível para quem chama. `searchGooglePlaceDetailed`
 * (usado por `enrichmentCascade.service.ts`) separa os dois casos via `.error`; `searchGooglePlace`
 * é mantido por compatibilidade com `enrichment.service.ts` e continua devolvendo `null` nos dois
 * casos (verificado abaixo para não quebrar o chamador existente).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import {
  searchGooglePlace,
  searchGooglePlaceDetailed,
  searchGooglePlacesCandidates,
} from '@/features/prospecting/services/places.service.js';

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.PROSPECTING_PROVIDER_MODE = 'hybrid';
  process.env.GOOGLE_MAPS_API_KEY = 'test-places-key';
});

afterEach(() => {
  vi.unstubAllGlobals();
  process.env = { ...originalEnv };
});

describe('searchGooglePlaceDetailed', () => {
  it('devolve o lugar encontrado, sem error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(200, {
          places: [{ id: 'place-1', displayName: { text: 'Transportadora Exemplo' }, rating: 4.5 }],
        }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { place, error } = await searchGooglePlaceDetailed(
      'Transportadora Exemplo',
      'São Paulo, SP',
    );

    expect(error).toBeUndefined();
    expect(place).toMatchObject({
      id: 'place-1',
      displayName: 'Transportadora Exemplo',
      rating: 4.5,
    });
  });

  it('nenhum resultado: place null, sem error (busca válida, só não achou)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { places: [] }));
    vi.stubGlobal('fetch', fetchMock);

    const { place, error } = await searchGooglePlaceDetailed(
      'Empresa Inexistente',
      'São Paulo, SP',
    );

    expect(place).toBeNull();
    expect(error).toBeUndefined();
  });

  it('achado corrigido: resposta não-ok preenche `.error` em vez de ficar indistinguível de "não achou"', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(403, { error: { message: 'API key revoked' } }));
    vi.stubGlobal('fetch', fetchMock);

    const { place, error } = await searchGooglePlaceDetailed(
      'Transportadora Exemplo',
      'São Paulo, SP',
    );

    expect(place).toBeNull();
    expect(error).toBeDefined();
    expect(error).toContain('403');
  });

  it('achado corrigido: falha de rede também preenche `.error`', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down token=never-expose-this-fixture'));
    vi.stubGlobal('fetch', fetchMock);

    const { place, error } = await searchGooglePlaceDetailed(
      'Transportadora Exemplo',
      'São Paulo, SP',
    );

    expect(place).toBeNull();
    expect(error).toBe('Falha ao consultar Google Places');
    expect(error).not.toContain('never-expose-this-fixture');
  });
});

describe('searchGooglePlace — compatibilidade com enrichment.service.ts', () => {
  it('continua devolvendo null tanto para "não achou" quanto para erro real (não muda o contrato dos chamadores existentes)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(500, {}));
    vi.stubGlobal('fetch', fetchMock);

    const place = await searchGooglePlace('Transportadora Exemplo', 'São Paulo, SP');

    expect(place).toBeNull();
  }, 15_000);
});

describe('places — payload fora do contrato (pilha Elisa)', () => {
  it('places não-array / corpo nulo vira place null sem error (detailed)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { places: 'oops' })));
    await expect(searchGooglePlaceDetailed('Empresa', 'São Paulo')).resolves.toEqual({
      place: null,
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, null)));
    await expect(searchGooglePlaceDetailed('Empresa', 'São Paulo')).resolves.toEqual({
      place: null,
    });
  });

  it('filtra itens não-objeto e campos fora do tipo não vazam (detailed)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          places: [
            null,
            'lixo',
            {
              id: 42,
              displayName: { text: 7 },
              formattedAddress: ['Rua X'],
              rating: '4.5',
              userRatingCount: '10',
              nationalPhoneNumber: 11999999999,
              websiteUri: { url: 'https://empresa.com.br' },
            },
          ],
        }),
      ),
    );
    const { place, error } = await searchGooglePlaceDetailed('Empresa Real', 'São Paulo');
    expect(error).toBeUndefined();
    expect(place).toMatchObject({ id: '', displayName: 'Empresa Real' });
    expect(place?.rating).toBeUndefined();
    expect(place?.formattedAddress).toBeUndefined();
    expect(place?.nationalPhoneNumber).toBeUndefined();
    expect(place?.websiteUri).toBeUndefined();
  });
});

describe('places candidates — payload fora do contrato (pilha Elisa)', () => {
  it('places não-array vira lista vazia; itens inválidos filtrados e componentes fora do tipo ignorados', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(200, { places: {} })));
    await expect(searchGooglePlacesCandidates('transportadora', 5)).resolves.toEqual([]);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          places: [
            null,
            {
              displayName: { text: 'Empresa Real' },
              formattedAddress: 'Rua X, 1',
              addressComponents: 'oops',
              rating: '4.5',
              userRatingCount: null,
              nationalPhoneNumber: 11999999999,
              websiteUri: 42,
            },
            {
              displayName: { text: 'Empresa Dois' },
              addressComponents: [
                null,
                { types: 'administrative_area_level_2', longText: 'Cidade Errada' },
                { types: ['administrative_area_level_2'], longText: 'Curitiba' },
                { types: ['administrative_area_level_1'], shortText: 'PR' },
              ],
            },
          ],
        }),
      ),
    );
    const result = await searchGooglePlacesCandidates('transportadora', 5);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ tradeName: 'Empresa Real', address: 'Rua X, 1' });
    expect(result[0].rating).toBeUndefined();
    expect(result[0].phone).toBeUndefined();
    expect(result[0].website).toBeUndefined();
    expect(result[1]).toMatchObject({ tradeName: 'Empresa Dois', city: 'Curitiba', state: 'PR' });
  });
});
