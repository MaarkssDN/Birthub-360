import { describe, expect, it, vi } from 'vitest';
import { SvixClient } from '../svixClient.js';

describe('atualização de endpoint e tentativas', () => {
  it('updateEndpoint faz PATCH no endpoint da própria organização', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    const client = new SvixClient({
      baseUrl: 'http://127.0.0.1:8071',
      authToken: 'jwt-sintetico',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.updateEndpoint('org-a', 'ep-1', {
      url: 'https://cliente.example.com/hook',
      filterTypes: ['deal.won'],
    });
    expect(String(fetchFn.mock.calls[0][0])).toContain(
      '/api/v1/app/bh360-org-org-a/endpoint/ep-1',
    );
    expect(fetchFn.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(String(fetchFn.mock.calls[0][1].body))).toEqual({
      url: 'https://cliente.example.com/hook',
      filterTypes: ['deal.won'],
    });
  });
});
