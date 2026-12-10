import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractCnpjCandidatesByName } from '@/features/prospecting/services/cnpj.util.js';
import { fetchWithTimeout } from '@/lib/http.js';
import { logger } from '@/lib/logger.js';

vi.mock('@/lib/http.js', () => ({ fetchWithTimeout: vi.fn() }));
vi.mock('@/lib/logger.js', () => ({ logger: { warn: vi.fn() } }));
const fetchMock = vi.mocked(fetchWithTimeout);
const fixtureCompany = 'Empresa Fictícia & Cia';

describe('extractCnpjCandidatesByName', () => {
  beforeEach(() => vi.resetAllMocks());

  it('does not run discovery without a name', async () => {
    await expect(extractCnpjCandidatesByName('')).resolves.toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('uses the configured search host and returns all distinct checksum-valid candidate matches', async () => {
    // Synthetic checksum fixtures only, with no accompanying company data.
    const first = '99.999.999/9999-62';
    const second = '99.999.999/9998-81';
    fetchMock.mockResolvedValueOnce(
      new Response([first, first, '00.000.000/0000-00', second].join(' ')),
    );
    await expect(extractCnpjCandidatesByName(fixtureCompany)).resolves.toEqual([first, second]);
    const [destination, options, timeout, hosts] = fetchMock.mock.calls[0];
    const url = new URL(String(destination));
    expect(url.protocol).toBe('https:');
    expect(url.hostname).toBe('html.duckduckgo.com');
    expect(url.searchParams.get('q')).toBe(fixtureCompany + ' cnpj');
    expect(hosts).toEqual([url.hostname]);
    expect(timeout).toBe(6000);
    expect(options?.headers).toEqual({ 'User-Agent': expect.any(String) });
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('returns no candidates on provider rejection and records the HTTP status', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(extractCnpjCandidatesByName(fixtureCompany)).resolves.toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      { status: 503, companyName: fixtureCompany },
      expect.any(String),
    );
  });

  it('returns no candidates when the request fails and records the exception', async () => {
    const err = new Error('falha sintética');
    fetchMock.mockRejectedValueOnce(err);
    await expect(extractCnpjCandidatesByName(fixtureCompany)).resolves.toEqual([]);
    expect(logger.warn).toHaveBeenCalledWith(
      { err, companyName: fixtureCompany },
      expect.any(String),
    );
  });
});
