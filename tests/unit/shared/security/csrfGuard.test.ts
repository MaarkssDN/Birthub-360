import type { NextFunction, Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv: Record<string, string | undefined> = {
  NODE_ENV: 'production',
  PUBLIC_BASE_URL: 'https://app.exemplo.com',
  ALLOWED_ORIGINS: 'https://app.exemplo.com, https://outro.exemplo.com',
};
vi.mock('../../../../src/config/env.js', () => ({
  env: new Proxy({}, { get: (_t, key: string) => mockEnv[key] }),
}));

const { csrfGuard } = await import('../../../../src/shared/security/csrfGuard.js');

function run(req: {
  method?: unknown;
  url?: unknown;
  headers?: unknown;
}): { next: ReturnType<typeof vi.fn>; status: ReturnType<typeof vi.fn> } {
  const status = vi.fn();
  const res = { status, json: vi.fn() };
  status.mockReturnValue(res);
  const next = vi.fn();
  csrfGuard(
    {
      method: 'method' in req ? req.method : 'POST',
      originalUrl: 'url' in req ? req.url : '/api/leads',
      headers: 'headers' in req ? req.headers : {},
    } as unknown as Request,
    res as unknown as Response,
    next as unknown as NextFunction,
  );
  return { next, status };
}

beforeEach(() => {
  mockEnv.NODE_ENV = 'production';
});

describe('csrfGuard', () => {
  it('não interfere em métodos seguros', () => {
    expect(run({ method: 'GET' }).next).toHaveBeenCalledOnce();
  });

  it('bloqueia mutação com cookie e sem Origin/Referer', () => {
    const { next, status } = run({ headers: { cookie: 'session=abc' } });
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
  });

  it('bloqueia Origin de terceiro', () => {
    const { next, status } = run({
      headers: { cookie: 'session=abc', origin: 'https://evil.example' },
    });
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
  });

  it('bloqueia Referer de terceiro mesmo com Origin válida', () => {
    const { status } = run({
      headers: {
        cookie: 'session=abc',
        origin: 'https://app.exemplo.com',
        referer: 'https://evil.example/page',
      },
    });
    expect(status).toHaveBeenCalledWith(403);
  });

  it('bloqueia Referer malformado', () => {
    expect(run({ headers: { referer: 'nao-e-url' } }).status).toHaveBeenCalledWith(403);
  });

  it('aceita Origin da própria aplicação e de ALLOWED_ORIGINS', () => {
    expect(
      run({ headers: { cookie: 's=1', origin: 'https://app.exemplo.com' } }).next,
    ).toHaveBeenCalledOnce();
    expect(
      run({ headers: { cookie: 's=1', origin: 'https://outro.exemplo.com' } }).next,
    ).toHaveBeenCalledOnce();
  });

  it('Bearer sem cookie passa; Bearer COM cookie continua validado', () => {
    expect(run({ headers: { authorization: 'Bearer tok' } }).next).toHaveBeenCalledOnce();
    const both = run({ headers: { authorization: 'Bearer tok', cookie: 's=1' } });
    expect(both.next).not.toHaveBeenCalled();
    expect(both.status).toHaveBeenCalledWith(403);
  });

  it('libera só os caminhos exatos de webhook', () => {
    expect(run({ url: '/api/integrations/birth-voice/webhook' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/webhooks/voice-result' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/integrations/stripe/webhook/conn-1' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/integrations/bitrix/webhook/conn-1' }).next).toHaveBeenCalledOnce();
  });

  it('NÃO libera rota que apenas contém "webhooks" no caminho', () => {
    const { next, status } = run({ url: '/api/leads/webhooks/../export', headers: { cookie: 's=1' } });
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
  });

  it('localhost só é aceito fora de produção', () => {
    const headers = { cookie: 's=1', origin: 'http://localhost:5173' };
    expect(run({ headers }).status).toHaveBeenCalledWith(403);
    mockEnv.NODE_ENV = 'development';
    expect(run({ headers }).next).toHaveBeenCalledOnce();
  });

  // FIX-AUTH-50: ramos que a suíte original não exercitava — métodos
  // seguros além do GET, mutações além do POST, Referer válido sozinho,
  // variantes do esquema Bearer, bordas dos caminhos de webhook e as
  // faixas privadas de dev.
  it('HEAD/OPTIONS passam sem cabeçalhos; PUT/PATCH/DELETE sem Origin/Referer bloqueiam', () => {
    expect(run({ method: 'HEAD' }).next).toHaveBeenCalledOnce();
    expect(run({ method: 'OPTIONS' }).next).toHaveBeenCalledOnce();
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const { next, status } = run({ method, headers: { cookie: 's=1' } });
      expect(next, method).not.toHaveBeenCalled();
      expect(status, method).toHaveBeenCalledWith(403);
    }
  });

  it('Referer válido sozinho (com caminho/query) passa; Origin "null" bloqueia', () => {
    expect(
      run({ headers: { cookie: 's=1', referer: 'https://app.exemplo.com/login?next=/app' } })
        .next,
    ).toHaveBeenCalledOnce();
    const opaque = run({ headers: { cookie: 's=1', origin: 'null' } });
    expect(opaque.next).not.toHaveBeenCalled();
    expect(opaque.status).toHaveBeenCalledWith(403);
  });

  it('esquema Bearer é case-insensitive, mas sem espaço/token ou outro esquema não dispensa', () => {
    expect(run({ headers: { authorization: 'bearer tok' } }).next).toHaveBeenCalledOnce();
    for (const authorization of ['Bearer', 'Bearertok', 'Basic abc']) {
      const { next, status } = run({ headers: { authorization } });
      expect(next, authorization).not.toHaveBeenCalled();
      expect(status, authorization).toHaveBeenCalledWith(403);
    }
    // Bearer + cookie + Origin válida segue o caminho normal e passa.
    expect(
      run({
        headers: {
          authorization: 'Bearer tok',
          cookie: 's=1',
          origin: 'https://app.exemplo.com',
        },
      }).next,
    ).toHaveBeenCalledOnce();
  });

  it('webhook aceita query e subcaminho previsto, mas exige o segmento do conector', () => {
    expect(run({ url: '/api/webhooks/email?tenant=1' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/integrations/3cx/webhook/call-ended' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/webhooks/signature/abc' }).next).toHaveBeenCalledOnce();
    expect(run({ url: '/api/integrations/chatwoot/webhook/' }).next).toHaveBeenCalledOnce();
    for (const url of [
      '/api/integrations/stripe/webhook',
      '/api/integrations/stripe/webhook/conn-1/extra',
      '/api/integrations/bitrix/webhook/',
      '/api/integrations/birth-voice/webhook/extra',
      '/api/webhooks/desconhecido',
    ]) {
      const { next, status } = run({ url, headers: { cookie: 's=1' } });
      expect(next, url).not.toHaveBeenCalled();
      expect(status, url).toHaveBeenCalledWith(403);
    }
  });

  it('fora de produção aceita só loopback e faixas privadas, não IP público nem sufixo local', () => {
    mockEnv.NODE_ENV = 'development';
    for (const origin of [
      'http://127.0.0.1:5173',
      'http://192.168.1.10:5173',
      'http://10.0.0.5',
      'http://172.16.0.1:3000',
      'http://172.31.255.1',
    ]) {
      expect(run({ headers: { cookie: 's=1', origin } }).next, origin).toHaveBeenCalledOnce();
    }
    for (const origin of [
      'http://172.32.0.1',
      'http://8.8.8.8',
      'http://localhost.evil.example',
      'http://foo.localhost:5173',
    ]) {
      const { next, status } = run({ headers: { cookie: 's=1', origin } });
      expect(next, origin).not.toHaveBeenCalled();
      expect(status, origin).toHaveBeenCalledWith(403);
    }
    // A mesma faixa privada em produção continua bloqueada.
    mockEnv.NODE_ENV = 'production';
    expect(
      run({ headers: { cookie: 's=1', origin: 'http://192.168.1.10:5173' } }).status,
    ).toHaveBeenCalledWith(403);
  });

  // FIX-AUTH-100: contexto malformado (mount sem o Express canônico)
  // lançava TypeError em vez de negar 403 fail-closed — headers
  // ausentes/não-objeto, originalUrl não-string, authorization em array
  // (header repetido) e Origin/Referer fora da forma string (array com
  // origem válida era coagido por new URL e passava).
  it('contexto malformado nega 403 sem lançar nem liberar', () => {
    for (const req of [
      { headers: undefined },
      { headers: null },
      { headers: 'cookie=s=1' },
      { headers: ['cookie=s=1'] },
      { url: undefined, headers: { cookie: 's=1' } },
      { url: 42, headers: { cookie: 's=1' } },
      { url: ['/api/webhooks/email'], headers: { cookie: 's=1' } },
      { headers: { authorization: ['Bearer tok'] } },
      { headers: { cookie: 's=1', origin: ['https://app.exemplo.com'] } },
      { headers: { cookie: 's=1', referer: ['https://app.exemplo.com/login'] } },
      { headers: { cookie: ['s=1'], authorization: 'Bearer tok' } },
    ]) {
      const { next, status } = run(req);
      expect(next, JSON.stringify(req)).not.toHaveBeenCalled();
      expect(status, JSON.stringify(req)).toHaveBeenCalledWith(403);
    }
  });
});
