import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getGithubOrganizationProfile, searchGithubOrganizations } from '../github.service.js';
import { resetProviderCacheForTests } from '../providerCache.js';
import { resetProviderRateLimitersForTests } from '../providerRateLimit.js';

function jsonResponse(status: number, body: unknown = {}): Response {
  return new Response(JSON.stringify(body), { status });
}

// FIX-PROSPECCAO-64 — Base A sintética: nenhum dado real, rede mockada.
describe('GitHub — query/login e resposta em variante fullwidth/invisível', () => {
  beforeEach(async () => {
    await resetProviderCacheForTests();
    resetProviderRateLimitersForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('busca colada em variante consulta a forma limpa e devolve orgs limpas sem duplicar', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        items: [
          {
            login: 'ｂｉｒｔｈhub360',
            html_url: 'https://github.com/ｂｉｒｔｈhub360',
            avatar_url: 'https://x/ａ.png',
          },
          {
            login: 'birthhub360',
            html_url: 'https://github.com/birthhub360',
            avatar_url: 'https://x/a.png',
          },
          { login: '\u200b', html_url: 'https://github.com/', avatar_url: '' },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchGithubOrganizations('ｂｉｒｔｈ\u200bhub360', 5);

    const [url] = fetchMock.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('q')).toBe('birthhub360 type:org');
    expect(result.organizations).toEqual([
      {
        login: 'birthhub360',
        htmlUrl: 'https://github.com/birthhub360',
        avatarUrl: 'https://x/a.png',
      },
    ]);
  });

  it('query/login só-invisível vale ausente e não gasta rede nem rate limit', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(searchGithubOrganizations('\u200b\ufeff')).resolves.toEqual({
      organizations: [],
    });
    await expect(getGithubOrganizationProfile('\u200b')).resolves.toEqual({ profile: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('login colado em variante consulta a forma limpa e o perfil volta limpo', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        login: 'ｂｉｒｔｈhub360',
        name: 'Ｂｉｒｔｈ Hub 360',
        description: '\u200b',
        blog: 'https://ｂｉｒｔｈhub360.com.br',
        location: 'São\u200b Paulo, BR',
        public_repos: 12,
        html_url: 'https://github.com/ｂｉｒｔｈhub360',
        avatar_url: 'https://x/ａ.png',
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getGithubOrganizationProfile('ｂｉｒｔｈ\u200bhub360');

    expect(String(fetchMock.mock.calls[0][0])).toBe('https://api.github.com/orgs/birthhub360');
    expect(result.profile).toEqual({
      login: 'birthhub360',
      name: 'Birth Hub 360',
      description: null,
      blog: 'https://birthhub360.com.br',
      location: 'São Paulo, BR',
      publicRepos: 12,
      htmlUrl: 'https://github.com/birthhub360',
      avatarUrl: 'https://x/a.png',
    });
  });

  it('entrada limpa segue idêntica', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(200, {
        items: [
          {
            login: 'birthhub360',
            html_url: 'https://github.com/birthhub360',
            avatar_url: 'https://x/a.png',
          },
        ],
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await searchGithubOrganizations('birthhub360', 5);

    const [url] = fetchMock.mock.calls[0];
    expect(new URL(String(url)).searchParams.get('q')).toBe('birthhub360 type:org');
    expect(result.organizations).toEqual([
      {
        login: 'birthhub360',
        htmlUrl: 'https://github.com/birthhub360',
        avatarUrl: 'https://x/a.png',
      },
    ]);
  });
});
