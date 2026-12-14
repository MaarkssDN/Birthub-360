import { describe, expect, it, vi } from 'vitest';
import { SvixClient } from '../svixClient.js';

describe('reativação de endpoint', () => {
  it('enableEndpoint faz PATCH disabled=false na própria organização', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    const client = new SvixClient({
      baseUrl: 'http://127.0.0.1:8071',
      authToken: 'jwt-sintetico',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.enableEndpoint('org-a', 'ep-1');
    expect(String(fetchFn.mock.calls[0][0])).toContain(
      '/api/v1/app/bh360-org-org-a/endpoint/ep-1',
    );
    expect(fetchFn.mock.calls[0][1].method).toBe('PATCH');
    expect(JSON.parse(String(fetchFn.mock.calls[0][1].body))).toEqual({
      disabled: false,
    });
  });
});
