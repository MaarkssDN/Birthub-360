import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { searchNominatimCandidates, searchNominatimPlace } from '../nominatim.service.js';
import { resetProviderCacheForTests } from '../providerCache.js';
import { getYoutubeVideoInfo } from '../youtube.service.js';

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

// FIX-PROSPECCAO-65 — Base A sintética: nenhum dado real, rede mockada.
describe('YouTube/Nominatim — entrada e resposta em variante fullwidth/invisível', () => {
  beforeEach(async () => {
    await resetProviderCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('URL do YouTube colada em variante consulta a forma limpa e devolve metadados limpos', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        title: 'Ｂｉｒｔｈ Hub 360 — demo',
        author_name: 'Ｃａｎａｌ Exemplo',
        author_url: 'https://www.youtube.com/@ｃａｎａｌ',
        thumbnail_url: 'https://i.ytimg.com/vi/ａｂｃ/hq.jpg',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getYoutubeVideoInfo('ｈｔｔｐｓ://www.youtube.com/watch?v=ａｂｃ\u200b');

    const [url] = fetchMock.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('url')).toBe(
      'https://www.youtube.com/watch?v=abc',
    );
    expect(result).toEqual({
      info: {
        title: 'Birth Hub 360 — demo',
        authorName: 'Canal Exemplo',
        authorUrl: 'https://www.youtube.com/@canal',
        thumbnailUrl: 'https://i.ytimg.com/vi/abc/hq.jpg',
        videoUrl: 'https://www.youtube.com/watch?v=abc',
      },
    });
  });

  it('URL só-invisível vale ausente e título só-invisível não vira vídeo fantasma', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse(200, { title: '\u200b\ufeff', author_name: 'Canal' }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getYoutubeVideoInfo('\u200b')).resolves.toEqual({ info: null });
    expect(fetchMock).not.toHaveBeenCalled();

    const result = await getYoutubeVideoInfo('https://youtu.be/abc');
    expect(result.info).toBeNull();
    expect(result.error).toContain('sem título');
  });

  it('query do Nominatim em variante consulta a forma limpa e candidatos voltam limpos sem duplicar', async () => {
    const place = {
      osm_type: 'node',
      osm_id: 1,
      display_name: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａ Exemplo, São\u200b Paulo, Brasil',
      namedetails: { name: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａ Exemplo' },
      address: { city: 'São\u200b Paulo', state: 'ＳＰ' },
      extratags: { phone: '＋５５ 11 3000-0000', website: 'https://ｅｘｅｍｐｌｏ.com.br' },
    };
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, [
        place,
        {
          ...place,
          display_name: 'Transportadora Exemplo, São Paulo, Brasil',
          namedetails: { name: 'Transportadora Exemplo' },
          address: { city: 'São Paulo', state: 'SP' },
          extratags: { phone: '+55 11 3000-0000', website: 'https://exemplo.com.br' },
        },
        { osm_type: 'node', osm_id: 2, display_name: '\u200b', namedetails: { name: '\u200b' } },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchNominatimCandidates(
      'ｔｒａｎｓｐｏｒｔａｄｏｒａ São\u200b Paulo',
      10,
    );

    const [url] = fetchMock.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('q')).toBe('transportadora São Paulo');
    expect(result).toEqual([
      expect.objectContaining({
        tradeName: 'Transportadora Exemplo',
        address: 'Transportadora Exemplo, São Paulo, Brasil',
        city: 'São Paulo',
        state: 'SP',
        phone: '+55 11 3000-0000',
        website: 'https://exemplo.com.br',
      }),
    ]);
  });

  it('query/nome só-invisível vale ausente sem rede e place em variante volta limpo', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, [
        {
          osm_type: 'ｗａｙ',
          osm_id: 456,
          display_name: 'Ｅｍｐｒｅｓａ Atlas, São Paulo, Brasil',
          namedetails: { name: 'Ｅｍｐｒｅｓａ Atlas' },
          extratags: { website: '\u200b', phone: '＋５５ 11 3000-0000' },
        },
      ]),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchNominatimCandidates('\u200b', 5)).resolves.toEqual([]);
    await expect(searchNominatimPlace('\u200b', '\ufeff')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const result = await searchNominatimPlace('Ｅｍｐｒｅｓａ Atlas', 'São\u200b Paulo');
    const [url] = fetchMock.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('q')).toBe('Empresa Atlas São Paulo');
    expect(result).toEqual({
      id: 'osm:way:456',
      displayName: 'Empresa Atlas',
      formattedAddress: 'Empresa Atlas, São Paulo, Brasil',
      nationalPhoneNumber: '+55 11 3000-0000',
      websiteUri: undefined,
    });
  });
});
