import { afterEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../mocks/server';
import {
  searchCompanyNews,
  searchSearXNG,
} from '../../../../../src/features/prospecting/services/news.service';

afterEach(() => {
  vi.restoreAllMocks();
  server.resetHandlers();
  delete process.env.SEARXNG_URL;
});

describe('FIX-PROSPECCAO-51 — notícia copiada fullwidth/invisível casa a forma limpa', () => {
  it('nome em variante busca limpo; artigo em variante sai limpo, duplicado uma vez só, só-invisível fora', async () => {
    let seenQuery = '';
    server.use(
      http.get('https://api.gdeltproject.org/api/v2/doc/doc', ({ request }) => {
        seenQuery = new URL(request.url).searchParams.get('query') || '';
        return HttpResponse.json({
          articles: [
            {
              title: 'Ｔｒａｎｓｐｏｒｔａｄｏｒａ\u200b Exemplo expande frota',
              url: 'ｈｔｔｐｓ：／／ｎｏｔｉｃｉａｓ．ｅｘａｍｐｌｅ．ｃｏｍ／ｆｒｏｔａ',
              domain: 'ＮＯＴＩＣＩＡＳ．ＥＸＡＭＰＬＥ．ＣＯＭ\ufeff',
              seendate: '２０２６０１１５Ｔ１２００００Ｚ',
            },
            // mesmo artigo na forma limpa — não duplica a menção
            {
              title: 'Transportadora Exemplo expande frota',
              url: 'https://noticias.example.com/frota',
              domain: 'noticias.example.com',
              seendate: '20260115T120000Z',
            },
            // título só-invisível é fantasma, não menção
            {
              title: '\u200b\ufeff',
              url: 'https://noticias.example.com/fantasma',
              domain: 'noticias.example.com',
              seendate: '20260114T120000Z',
            },
          ],
        });
      }),
    );

    const result = await searchCompanyNews('Ｔｒａｎｓｐｏｒｔａｄｏｒａ\u200b Exemplo');

    expect(seenQuery).toContain('"Transportadora Exemplo"');
    expect(result).toEqual([
      {
        title: 'Transportadora Exemplo expande frota',
        url: 'https://noticias.example.com/frota',
        domain: 'noticias.example.com',
        seenAt: '20260115T120000Z',
      },
    ]);
  });

  it('nome só-invisível/curto após limpar não busca fantasma', async () => {
    let calls = 0;
    server.use(
      http.get('https://api.gdeltproject.org/api/v2/doc/doc', () => {
        calls += 1;
        return HttpResponse.json({ articles: [] });
      }),
    );

    await expect(searchCompanyNews('\u200b\ufeff\u00ad')).resolves.toEqual([]);
    await expect(searchCompanyNews('Ａｂ\u200b')).resolves.toEqual([]);
    expect(calls).toBe(0);
  });

  it('SearXNG: env e consulta em variante casam a forma limpa; resultado duplicado uma vez só', async () => {
    process.env.SEARXNG_URL = 'ｈｔｔｐ：／／１２７．０．０．１：８０８０\u200b';
    let seenQ = '';
    server.use(
      http.get('http://127.0.0.1:8080/search', ({ request }) => {
        seenQ = new URL(request.url).searchParams.get('q') || '';
        return HttpResponse.json({
          results: [
            {
              title: 'Ｅｍｐｒｅｓａ\u200b Exemplo anuncia expansão',
              url: 'ｈｔｔｐｓ：／／ｎｏｔｉｃｉａｓ．ｅｘａｍｐｌｅ．ｃｏｍ／ｅｘｐａｎｓａｏ',
            },
            {
              title: 'Empresa Exemplo anuncia expansão',
              url: 'https://noticias.example.com/expansao',
            },
            { title: '\u200b', url: 'https://noticias.example.com/fantasma' },
          ],
        });
      }),
    );

    const result = await searchSearXNG('"Ｅｍｐｒｅｓａ\u200b Exemplo" notícias', 5);

    expect(seenQ).toBe('"Empresa Exemplo" notícias');
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      title: 'Empresa Exemplo anuncia expansão',
      url: 'https://noticias.example.com/expansao',
      domain: 'noticias.example.com',
    });
  });
});
