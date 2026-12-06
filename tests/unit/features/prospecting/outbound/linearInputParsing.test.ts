import { beforeEach, describe, expect, it, vi } from 'vitest';
import { searchPlaces } from '@/features/prospecting/outbound/server/search/providers/googlePlaces.provider.js';
import { findLeads } from '@/features/prospecting/outbound/server/services/leadSearch.service.js';
import { isValidEmailFormat } from '@/features/prospecting/outbound/server/validators.js';

vi.mock('@/features/prospecting/outbound/server/search/providers/googlePlaces.provider.js', () => ({
  searchPlaces: vi.fn(),
}));

describe('legacy prospect query normalization', () => {
  const places = vi.mocked(searchPlaces);
  beforeEach(() => {
    places.mockReset();
    places.mockResolvedValue({ status: 'ok', data: [], source: 'google_places', latencyMs: 0 });
  });

  it.each([
    ['  Logística (filial) com 25 colaboradores Ribeirão Preto ', 'Logística Ribeirão Preto'],
    ['Saúde (sede) (filial) COM 20 COLABORADORES Recife', 'Saúde Recife'],
    ['Comércio (rascunho', 'Comércio (rascunho'],
    ['Logística (filial\ncentral) SP', 'Logística (filial central) SP'],
    ['Logística com\n25 colaboradores SP', 'Logística SP'],
    ['Logística com 25\ncolaboradores SP', 'Logística com 25 colaboradores SP'],
    ['Logística com 25\nHistória com 20 colaboradores SP', 'Logística com 25 História SP'],
    [
      'Logística com perfil comercial sem faixa informada',
      'Logística com perfil comercial sem faixa informada',
    ],
  ])('routes normal commercial wording to the mocked provider', async (query, expected) => {
    await expect(findLeads({ query, limit: 2 })).resolves.toEqual([]);
    expect(places).toHaveBeenCalledExactlyOnceWith(expected, 2, undefined);
  });
});

describe('legacy lead email format', () => {
  it.each(['a@b.c', 'contato+comercial@subsidiaria.example.invalid', 'équipe@exemplo.invalid'])(
    'keeps accepted ordinary email %s',
    (email) => expect(isValidEmailFormat(email)).toBe(true),
  );

  it.each([
    '',
    '@example.invalid',
    'contato@example',
    'contato@.invalid',
    'contato@example.',
    'a@b@example.invalid',
    'a b@example.invalid',
    'a@b.invalid\n',
  ])('rejects incomplete or structurally invalid input %j', (email) => {
    expect(isValidEmailFormat(email)).toBe(false);
  });
});
