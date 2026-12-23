import { describe, expect, it } from 'vitest';
import { scrubSentryEvent } from '../../../../src/lib/monitoring/sentry.js';

/**
 * PEND-186 (Agente 88): beforeSend do Sentry não pode vazar credenciais/PII —
 * headers de auth, cookies, IP/email do usuário e URLs com query params sensíveis.
 */
describe('scrubSentryEvent (PEND-186)', () => {
  it('remove headers de autenticação e cookies do request', () => {
    const event = {
      request: {
        url: 'https://app.birthhub360.com.br/api/x',
        headers: {
          Authorization: 'Bearer abc.def.ghi',
          Cookie: 'session=xyz',
          'X-Api-Key': 'key-123',
          'Content-Type': 'application/json',
        },
        cookies: { session: 'xyz' },
      },
    };

    scrubSentryEvent(event);

    expect(event.request.headers.Authorization).toBeUndefined();
    expect(event.request.headers.Cookie).toBeUndefined();
    expect(event.request.headers['X-Api-Key']).toBeUndefined();
    expect(event.request.headers['Content-Type']).toBe('application/json');
    expect(event.request.cookies).toBeUndefined();
  });

  it('redige query params sensíveis e JWT na URL do request e em breadcrumbs', () => {
    const jwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig'].join('.');
    const event = {
      request: {
        url: `https://app.birthhub360.com.br/crm?tab=leads&token=leaked-secret&view=kanban&next=${jwt}`,
        query_string: 'tab=leads&access_token=tok-999',
      },
      breadcrumbs: [
        {
          category: 'navigation',
          data: { to: '/crm?refresh_token=rt-123&ok=1' },
        },
      ],
    };

    scrubSentryEvent(event);

    const url = event.request.url as string;
    expect(url).not.toContain('leaked-secret');
    expect(url).not.toContain(jwt);
    expect(url).toContain('app.birthhub360.com.br');
    expect(event.request.query_string as string).not.toContain('tok-999');
    const to = (event.breadcrumbs[0].data as { to: string }).to;
    expect(to).not.toContain('rt-123');
    expect(to).toContain('ok=1');
  });

  it('remove IP e email do user e mascara CPF em strings', () => {
    const event = {
      user: { id: 'u1', ip_address: '10.0.0.1', email: 'user@x.com' },
      request: { url: 'https://app.x/crm?doc=123.456.789-09' },
    };

    scrubSentryEvent(event);

    expect(event.user.ip_address).toBeUndefined();
    expect(event.user.email).toBeUndefined();
    expect(event.user.id).toBe('u1');
    expect(event.request.url as string).not.toContain('123.456.789-09');
  });

  it('redige telefone/CNPJ/nome de lead em message, exception, extra e user.name', () => {
    const event = {
      message: 'falha leadName=MariaSilva tel (11) 98765-4321 cnpj 12.345.678/0001-90',
      exception: { values: [{ value: 'erro 11 98765-4321 leadName=Joao' }] },
      extra: { phone: '(11) 98765-4321', cnpj: '12.345.678/0001-90', nested: { lead: 'leadName=Ana' }, count: 3 },
      user: { id: 'maria@x.com', name: 'Maria Silva', username: 'maria' },
      breadcrumbs: [{ message: 'ligou (11) 98765-4321', data: {} }],
    };

    scrubSentryEvent(event);

    const serialized = JSON.stringify(event);
    expect(serialized).not.toContain('98765-4321');
    expect(serialized).not.toContain('12.345.678/0001-90');
    expect(serialized).not.toContain('MariaSilva');
    expect(serialized).not.toContain('Maria Silva');
    expect(serialized).not.toContain('maria@x.com');
    expect(event.extra.count).toBe(3);
  });
});
