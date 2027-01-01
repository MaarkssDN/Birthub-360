import { describe, expect, it, vi } from 'vitest';
import { SvixClient } from '../svixClient.js';

function clientWith(fetchFn: ReturnType<typeof vi.fn>) {
  return new SvixClient({
    baseUrl: 'http://127.0.0.1:8071',
    authToken: 'jwt-sintetico',
    fetchFn: fetchFn as unknown as typeof fetch,
  });
}

describe('rotação de segredo e paginação de mensagens', () => {
  it('rotate-secret chama a rota do endpoint da própria organização', async () => {
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    await clientWith(fetchFn).rotateEndpointSecret('org-a', 'ep-1');
    expect(String(fetchFn.mock.calls[0][0])).toContain(
      '/api/v1/app/bh360-org-org-a/endpoint/ep-1/secret/rotate',
    );
    expect(fetchFn.mock.calls[0][1].method).toBe('POST');
  });

  it('listAllMessages percorre páginas pelo iterator até done', async () => {
    const pages = [
      { data: [{ id: 'm1' }], iterator: 'cur-2', done: false },
      { data: [{ id: 'm2' }], iterator: null, done: true },
    ];
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify(pages.shift()), { status: 200 }),
    );
    const all = await clientWith(fetchFn).listAllMessages('org-a');
    expect(all.map((m) => m.id)).toEqual(['m1', 'm2']);
    expect(String(fetchFn.mock.calls[1][0])).toContain('iterator=cur-2');
  });

  it('listAllMessages respeita o teto de páginas', async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: [{ id: 'm' }], iterator: 'next', done: false }),
          { status: 200 },
        ),
    );
    const all = await clientWith(fetchFn).listAllMessages('org-a', 3);
    expect(all).toHaveLength(3);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });
});
