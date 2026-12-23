import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-PROSPECCAO-66: Hunter seguia cru nos dois lados (GitHub 64 e YouTube/Nominatim 65
// já limpavam). Domínio/nome colados em largura total ou com invisível consultavam
// fantasma gastando crédito billable; só-invisível passava no trim e gastava igual;
// resposta em variante devolvia contato fantasma ("Sem Nome") e duplicava nas grafias.

const getPaidProspectingKeyMock = vi.fn();
vi.mock('@/config/prospecting-integrations.js', () => ({
  getPaidProspectingKey: (...args: unknown[]) => getPaidProspectingKeyMock(...args),
}));

const fetchWithProviderRetryMock = vi.fn();
vi.mock('@/lib/enrichment/providerFetch.js', () => ({
  fetchWithProviderRetry: (...args: unknown[]) => fetchWithProviderRetryMock(...args),
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  findEmailViaHunter,
  findPeopleViaDomainSearch,
} from '@/features/prospecting/services/hunter.service';
import { resetProviderCacheForTests } from '@/features/prospecting/services/providerCache';
import { resetProviderRateLimitersForTests } from '@/features/prospecting/services/providerRateLimit';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

describe('hunter.service — artefato de cópia', () => {
  beforeEach(async () => {
    getPaidProspectingKeyMock.mockReturnValue('fake-hunter-key');
    fetchWithProviderRetryMock.mockReset();
    resetProviderRateLimitersForTests();
    await resetProviderCacheForTests();
  });

  it('domínio/nome em variante consultam a forma limpa e e-mail devolve limpo', async () => {
    fetchWithProviderRetryMock.mockResolvedValue(
      jsonResponse({ data: { email: 'ｊｏａｏ．ｓｉｌｖａ＠empresa.com.br', score: 92 } }),
    );

    const result = await findEmailViaHunter('ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ', 'João\u200b Silva');

    expect(result).toEqual({ email: 'joao.silva@empresa.com.br', score: 92 });
    const url = String(fetchWithProviderRetryMock.mock.calls[0][0]);
    const params = new URL(url).searchParams;
    expect(params.get('domain')).toBe('empresa.com.br');
    expect(params.get('first_name')).toBe('João');
    expect(params.get('last_name')).toBe('Silva');
  });

  it('domínio/nome só-invisível vale ausente, sem rede nem crédito', async () => {
    expect(await findEmailViaHunter('\u200b\ufeff', 'João Silva')).toEqual({ email: null });
    expect(await findEmailViaHunter('empresa.com.br', '\u200b \u2060')).toEqual({
      email: null,
    });
    expect(await findPeopleViaDomainSearch('\u200b')).toEqual({ contacts: [] });
    expect(fetchWithProviderRetryMock).not.toHaveBeenCalled();
  });

  it('e-mail só-invisível na resposta vale ausente, sem inventar contato', async () => {
    fetchWithProviderRetryMock.mockResolvedValue(
      jsonResponse({ data: { email: '\u200b\ufeff', score: 10 } }),
    );

    expect(await findEmailViaHunter('empresa.com.br', 'João Silva')).toEqual({
      email: null,
      score: 10,
    });
  });

  it('domain search: domínio em variante, contatos limpos, fantasma fora, sem duplicar', async () => {
    fetchWithProviderRetryMock.mockResolvedValue(
      jsonResponse({
        data: {
          emails: [
            {
              first_name: 'Ｊｏãｏ',
              last_name: 'Silva\u200b',
              position: 'Diretor\u200b de Logística',
              value: 'ｊｏａｏ．ｓｉｌｖａ＠empresa.com.br',
              phone_number: '＋５５ １１ ９９９９９－００００',
              linkedin: 'https://www.linkedin.com/in/ｊｏａｏｓｉｌｖａ',
            },
            // mesma pessoa na grafia limpa — conta uma vez
            {
              first_name: 'João',
              last_name: 'Silva',
              value: 'joao.silva@empresa.com.br',
            },
            // nome só-invisível — fantasma, fora (não vira "Sem Nome")
            { first_name: '\u200b', last_name: '\ufeff', value: 'fantasma@empresa.com.br' },
            // opcionais só-invisível viram null
            {
              first_name: 'Maria',
              last_name: 'Souza',
              position: '\u200b',
              value: 'maria@empresa.com.br',
              phone_number: '\ufeff',
              linkedin: '\u2060',
            },
          ],
        },
      }),
    );

    const result = await findPeopleViaDomainSearch('ｅｍｐｒｅｓａ．ｃｏｍ．ｂｒ');

    const url = String(fetchWithProviderRetryMock.mock.calls[0][0]);
    expect(new URL(url).searchParams.get('domain')).toBe('empresa.com.br');
    expect(result.contacts).toEqual([
      {
        name: 'João Silva',
        title: 'Diretor de Logística',
        email: 'joao.silva@empresa.com.br',
        phone: '+55 11 99999-0000',
        linkedin_url: 'https://www.linkedin.com/in/joaosilva',
      },
      {
        name: 'Maria Souza',
        title: null,
        email: 'maria@empresa.com.br',
        phone: null,
        linkedin_url: null,
      },
    ]);
  });
});
