/**
 * Cobertura do PR #549: services/bitrix.ts (57/61 linhas descobertas).
 * Exercita checkBitrixDuplicate (incluindo a validação SSRF adicionada nesta PR),
 * fetchWithRetry (retry só em 5xx/429/rede, nunca em 4xx) e
 * generateExportIdempotencyKey/resolveBitrixWebhookForCompany.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  checkBitrixDuplicate,
  fetchWithRetry,
  generateExportIdempotencyKey,
  resolveBitrixWebhookForCompany,
} from '@/features/prospecting/outbound/server/services/bitrix';

const SAFE_WEBHOOK = 'https://empresa.bitrix24.com/rest/1/TOKEN/';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const originalFetch = global.fetch;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  global.fetch = originalFetch;
  delete process.env.BITRIX_BIRTHHUB360_WEBHOOK;
});

describe('resolveBitrixWebhookForCompany', () => {
  it('devolve o webhook configurado sem barra final', () => {
    process.env.BITRIX_BIRTHHUB360_WEBHOOK = 'https://x.bitrix24.com/rest/1/T/';
    expect(resolveBitrixWebhookForCompany('atlas')).toBe('https://x.bitrix24.com/rest/1/T');
    expect(resolveBitrixWebhookForCompany('outra')).toBe('https://x.bitrix24.com/rest/1/T');
    expect(resolveBitrixWebhookForCompany(undefined)).toBe('https://x.bitrix24.com/rest/1/T');
  });

  it('devolve string vazia quando não configurado', () => {
    expect(resolveBitrixWebhookForCompany('atlas')).toBe('');
  });
});

describe('generateExportIdempotencyKey', () => {
  it('é determinística e sensível a lead/webhook', () => {
    const a = generateExportIdempotencyKey('lead-1', 'https://x.bitrix24.com/rest/1/T/');
    const b = generateExportIdempotencyKey('lead-1', 'https://x.bitrix24.com/rest/1/T');
    const c = generateExportIdempotencyKey('lead-2', 'https://x.bitrix24.com/rest/1/T/');
    const d = generateExportIdempotencyKey('lead-1', 'https://y.bitrix24.com/rest/1/T/');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).not.toBe(d);
    expect(a).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('fetchWithRetry', () => {
  it('rejeita URL insegura (SSRF) antes de qualquer fetch', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    for (const bad of [
      'http://exemplo.com/hook',
      'https://localhost/hook',
      'https://127.0.0.1/hook',
      'https://169.254.169.254/latest',
      'https://10.0.0.5/hook',
      'https://192.168.1.1/hook',
      'https://[::1]/hook',
      'url-invalida',
      '',
    ]) {
      await expect(fetchWithRetry(bad, {})).rejects.toThrow(/segurança|inválida|malformada/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retorna na primeira tentativa quando a resposta não é retryable', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ ok: true }, 200));
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await fetchWithRetry(`${SAFE_WEBHOOK}crm.lead.add.json`, {}, { baseDelayMs: 1 });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retorna 4xx sem retry (payload inválido não vira válido)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ error: 'bad' }, 400));
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await fetchWithRetry(`${SAFE_WEBHOOK}x.json`, {}, { attempts: 3, baseDelayMs: 1 });
    expect(res.status).toBe(400);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retenta em 5xx e retorna o sucesso posterior', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, 500))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, 200));
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await fetchWithRetry(`${SAFE_WEBHOOK}x.json`, {}, { attempts: 3, baseDelayMs: 1 });
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retenta em 429 e esgota tentativas retornando o último status', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, 429));
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await fetchWithRetry(`${SAFE_WEBHOOK}x.json`, {}, { attempts: 2, baseDelayMs: 1 });
    expect(res.status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('erro de rede: retenta e lança na última tentativa', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    global.fetch = fetchMock as unknown as typeof fetch;
    await expect(
      fetchWithRetry(`${SAFE_WEBHOOK}x.json`, {}, { attempts: 2, baseDelayMs: 1 }),
    ).rejects.toThrow('ECONNRESET');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('checkBitrixDuplicate', () => {
  it('unchecked quando webhook vazio', async () => {
    const res = await checkBitrixDuplicate('', { email: 'a@b.com' });
    expect(res.status).toBe('unchecked');
    expect(res.matches.leadIds).toEqual([]);
  });

  it('unchecked quando webhook falha na política SSRF', async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    const res = await checkBitrixDuplicate('https://169.254.169.254/hook', { email: 'a@b.com' });
    expect(res.status).toBe('unchecked');
    expect(res.detail).toContain('rejeitado por segurança');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('existing_client quando encontra COMPANY/CONTACT', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        result: { LEAD: [], CONTACT: [55], COMPANY: [77] },
      }),
    ) as unknown as typeof fetch;
    const res = await checkBitrixDuplicate(SAFE_WEBHOOK, { email: 'a@b.com', phone: '11999990000' });
    expect(res.status).toBe('existing_client');
    expect(res.matches.companyIds).toEqual([77]);
    expect(res.matches.contactIds).toEqual([55]);
  });

  it('existing_lead quando só encontra LEAD', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ result: { LEAD: [10, 11], CONTACT: [], COMPANY: [] } }),
    ) as unknown as typeof fetch;
    const res = await checkBitrixDuplicate(SAFE_WEBHOOK, { email: 'a@b.com' });
    expect(res.status).toBe('existing_lead');
    expect(res.matches.leadIds).toEqual([10, 11]);
  });

  it('new quando Bitrix responde sem matches', async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ result: { LEAD: [], CONTACT: [], COMPANY: [] } }),
    ) as unknown as typeof fetch;
    const res = await checkBitrixDuplicate(SAFE_WEBHOOK, { email: 'a@b.com' });
    expect(res.status).toBe('new');
  });

  it('unchecked quando Bitrix retorna erro ou fica indisponível', async () => {
    global.fetch = vi.fn().mockResolvedValue(jsonResponse({ error: 'QUERY_LIMIT' }, 200));
    let res = await checkBitrixDuplicate(SAFE_WEBHOOK, { email: 'a@b.com' });
    expect(res.status).toBe('unchecked');

    global.fetch = vi.fn().mockRejectedValue(new Error('timeout'));
    res = await checkBitrixDuplicate(SAFE_WEBHOOK, { phone: '11999990000' });
    expect(res.status).toBe('unchecked');
    expect(res.detail).toContain('Não foi possível consultar');
  });

  it('unchecked quando a resposta HTTP não é ok', async () => {
    global.fetch = vi.fn().mockResolvedValue(new Response('nope', { status: 500 }));
    const res = await checkBitrixDuplicate(SAFE_WEBHOOK, { email: 'a@b.com' });
    expect(res.status).toBe('unchecked');
  });
});
