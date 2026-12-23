import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-PROSPECCAO-67: Google Places seguia cru nos dois lados (GitHub 64,
// YouTube/Nominatim 65 e Hunter 66 já limpavam). Query colada em largura total
// ou com invisível consultava fantasma gastando chamada billable; só-invisível
// passava no trim e gastava igual; resposta em variante devolvia candidato
// fantasma ("Empresa sem nome") e duplicava nas duas grafias.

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

import { searchGooglePlaceDetailed, searchGooglePlacesCandidates } from '../places.service.js';

function jsonResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

function sentQuery(): string {
  const init = fetchMock.mock.calls[0][1] as { body: string };
  return JSON.parse(init.body).textQuery;
}

beforeEach(() => {
  vi.clearAllMocks();
  getPaidProspectingKeyMock.mockReturnValue('chave-de-teste');
});

describe('places.service — artefato de cópia', () => {
  it('query em variante consulta a forma limpa e candidatos voltam limpos sem duplicar', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        places: [
          {
            displayName: { text: 'Ａｃｍｅ\u200b Logística' },
            formattedAddress: 'Ｒｕａ Ａ， １００',
            addressComponents: [
              { types: ['administrative_area_level_2'], longText: 'Ｎｉｔｅｒóｉ' },
              { types: ['administrative_area_level_1'], shortText: 'ＲＪ' },
            ],
            nationalPhoneNumber: '（２１） ９９９９９-００００',
            websiteUri: 'ｈｔｔｐｓ://acme.example',
          },
          {
            displayName: { text: 'Acme Logística' },
            formattedAddress: 'Rua A, 100',
          },
          { displayName: { text: '\u200b\ufeff' }, formattedAddress: 'Rua B, 200' },
        ],
      }),
    );

    const result = await searchGooglePlacesCandidates(
      'Ｔｒａｎｓｐｏｒｔａｄｏｒａ\u200b em Niterói',
      5,
    );

    expect(sentQuery()).toBe('Transportadora em Niterói');
    expect(result).toEqual([
      {
        tradeName: 'Acme Logística',
        address: 'Rua A, 100',
        city: 'Niterói',
        state: 'RJ',
        rating: undefined,
        userRatingCount: undefined,
        phone: '(21) 99999-0000',
        website: 'https://acme.example',
      },
    ]);
  });

  it('query só-invisível vale ausente, sem rede nem crédito', async () => {
    expect(await searchGooglePlacesCandidates('\u200b\ufeff \u2060', 5)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('busca detalhada limpa empresa/local e os campos do lugar', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        places: [
          {
            id: 'ｐｌａｃｅ\u200b-１',
            displayName: { text: 'Ａｃｍｅ Logística' },
            formattedAddress: 'Ｒｕａ Ａ， １００',
            nationalPhoneNumber: '\u200b',
            websiteUri: 'ｈｔｔｐｓ://acme.example',
          },
        ],
      }),
    );

    const { place } = await searchGooglePlaceDetailed('Ａｃｍｅ\u200b', 'Ｎｉｔｅｒóｉ');

    expect(sentQuery()).toBe('Acme Niterói');
    expect(place).toMatchObject({
      id: 'place-1',
      displayName: 'Acme Logística',
      formattedAddress: 'Rua A, 100',
      nationalPhoneNumber: undefined,
      websiteUri: 'https://acme.example',
    });
  });

  it('empresa/local só-invisível vale ausente sem rede; nome fantasma cai no nome limpo', async () => {
    expect(await searchGooglePlaceDetailed('\u200b', '\ufeff')).toEqual({ place: null });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(
      jsonResponse({
        places: [{ id: 'p1', displayName: { text: '\u200b\ufeff' } }],
      }),
    );
    const { place } = await searchGooglePlaceDetailed('Ａｃｍｅ', '');
    expect(place?.displayName).toBe('Acme');
  });
});
