import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { validateRequest } from '../../../src/shared/middlewares/validateRequest.js';
import { sanitizeRequest, sanitizeValue } from '../../../src/shared/middlewares/sanitizeRequest.js';
import { TenantRateLimiter } from '../../../src/shared/middlewares/tenantRateLimiter.js';
import {
  __resetIdempotencyStoreForTests,
  idempotencyKeyMiddleware,
} from '../../../src/shared/middlewares/idempotencyKey.js';
import { requestContext } from '../../../src/lib/async-context.js';

describe('API Hardening & Defensive Middlewares (Fase 2.3)', () => {
  describe('validateRequest', () => {
    it('validates legacy single schema on req.body successfully', async () => {
      const schema = z.object({ title: z.string().min(3) });
      const middleware = validateRequest(schema);

      const req: any = { body: { title: 'Lead Qualificado' } };
      const res: any = {};
      const next = vi.fn();

      await middleware(req, res, next);
      expect(next).toHaveBeenCalledWith();
      expect(req.body.title).toBe('Lead Qualificado');
    });

    it('rejects invalid req.body and calls next with ZodError', async () => {
      const schema = z.object({ age: z.number().min(18) });
      const middleware = validateRequest(schema);

      const req: any = { body: { age: 15 } };
      const res: any = {};
      const next = vi.fn();

      await middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      const err = next.mock.calls[0][0];
      expect(err).toBeInstanceOf(z.ZodError);
    });

    it('validates multi-segment configuration (params, query, body)', async () => {
      const middleware = validateRequest({
        params: z.object({ id: z.string().uuid() }),
        query: z.object({ take: z.coerce.number().max(100) }),
        body: z.object({ name: z.string() }),
      });

      const req: any = {
        params: { id: '123e4567-e89b-12d3-a456-426614174000' },
        query: { take: '25' },
        body: { name: 'Acme Corp' },
      };
      const res: any = {};
      const next = vi.fn();

      await middleware(req, res, next);
      expect(next).toHaveBeenCalledWith();
      // query 'take' was coerced from string '25' to number 25
      expect(req.query.take).toBe(25);
      expect(req.params.id).toBe('123e4567-e89b-12d3-a456-426614174000');
    });
  });

  describe('sanitizeRequest', () => {
    it('strips dangerous __proto__ and prototype keys', () => {
      const payload = JSON.parse(
        '{"name":"test","__proto__":{"polluted":"yes"},"nested":{"constructor":"hack"}}',
      );
      const clean = sanitizeValue(payload);

      expect(clean).toEqual({ name: 'test', nested: {} });
      expect((Object.prototype as any).polluted).toBeUndefined();
    });

    it('materializa chaves normais como propriedades próprias e preserva arrays/aninhados', () => {
      const clean = sanitizeValue({ a: 1, list: [{ b: 'x\0y' }], nested: { c: null } });
      expect(clean).toEqual({ a: 1, list: [{ b: 'xy' }], nested: { c: null } });
    });

    it('drops forbidden keys at any depth (incl. arrays) without touching Object.prototype', () => {
      const clean = sanitizeValue(
        JSON.parse('{"list":[{"__proto__":{"x":1},"prototype":2,"ok":true}]}'),
      ) as any;
      expect(clean).toEqual({ list: [{ ok: true }] });
      expect(Object.getPrototypeOf(clean.list[0])).toBe(Object.prototype);
      expect(({} as any).x).toBeUndefined();
    });

    it('strips null-byte characters from string inputs', () => {
      const malicious = 'filename\0.jpg';
      const clean = sanitizeValue(malicious);
      expect(clean).toBe('filename.jpg');
    });

    it('sanitizes req.body, req.query and req.params in middleware', () => {
      const req: any = {
        body: { title: 'ValidTitle', __proto__: { admin: true } },
        query: { search: 'queryattack' },
        params: { id: 'clean-id' },
      };
      const res: any = {};
      const next = vi.fn();

      sanitizeRequest(req, res, next);
      expect(next).toHaveBeenCalledWith();
      expect(req.body.title).toBe('ValidTitle');
      expect(req.query.search).toBe('queryattack');
      expect(req.params.id).toBe('clean-id');
    });

    it.each([
      ['NUL em valor do body', { body: { a: 'x\0y' }, query: {}, url: '/api/x' }],
      ['NUL em chave do body', { body: JSON.parse('{"a\\u0000b":1}'), query: {}, url: '/api/x' }],
      ['surrogate solto em valor', { body: { a: ['ok', '\ud800'] }, query: {}, url: '/api/x' }],
      [
        'surrogate solto em chave aninhada',
        { body: { n: { ['\udc00k']: 1 } }, query: {}, url: '/api/x' },
      ],
      ['NUL na query', { body: {}, query: { action: '\0' }, url: '/api/x?action=%00' }],
      ['%00 no path param', { body: {}, query: {}, url: '/api/leads/%00' }],
    ])('rejeita com 400: %s', (_name, input) => {
      const req: any = { ...input, originalUrl: input.url, params: {} };
      const next = vi.fn();
      sanitizeRequest(req, {} as any, next);
      const err = next.mock.calls[0]?.[0];
      expect(err?.statusCode).toBe(400);
    });

    it('aceita texto válido (acentos, emoji = par surrogate válido, %20) e profundidade razoável', () => {
      const req: any = {
        body: { nome: 'João 😀', lista: [{ a: 'ç' }] },
        query: { q: 'a b' },
        params: {},
        originalUrl: '/api/leads/abc%20def?q=a%20b',
      };
      const next = vi.fn();
      sanitizeRequest(req, {} as any, next);
      expect(next).toHaveBeenCalledWith();
    });

    it('limita profundidade (aninhamento hostil → 400, sem estouro de pilha)', () => {
      let deep: any = {};
      const root = deep;
      for (let i = 0; i < 500; i += 1) deep = deep.n = {};
      const req: any = { body: root, query: {}, params: {}, originalUrl: '/api/x' };
      const next = vi.fn();
      sanitizeRequest(req, {} as any, next);
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
    });

    // FIX-AUTH-105: params varridos e originalUrl malformado nega 400 sem lançar
    it.each([
      ['NUL em valor de params', { params: { id: 'a\0b' }, originalUrl: '/api/leads/a' }],
      ['surrogate solto em params', { params: { id: '\ud800' }, originalUrl: '/api/leads/a' }],
      ['NUL em chave de params', { params: JSON.parse('{"a\\u0000b":"1"}'), originalUrl: '/api/x' }],
      ['originalUrl em array', { params: {}, originalUrl: ['/api/x'] }],
      ['originalUrl número', { params: {}, originalUrl: 42 }],
    ])('rejeita com 400: %s', (_name, input) => {
      const req: any = { body: {}, query: {}, ...input };
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
    });

    it('aceita params válido com acento/emoji', () => {
      const req: any = {
        body: {},
        query: {},
        params: { id: 'joão-😀' },
        originalUrl: '/api/leads/x',
      };
      const next = vi.fn();
      sanitizeRequest(req, {} as any, next);
      expect(next).toHaveBeenCalledWith();
      expect(req.params.id).toBe('joão-😀');
    });

    it('defaults req.body to {} when undefined (Express 5)', () => {
      const req: any = { body: undefined, query: {}, params: {} };
      sanitizeRequest(req, {} as any, vi.fn());
      expect(req.body).toEqual({});
    });

    it('sanitiza req.query in-place removendo chaves proibidas', () => {
      const query = JSON.parse('{"q":"ab","__proto__":{"p":1},"constructor":"x"}');
      const req: any = { body: {}, query, params: {} };
      sanitizeRequest(req, {} as any, vi.fn());
      expect(req.query).toBe(query);
      expect(Object.keys(req.query)).toEqual(['q']);
      expect(req.query.q).toBe('ab');
    });

    // FIX-AUTH-117: query congelada/não-configurável fazia o
    // Reflect.delete/define falhar em silêncio e a chave proibida
    // seguia para o handler com next() de sucesso; req congelado ou
    // setter que ignora a atribuição mantinha body/params sem
    // sanitizar (ou lançava fora do try). Divergência nega 400.
    it.each([
      [
        'query congelada com chave proibida',
        () => ({
          body: {},
          query: Object.freeze(JSON.parse('{"q":"ab","__proto__":{"p":1}}')),
          params: {},
        }),
      ],
      [
        'chave proibida não-configurável na query',
        () => {
          const query: any = { q: 'ab' };
          Object.defineProperty(query, '__proto__', {
            configurable: false,
            enumerable: true,
            value: { p: 1 },
          });
          return { body: {}, query, params: {} };
        },
      ],
      [
        'req congelado com body a sanitizar',
        () =>
          Object.freeze({
            body: JSON.parse('{"__proto__":{"p":1}}'),
            query: {},
            params: {},
          }),
      ],
      [
        'setter de body ignora a atribuição sanitizada',
        () => {
          const body = JSON.parse('{"__proto__":{"p":1}}');
          const req: any = { query: {}, params: {} };
          Object.defineProperty(req, 'body', { get: () => body, set: () => undefined });
          return req;
        },
      ],
      [
        'setter de params ignora a atribuição sanitizada',
        () => {
          const params = JSON.parse('{"__proto__":{"p":1}}');
          const req: any = { body: {}, query: {} };
          Object.defineProperty(req, 'params', { get: () => params, set: () => undefined });
          return req;
        },
      ],
    ])('rejeita com 400 sem lançar: %s', (_name, build) => {
      const req: any = build();
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next).toHaveBeenCalledTimes(1);
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect((Object.prototype as any).p).toBeUndefined();
    });

    // FIX-AUTH-118: a sanitização in-place da query só apagava e
    // conferia chaves enumeráveis (Object.keys) — chave proibida ou
    // com NUL não-enumerável, ou chave Symbol, sobrevivia e seguia
    // para o handler com next() de sucesso.
    it('remove chave proibida/com NUL não-enumerável e chave Symbol da query', () => {
      const query: any = { q: 'ab' };
      Object.defineProperty(query, '__proto__', {
        configurable: true,
        enumerable: false,
        value: { p: 1 },
      });
      Object.defineProperty(query, 'oculta', {
        configurable: true,
        enumerable: false,
        value: 'x\0y',
      });
      const simbolo = Symbol('oculto');
      query[simbolo] = 'x\0y';
      const req: any = { body: {}, query, params: {} };
      const next = vi.fn();
      sanitizeRequest(req, {} as any, next);
      expect(next).toHaveBeenCalledWith();
      expect(Object.getOwnPropertyNames(req.query)).toEqual(['q']);
      expect(Object.getOwnPropertySymbols(req.query)).toEqual([]);
      expect(req.query.q).toBe('ab');
      expect((Object.prototype as any).p).toBeUndefined();
    });

    it('rejeita com 400 chave proibida não-enumerável e não-configurável na query', () => {
      const query: any = { q: 'ab' };
      Object.defineProperty(query, '__proto__', {
        configurable: false,
        enumerable: false,
        value: { p: 1 },
      });
      const req: any = { body: {}, query, params: {} };
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect((Object.prototype as any).p).toBeUndefined();
    });

    // FIX-AUTH-119: getter devolve texto limpo na varredura inicial
    // e surrogate solto na leitura da sanitização (TOCTOU) — sem
    // reconferir o sanitizado, o surrogate seguia ao handler.
    it.each(['body', 'query', 'params'])(
      'rejeita com 400 surrogate via getter TOCTOU em %s',
      (segment) => {
        let reads = 0;
        const holder: any = {};
        Object.defineProperty(holder, 'nome', {
          configurable: true,
          enumerable: true,
          get: () => {
            reads += 1;
            return reads === 1 ? 'limpo' : 'x\uD800y';
          },
        });
        const req: any = { body: {}, query: {}, params: {} };
        req[segment] = holder;
        const next = vi.fn();
        expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
        expect(next).toHaveBeenCalledTimes(1);
        expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      },
    );
    // FIX-AUTH-120: getter de segmento em req (o req.query do
    // Express 5 é getter-only e devolve objeto novo a cada leitura)
    // fazia a sanitização valer só para o objeto efêmero lido no
    // middleware — o handler lia outro objeto, com a chave proibida.
    // O sanitizado é instalado como propriedade própria de req.
    it.each(['body', 'query', 'params'])(
      'instala o sanitizado sobre getter de %s em req',
      (segment) => {
        const req: any = { body: {}, query: {}, params: {} };
        Object.defineProperty(req, segment, {
          configurable: true,
          enumerable: true,
          get: () => JSON.parse('{"nome":"ok","__proto__":{"p":1}}'),
        });
        const next = vi.fn();
        expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
        expect(next).toHaveBeenCalledWith();
        expect(Object.keys(req[segment])).toEqual(['nome']);
        expect(req[segment].nome).toBe('ok');
        expect(req[segment]).toBe(req[segment]);
        expect((Object.prototype as any).p).toBeUndefined();
      },
    );

    it('rejeita com 400 getter de segmento não-configurável em req', () => {
      const req: any = { body: {}, query: {}, params: {} };
      Object.defineProperty(req, 'query', {
        configurable: false,
        enumerable: true,
        get: () => JSON.parse('{"__proto__":{"p":1}}'),
      });
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect((Object.prototype as any).p).toBeUndefined();
    });

    // FIX-AUTH-123: instalar segmento a segmento deixava body já
    // sanitizado (e query já esvaziada in-place) na requisição
    // quando um segmento posterior não podia ser instalado — error
    // handler/retry enxergava estado parcialmente sanitizado. A
    // instalabilidade de todos é conferida antes de mutar qualquer um.
    it('não instala body nem esvazia query quando a query não é sanitizável', () => {
      const body = JSON.parse('{"nome":"ok","__proto__":{"p":1}}');
      const query: any = { q: 'ab' };
      Object.defineProperty(query, '__proto__', {
        configurable: false,
        enumerable: true,
        value: { p: 1 },
      });
      const params = { id: '1' };
      const req: any = { body, query, params };
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect(req.body).toBe(body);
      expect(Object.keys(req.body)).toEqual(['nome', '__proto__']);
      expect(req.query).toBe(query);
      expect(req.query.q).toBe('ab');
      expect(req.params).toBe(params);
      expect((Object.prototype as any).p).toBeUndefined();
    });

    it('não muta body/query quando params está atrás de getter não-configurável', () => {
      const body = JSON.parse('{"nome":"ok","__proto__":{"p":1}}');
      const query = JSON.parse('{"q":"ab","__proto__":{"p":1}}');
      const req: any = { body, query };
      Object.defineProperty(req, 'params', {
        configurable: false,
        enumerable: true,
        get: () => JSON.parse('{"__proto__":{"p":1}}'),
      });
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect(req.body).toBe(body);
      expect(Object.keys(req.body)).toEqual(['nome', '__proto__']);
      expect(req.query).toBe(query);
      expect(Object.keys(req.query)).toEqual(['q', '__proto__']);
      expect((Object.prototype as any).p).toBeUndefined();
    });

    it('não instala o default {} de body quando a query não é sanitizável', () => {
      const query = Object.freeze(JSON.parse('{"q":"ab","__proto__":{"p":1}}'));
      const req: any = { body: undefined, query, params: {} };
      const next = vi.fn();
      expect(() => sanitizeRequest(req, {} as any, next)).not.toThrow();
      expect(next.mock.calls[0]?.[0]?.statusCode).toBe(400);
      expect(req.body).toBeUndefined();
      expect((Object.prototype as any).p).toBeUndefined();
    });
  });

  describe('TenantRateLimiter', () => {
    it('allows requests within threshold and sets headers', () => {
      const limiter = new TenantRateLimiter({ windowMs: 60000, max: 2 });
      const middleware = limiter.getRateLimiter();

      const req: any = { ip: '127.0.0.1', path: '/api/resource' };
      const headers: Record<string, any> = {};
      const res: any = {
        setHeader: (k: string, v: any) => {
          headers[k] = v;
        },
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(headers['X-RateLimit-Limit']).toBe(2);
      expect(headers['X-RateLimit-Remaining']).toBe(1);

      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(headers['X-RateLimit-Remaining']).toBe(0);

      // Third request -> 429
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(2); // not called again
      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          code: 'RATE_LIMITED',
          retryable: true,
        }),
      );
    });

    // FIX-AUTH-101: opção inválida desligava o limiter em silêncio —
    // max NaN/Infinity nunca barra, windowMs <=0/NaN renova o bucket a
    // cada requisição e statusCode fora da faixa só quebra no bloqueio.
    // Falhar na construção, como o Cooldown da FIX-AUTH-55.
    it('rejects invalid limiter options at construction', () => {
      const invalid: any[] = [
        undefined,
        null,
        {},
        { windowMs: Number.NaN, max: 2 },
        { windowMs: 0, max: 2 },
        { windowMs: -1, max: 2 },
        { windowMs: Number.POSITIVE_INFINITY, max: 2 },
        { windowMs: '60000', max: 2 },
        { windowMs: 60000, max: Number.NaN },
        { windowMs: 60000, max: 0 },
        { windowMs: 60000, max: -1 },
        { windowMs: 60000, max: 1.5 },
        { windowMs: 60000, max: Number.POSITIVE_INFINITY },
        { windowMs: 60000, max: '2' },
        { windowMs: 60000, max: 2, statusCode: Number.NaN },
        { windowMs: 60000, max: 2, statusCode: 200 },
        { windowMs: 60000, max: 2, statusCode: 600 },
        { windowMs: 60000, max: 2, statusCode: 429.5 },
        { windowMs: 60000, max: 2, message: '' },
        { windowMs: 60000, max: 2, message: '   ' },
        { windowMs: 60000, max: 2, message: 429 },
      ];
      for (const options of invalid) {
        expect(() => new TenantRateLimiter(options)).toThrow(/TenantRateLimiter/);
      }
    });

    it('ignores later mutation of the options object', () => {
      const options: any = { windowMs: 60000, max: 1, statusCode: 429, message: 'Limite.' };
      const middleware = new TenantRateLimiter(options).getRateLimiter();
      options.windowMs = 0;
      options.max = Number.NaN;
      options.statusCode = 200;
      options.message = 'Alterada.';

      const req: any = { ip: '127.0.0.2', path: '/api/mutacao' };
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware(req, res, next);
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ message: 'Limite.' }),
        }),
      );
    });

    // FIX-AUTH-124: getter nas opções devolvia valor válido nas
    // leituras da conferência e valor que desliga a trava na
    // releitura da cópia (max Infinity nunca barra, windowMs 0
    // renova o bucket a cada requisição). Cada opção é lida uma
    // única vez; o snapshot conferido é o usado.
    it.each([
      ['max', { windowMs: 60000 }, 'max', 1, Number.POSITIVE_INFINITY],
      ['windowMs', { max: 1 }, 'windowMs', 60000, 0],
      ['statusCode', { windowMs: 60000, max: 1 }, 'statusCode', 429, 200],
    ])('getter TOCTOU em %s não desliga o limiter', (_name, base, key, valid, hostile) => {
      let reads = 0;
      const options: any = { ...base };
      Object.defineProperty(options, key, {
        enumerable: true,
        get: () => {
          reads += 1;
          return reads <= 2 ? valid : hostile;
        },
      });
      const middleware = new TenantRateLimiter(options).getRateLimiter();
      const req: any = { ip: '127.0.0.4', path: `/api/toctou-${key}` };
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware(req, res, next);
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    // FIX-AUTH-125: chave do bucket por concatenação crua colidia entre
    // tenants — tenant 'x:/api/a' em '/b' e tenant 'x' em '/api/a:/b'
    // compartilhavam o bucket e um esgotava o limite do outro. Tupla
    // JSON separa tenant, baseUrl e path sem ambiguidade.
    it('tenant com separador na chave não compartilha bucket com outro tenant', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      requestContext.run({ tenantId: 'x:/api/a' }, () =>
        middleware({ ip: '127.0.0.5', path: '/b' } as any, res, next),
      );
      requestContext.run({ tenantId: 'x' }, () =>
        middleware({ ip: '127.0.0.5', path: '/api/a:/b' } as any, res, next),
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).not.toHaveBeenCalled();

      // Mesmo tenant e mesma rota segue barrando na segunda.
      requestContext.run({ tenantId: 'x' }, () =>
        middleware({ ip: '127.0.0.5', path: '/api/a:/b' } as any, res, next),
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('IP com separador não compartilha bucket com outra rota', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.6:/api/a', path: '/b' } as any, res, next);
      middleware({ ip: '127.0.0.6', path: '/api/a:/b' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).not.toHaveBeenCalled();
    });

    it('fronteira baseUrl/path distinta não compartilha bucket', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.7', baseUrl: '/api/a', path: '/b' } as any, res, next);
      middleware({ ip: '127.0.0.7', baseUrl: '/api', path: '/a/b' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-126: windowMs fracionário abaixo de 1ms renova o bucket
    // a cada requisição (Date.now tem resolução de 1ms) e o teto nunca
    // é atingido; windowMs/max fora do inteiro seguro perdem precisão
    // (bucket que nunca expira, contagem que nunca alcança o teto).
    it.each([
      ['windowMs sub-ms', { windowMs: 0.5, max: 1 }],
      ['windowMs fracionário', { windowMs: 60000.5, max: 1 }],
      ['windowMs fora do inteiro seguro', { windowMs: Number.MAX_SAFE_INTEGER + 1, max: 1 }],
      ['max fora do inteiro seguro', { windowMs: 60000, max: Number.MAX_SAFE_INTEGER + 1 }],
    ])('rejeita %s na construção', (_name, options) => {
      expect(() => new TenantRateLimiter(options as any)).toThrow(/TenantRateLimiter/);
    });

    // FIX-AUTH-127: grafias distintas do mesmo IP ganhavam bucket
    // próprio e multiplicavam o limite — mapeado IPv4 do socket
    // dual-stack × IPv4 do X-Forwarded-For, IPv6 maiúsculo/expandido,
    // mapeado hex e zone id. A chave usa a forma canônica do IP.
    it('grafias do mesmo IPv4 mapeado compartilham o bucket', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '::ffff:127.0.0.8', path: '/api/ip' } as any, res, next);
      middleware({ ip: '127.0.0.8', path: '/api/ip' } as any, res, next);
      middleware({ ip: '::ffff:7f00:8', path: '/api/ip' } as any, res, next);
      middleware({ ip: '127.000.0.8', path: '/api/ip' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('grafias do mesmo IPv6 compartilham o bucket', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '2001:DB8::1', path: '/api/ip6' } as any, res, next);
      middleware(
        { ip: '2001:0db8:0000:0000:0000:0000:0000:0001', path: '/api/ip6' } as any,
        res,
        next,
      );
      middleware({ ip: 'fe80::1%eth0', path: '/api/ip6' } as any, res, next);
      middleware({ ip: 'fe80::1', path: '/api/ip6' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('IPs distintos e string não-IP seguem em buckets separados', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.9', path: '/api/ip-distinto' } as any, res, next);
      middleware({ ip: '::ffff:127.0.0.10', path: '/api/ip-distinto' } as any, res, next);
      middleware({ ip: '2001:db8::2', path: '/api/ip-distinto' } as any, res, next);
      middleware({ ip: 'nao-e-ip', path: '/api/ip-distinto' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(4);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-128: IPv4 embutido no IPv6 fora da forma curta
    // '::ffff:a.b.c.d' escapava da canonização — mapeado expandido,
    // compatível e embutido genérico ganhavam bucket próprio.
    it('mapeado expandido com IPv4 embutido compartilha o bucket do IPv4', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '0:0:0:0:0:ffff:127.0.0.11', path: '/api/ip-emb' } as any, res, next);
      middleware({ ip: '127.0.0.11', path: '/api/ip-emb' } as any, res, next);
      middleware({ ip: '::ffff:127.0.0.11', path: '/api/ip-emb' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('compatível e embutido genérico compartilham o bucket da forma hex', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '::127.0.0.12', path: '/api/ip-emb6' } as any, res, next);
      middleware({ ip: '::7f00:c', path: '/api/ip-emb6' } as any, res, next);
      middleware({ ip: '2001:db8::192.0.2.1', path: '/api/ip-emb6' } as any, res, next);
      middleware({ ip: '2001:db8::c000:201', path: '/api/ip-emb6' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('embutido inválido segue em bucket próprio sem fundir com IP real', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.13', path: '/api/ip-emb-inv' } as any, res, next);
      middleware({ ip: '::ffff:999.0.0.13', path: '/api/ip-emb-inv' } as any, res, next);
      middleware({ ip: '::ffff:127.0.0.13.14', path: '/api/ip-emb-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-129: grafias da mesma rota (caixa, barra final,
    // percent-encoding unreserved) ganhavam bucket próprio e
    // multiplicavam o limite, embora o roteamento padrão do Express
    // as case no mesmo handler. Forma canônica na chave.
    it('grafias da mesma rota compartilham o bucket', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.14', path: '/api/login' } as any, res, next);
      middleware({ ip: '127.0.0.14', path: '/API/LOGIN' } as any, res, next);
      middleware({ ip: '127.0.0.14', path: '/api/login/' } as any, res, next);
      middleware({ ip: '127.0.0.14', path: '/api/%6cogin' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('baseUrl com caixa/barra final compartilha e rota distinta segue separada', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.15', baseUrl: '/API', path: '/login' } as any, res, next);
      middleware({ ip: '127.0.0.15', baseUrl: '/api/', path: '/LOGIN' } as any, res, next);
      middleware({ ip: '127.0.0.15', baseUrl: '/api', path: '/logout' } as any, res, next);
      middleware({ ip: '127.0.0.15', baseUrl: '/api', path: '/' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('percent-encoding reservado não funde com a rota literal', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.16', path: '/api/login' } as any, res, next);
      middleware({ ip: '127.0.0.16', path: '/api%2flogin' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-130: proxy que anexa a porta do cliente ao
    // X-Forwarded-For entregava '127.0.0.1:8080' /
    // '[::ffff:127.0.0.1]:8080' em req.ip, e cada porta efêmera
    // ganhava bucket próprio do mesmo cliente. Porta válida é
    // descartada antes da canonização do endereço.
    it('IPv4 com porta compartilha o bucket do IPv4 sem porta', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.17:8080', path: '/api/ip-porta' } as any, res, next);
      middleware({ ip: '127.0.0.17:49152', path: '/api/ip-porta' } as any, res, next);
      middleware({ ip: '127.0.0.17', path: '/api/ip-porta' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('IPv6 entre colchetes com porta compartilha o bucket da forma canônica', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[::ffff:127.0.0.18]:8080', path: '/api/ip6-porta' } as any, res, next);
      middleware({ ip: '127.0.0.18', path: '/api/ip6-porta' } as any, res, next);
      middleware({ ip: '[2001:DB8::3]:443', path: '/api/ip6-porta' } as any, res, next);
      middleware({ ip: '2001:db8::3', path: '/api/ip6-porta' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('porta inválida e host não-IP com porta seguem em bucket próprio', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.19', path: '/api/ip-porta-inv' } as any, res, next);
      middleware({ ip: '127.0.0.19:99999', path: '/api/ip-porta-inv' } as any, res, next);
      middleware({ ip: '[::ffff:127.0.0.19]:99999', path: '/api/ip-porta-inv' } as any, res, next);
      middleware({ ip: 'nao-e-ip:8080', path: '/api/ip-porta-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(4);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-131: o teto de buckets limita a quantidade, não os bytes
    // da chave — caminho longo distinto guardava a chave inteira no
    // mapa. Acima do limite a chave é o hash da tupla: o mesmo caminho
    // longo compartilha o bucket e a chave guardada fica limitada.
    it('caminho longo compartilha o bucket e a chave guardada é limitada', () => {
      const limiter = new TenantRateLimiter({ windowMs: 60000, max: 1 });
      const middleware = limiter.getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();
      const longPath = `/api/${'a'.repeat(2000)}`;

      middleware({ ip: '127.0.0.20', path: longPath } as any, res, next);
      middleware({ ip: '127.0.0.20', path: longPath } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
      const storedKeys = [...(limiter as any).buckets.keys()] as string[];
      expect(storedKeys).toHaveLength(1);
      expect(storedKeys[0].length).toBeLessThanOrEqual(512);
    });

    it('caminhos longos que só diferem no fim seguem em buckets separados', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();
      const prefix = `/api/${'b'.repeat(2000)}`;

      middleware({ ip: '127.0.0.21', path: `${prefix}x` } as any, res, next);
      middleware({ ip: '127.0.0.21', path: `${prefix}y` } as any, res, next);
      middleware({ ip: '127.0.0.21', path: `${prefix}x` } as any, res, next);
      middleware({ ip: '127.0.0.21', path: `${prefix}y` } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('grafia canônica de caminho longo compartilha o bucket do hash', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.22', path: `/API/${'C'.repeat(2000)}` } as any, res, next);
      middleware({ ip: '127.0.0.22', path: `/api/${'c'.repeat(2000)}/` } as any, res, next);
      middleware({ ip: '127.0.0.22', path: '/api/curta' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    // FIX-AUTH-132: IPv4 entre colchetes escapava da canonização da
    // FIX-AUTH-130 (só IPv6 entre colchetes era tratado) — proxy que
    // entrega '[127.0.0.1]:8080' ganhava bucket próprio do mesmo
    // cliente a cada porta efêmera.
    it('IPv4 entre colchetes com porta compartilha o bucket do IPv4 sem colchetes', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[127.0.0.23]:8080', path: '/api/ip4-colchete' } as any, res, next);
      middleware({ ip: '[127.0.0.23]:49152', path: '/api/ip4-colchete' } as any, res, next);
      middleware({ ip: '127.0.0.23', path: '/api/ip4-colchete' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('IPv4 entre colchetes sem porta e com zeros à esquerda compartilha o bucket', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[127.000.0.24]', path: '/api/ip4-colchete2' } as any, res, next);
      middleware({ ip: '127.0.0.24', path: '/api/ip4-colchete2' } as any, res, next);
      middleware({ ip: '::ffff:127.0.0.24', path: '/api/ip4-colchete2' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('colchete inválido e host não-IP entre colchetes seguem em bucket próprio', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.25', path: '/api/ip4-colchete-inv' } as any, res, next);
      middleware({ ip: '[127.0.0.25]:99999', path: '/api/ip4-colchete-inv' } as any, res, next);
      middleware({ ip: '[999.0.0.25]:8080', path: '/api/ip4-colchete-inv' } as any, res, next);
      middleware({ ip: '[nao-e-ip]:8080', path: '/api/ip4-colchete-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(4);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-133: formas numéricas do IPv4 (inteiro único, curta e
    // hex, que inet_aton/WHATWG URL leem como o mesmo endereço)
    // escapavam da canonização e ganhavam bucket próprio do mesmo
    // cliente, multiplicando o limite.
    it('formas numéricas do IPv4 compartilham o bucket da forma pontilhada', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '2130706433', path: '/api/ip-numerico' } as any, res, next);
      middleware({ ip: '127.1', path: '/api/ip-numerico' } as any, res, next);
      middleware({ ip: '127.0.1', path: '/api/ip-numerico' } as any, res, next);
      middleware({ ip: '0x7f000001', path: '/api/ip-numerico' } as any, res, next);
      middleware({ ip: '127.0.0.1', path: '/api/ip-numerico' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('forma numérica com porta/colchetes compartilha e endereço distinto segue separado', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[2130706434]:8080', path: '/api/ip-numerico2' } as any, res, next);
      middleware({ ip: '127.2:49152', path: '/api/ip-numerico2' } as any, res, next);
      middleware({ ip: '127.0.0.2', path: '/api/ip-numerico2' } as any, res, next);
      middleware({ ip: '127.0.0.3', path: '/api/ip-numerico2' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('forma numérica fora da faixa segue em bucket próprio sem fundir com IP real', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.26', path: '/api/ip-numerico-inv' } as any, res, next);
      middleware({ ip: '4294967296', path: '/api/ip-numerico-inv' } as any, res, next);
      middleware({ ip: '127.16777216', path: '/api/ip-numerico-inv' } as any, res, next);
      middleware({ ip: '0x100000000', path: '/api/ip-numerico-inv' } as any, res, next);
      middleware({ ip: '2130706433:99999', path: '/api/ip-numerico-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(5);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-134: parte hex pontilhada do IPv4 escapava da
    // FIX-AUTH-133 (hex só como inteiro único) e ganhava bucket
    // próprio do mesmo cliente, multiplicando o limite.
    it('IPv4 com parte hex pontilhada compartilha o bucket da forma pontilhada', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '0x7f.0.0.1', path: '/api/ip-hex' } as any, res, next);
      middleware({ ip: '0x7f.1', path: '/api/ip-hex' } as any, res, next);
      middleware({ ip: '127.0x1', path: '/api/ip-hex' } as any, res, next);
      middleware({ ip: '127.0.0.1', path: '/api/ip-hex' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('parte hex com porta/colchetes compartilha e endereço distinto segue separado', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[0x7f.0.0.2]:8080', path: '/api/ip-hex2' } as any, res, next);
      middleware({ ip: '0x7f.2:49152', path: '/api/ip-hex2' } as any, res, next);
      middleware({ ip: '127.0.0.2', path: '/api/ip-hex2' } as any, res, next);
      middleware({ ip: '127.0.0.3', path: '/api/ip-hex2' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('parte hex fora da faixa segue em bucket próprio sem fundir com IP real', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.26', path: '/api/ip-hex-inv' } as any, res, next);
      middleware({ ip: '0x100.0.0.1', path: '/api/ip-hex-inv' } as any, res, next);
      middleware({ ip: '127.0x1000000', path: '/api/ip-hex-inv' } as any, res, next);
      middleware({ ip: '0x7f.0.0.1:99999', path: '/api/ip-hex-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(4);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-135: parte octal do IPv4 (zero à esquerda, que
    // inet_aton/WHATWG URL leem como o mesmo endereço) escapava das
    // FIX-AUTH-133/134 — zero à esquerda era lido decimal e a grafia
    // octal ganhava bucket próprio do mesmo cliente.
    it('IPv4 com parte octal compartilha o bucket da forma pontilhada', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '0177.0.0.1', path: '/api/ip-octal' } as any, res, next);
      middleware({ ip: '0177.1', path: '/api/ip-octal' } as any, res, next);
      middleware({ ip: '017700000001', path: '/api/ip-octal' } as any, res, next);
      middleware({ ip: '127.0.0.1', path: '/api/ip-octal' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('parte octal com porta/colchetes/embutido compartilha e distinto segue separado', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[0177.0.0.2]:8080', path: '/api/ip-octal2' } as any, res, next);
      middleware({ ip: '0177.2:49152', path: '/api/ip-octal2' } as any, res, next);
      middleware({ ip: '::ffff:0177.0.0.2', path: '/api/ip-octal2' } as any, res, next);
      middleware({ ip: '127.0.0.2', path: '/api/ip-octal2' } as any, res, next);
      middleware({ ip: '127.0.0.3', path: '/api/ip-octal2' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('octal inválido ou fora da faixa segue em bucket próprio sem fundir com IP real', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.26', path: '/api/ip-octal-inv' } as any, res, next);
      middleware({ ip: '08.0.0.26', path: '/api/ip-octal-inv' } as any, res, next);
      middleware({ ip: '019.0.0.26', path: '/api/ip-octal-inv' } as any, res, next);
      middleware({ ip: '0400.0.0.26', path: '/api/ip-octal-inv' } as any, res, next);
      middleware({ ip: '0177.0.0.26:99999', path: '/api/ip-octal-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(5);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-136: ponto final único do IPv4 (grafia FQDN que
    // WHATWG URL lê como o mesmo endereço) escapava das
    // FIX-AUTH-127/130/132–135 e ganhava bucket próprio do mesmo
    // cliente, multiplicando o limite.
    it('IPv4 com ponto final compartilha o bucket da forma pontilhada', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.1.', path: '/api/ip-ponto' } as any, res, next);
      middleware({ ip: '127.1.', path: '/api/ip-ponto' } as any, res, next);
      middleware({ ip: '2130706433.', path: '/api/ip-ponto' } as any, res, next);
      middleware({ ip: '0x7f000001.', path: '/api/ip-ponto' } as any, res, next);
      middleware({ ip: '127.0.0.1', path: '/api/ip-ponto' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('ponto final com porta/colchetes compartilha e distinto segue separado', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '[127.0.0.2.]:8080', path: '/api/ip-ponto2' } as any, res, next);
      middleware({ ip: '0177.0.0.2.:49152', path: '/api/ip-ponto2' } as any, res, next);
      middleware({ ip: '127.2.:49152', path: '/api/ip-ponto2' } as any, res, next);
      middleware({ ip: '127.0.0.2', path: '/api/ip-ponto2' } as any, res, next);
      middleware({ ip: '127.0.0.3', path: '/api/ip-ponto2' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res.status).toHaveBeenCalledWith(429);
    });

    it('ponto final inválido segue em bucket próprio sem fundir com IP real', () => {
      const middleware = new TenantRateLimiter({ windowMs: 60000, max: 1 }).getRateLimiter();
      const res: any = {
        setHeader: vi.fn(),
        status: vi.fn().mockReturnThis(),
        json: vi.fn(),
      };
      const next = vi.fn();

      middleware({ ip: '127.0.0.26', path: '/api/ip-ponto-inv' } as any, res, next);
      middleware({ ip: '127.0.0.26..', path: '/api/ip-ponto-inv' } as any, res, next);
      middleware({ ip: '999.0.0.26.', path: '/api/ip-ponto-inv' } as any, res, next);
      middleware({ ip: '08.0.0.26.', path: '/api/ip-ponto-inv' } as any, res, next);
      middleware({ ip: '127.0.0.26.:99999', path: '/api/ip-ponto-inv' } as any, res, next);
      expect(next).toHaveBeenCalledTimes(5);
      expect(res.status).not.toHaveBeenCalled();
    });

    // FIX-AUTH-102: chave é tenant/IP+rota, controlada por quem chama —
    // sem teto, caminhos/IPs distintos dentro da janela cresciam o mapa
    // de buckets sem limite e expirados nunca eram removidos. No teto,
    // chave nova é negada sem registrar nem expulsar vigente (expulsar
    // seria bypass); expirada a massa, a limpeza libera espaço. Mesma
    // semântica do Cooldown da FIX-AUTH-67.
    it('caps distinct buckets, denies new key at cap and frees after window', () => {
      const nowSpy = vi.spyOn(Date, 'now');
      try {
        const middleware = new TenantRateLimiter({ windowMs: 1000, max: 1 }).getRateLimiter();
        const res: any = {
          setHeader: vi.fn(),
          status: vi.fn().mockReturnThis(),
          json: vi.fn(),
        };
        const next = vi.fn();
        const call = (path: string) => middleware({ ip: '127.0.0.3', path } as any, res, next);

        nowSpy.mockReturnValue(0);
        for (let i = 0; i < 100_000; i++) call(`/api/k${i}`);
        expect(next).toHaveBeenCalledTimes(100_000);

        // Chave nova no teto: 429 sem registrar (segue negada) e sem next.
        nowSpy.mockReturnValue(1);
        call('/api/extra');
        nowSpy.mockReturnValue(2);
        call('/api/extra');
        expect(next).toHaveBeenCalledTimes(100_000);
        expect(res.status).toHaveBeenCalledWith(429);

        // Vigente não foi expulsa para abrir espaço: repetição segue 429.
        nowSpy.mockReturnValue(500);
        call('/api/k0');
        expect(next).toHaveBeenCalledTimes(100_000);

        // Massa expirada: a limpeza no teto libera e a chave nova passa.
        nowSpy.mockReturnValue(1000);
        call('/api/extra');
        expect(next).toHaveBeenCalledTimes(100_001);
      } finally {
        nowSpy.mockRestore();
      }
    });
  });

  // FIX-AUTH-137: só res.json era capturado pelo idempotency — handler
  // 2xx via res.send (DELETE de lead/note responde 204 send()) não
  // gastava a key e o retry reexecutava a mutação.
  describe('idempotencyKeyMiddleware', () => {
    const makeReq = (overrides: Record<string, unknown> = {}): any => ({
      method: 'DELETE',
      originalUrl: '/api/leads/lead-137',
      body: undefined,
      user: { id: 'user-137', organizationId: 'org-137' },
      get: (name: string) =>
        name.toLowerCase() === 'x-idempotency-key' ? 'key-137' : undefined,
      ...overrides,
    });
    const makeRes = (): any => {
      const res: any = {
        statusCode: 200,
        set: vi.fn(),
        get: vi.fn(() => undefined),
        json: vi.fn(),
        send: vi.fn(),
        write: vi.fn(() => true),
        end: vi.fn(),
      };
      res.status = vi.fn((code: number) => {
        res.statusCode = code;
        return res;
      });
      return res;
    };

    it('204 via res.send gasta a key e retry faz replay sem reexecutar', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(makeReq(), res1, next);
      expect(next).toHaveBeenCalledTimes(1);
      res1.status(204).send();

      const res2 = makeRes();
      idempotencyKeyMiddleware(makeReq(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(204);
      expect(res2.send).toHaveBeenCalledWith(undefined);
      expect(res2.json).not.toHaveBeenCalled();
    });

    it('send com corpo/content-type faz replay igual e payload diferente segue 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      res1.get = vi.fn(() => 'text/plain; charset=utf-8');
      idempotencyKeyMiddleware(
        makeReq({ method: 'POST', originalUrl: '/api/leads', body: { name: 'A' } }),
        res1,
        next,
      );
      res1.status(201).send('criado');

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        makeReq({ method: 'POST', originalUrl: '/api/leads', body: { name: 'A' } }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('Content-Type', 'text/plain; charset=utf-8');
      expect(res2.status).toHaveBeenCalledWith(201);
      expect(res2.send).toHaveBeenCalledWith('criado');

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        makeReq({ method: 'POST', originalUrl: '/api/leads', body: { name: 'B' } }),
        res3,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res3.status).toHaveBeenCalledWith(409);
    });

    it('send 5xx não consome a key e json que chama send captura uma vez só', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(makeReq(), res1, next);
      res1.status(500).send('erro');

      // Retry reexecuta; res.json do Express chama res.send por dentro
      // e a captura json (primeira) não é sobrescrita pela do send.
      const res2 = makeRes();
      idempotencyKeyMiddleware(makeReq(), res2, next);
      expect(next).toHaveBeenCalledTimes(2);

      // Outra key exercita o caminho json→send do Express.
      const res3 = makeRes();
      res3.json = vi.fn((body: unknown) => res3.send(JSON.stringify(body)));
      idempotencyKeyMiddleware(
        makeReq({
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-137-json' : undefined,
        }),
        res3,
        next,
      );
      res3.status(200).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        makeReq({
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-137-json' : undefined,
        }),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res4.json).toHaveBeenCalledWith({ ok: true });
      expect(res4.send).not.toHaveBeenCalled();
    });

    // FIX-AUTH-138: res.end direto era o resíduo declarado da 137 —
    // handler 2xx que fecha com end(chunk) não gastava a key.
    it('201 via res.end direto gasta a key e retry faz replay pelo end', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-138-end' : undefined,
        });

      const res1 = makeRes();
      res1.get = vi.fn(() => 'text/plain; charset=utf-8');
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201);
      res1.end('criado');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.set).toHaveBeenCalledWith('Content-Type', 'text/plain; charset=utf-8');
      expect(res2.status).toHaveBeenCalledWith(201);
      expect(res2.end).toHaveBeenCalledWith('criado');
      expect(res2.send).not.toHaveBeenCalled();
      expect(res2.json).not.toHaveBeenCalled();
    });

    it('write + end acumula os chunks e replay não sai truncado', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-138-write' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(200);
      res1.write('parte-1|');
      res1.write(Buffer.from('parte-2|'));
      res1.end('fim');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.end).toHaveBeenCalledTimes(1);
      const replayed = res2.end.mock.calls[0][0];
      expect(Buffer.isBuffer(replayed) ? replayed.toString() : replayed).toBe(
        'parte-1|parte-2|fim',
      );
    });

    it('end 5xx não consome a key e send que chama end captura uma vez só', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (key: string) =>
        makeReq({
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('key-138-5xx'), res1, next);
      res1.status(500);
      res1.end('erro');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('key-138-5xx'), res2, next);
      expect(next).toHaveBeenCalledTimes(2);

      // res.send do Express chama res.end por dentro: a captura send
      // (primeira) vence e o replay sai pelo send, não pelo end.
      const res3 = makeRes();
      res3.send = vi.fn((body: unknown) => res3.end(body));
      idempotencyKeyMiddleware(req('key-138-send-end'), res3, next);
      res3.status(204).send();

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('key-138-send-end'), res4, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res4.status).toHaveBeenCalledWith(204);
      expect(res4.send).toHaveBeenCalledWith(undefined);
      expect(res4.end).not.toHaveBeenCalled();
    });

    // FIX-AUTH-139: só status/corpo/content-type eram capturados — o
    // replay perdia headers do handler (Location de um 201 etc.).
    it('replay devolve headers do handler (Location/Cache-Control) junto do corpo', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-139-headers' : undefined,
        });

      const res1 = makeRes();
      res1.getHeaders = vi.fn(() => ({
        location: '/api/leads/lead-139',
        'cache-control': 'no-store',
      }));
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201).json({ id: 'lead-139' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('location', '/api/leads/lead-139');
      expect(res2.set).toHaveBeenCalledWith('cache-control', 'no-store');
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-139' });
    });

    it('set-cookie/content-length/hop-by-hop nunca são replayados', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-139-excluidos' : undefined,
        });

      const res1 = makeRes();
      res1.getHeaders = vi.fn(() => ({
        'set-cookie': ['session=abc; HttpOnly'],
        'content-length': '13',
        connection: 'keep-alive',
        'x-custom': 'ok',
      }));
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201).send('criado');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      const replayedNames = res2.set.mock.calls.map((c: unknown[]) =>
        String(c[0]).toLowerCase(),
      );
      expect(replayedNames).toContain('x-custom');
      expect(replayedNames).not.toContain('set-cookie');
      expect(replayedNames).not.toContain('content-length');
      expect(replayedNames).not.toContain('connection');
      expect(res2.send).toHaveBeenCalledWith('criado');
    });

    it('sem getHeaders (mock/legado) captura segue como antes, sem quebrar', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-139-sem-headers' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(204).send();

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(204);
      expect(res2.send).toHaveBeenCalledWith(undefined);
    });

    // FIX-AUTH-140: o corpo era guardado por referência — mutar o
    // objeto após res.json/res.send alterava o replay futuro.
    it('mutação do objeto após res.json não altera o replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-140-json' : undefined,
        });

      const out: any = { id: 'lead-140', nested: { total: 1 } };
      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201).json(out);
      out.id = 'lead-mutado';
      out.nested.total = 999;

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(201);
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-140', nested: { total: 1 } });
    });

    it('mutação do objeto após res.send não altera o replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-140-send' : undefined,
        });

      const out: any = { id: 'lead-140' };
      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201).send(out);
      out.id = 'lead-mutado';

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.send).toHaveBeenCalledWith({ id: 'lead-140' });
    });

    it('mutar o corpo entregue num replay não contamina o replay seguinte', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-140-replay' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201).json({ id: 'lead-140' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      const replayed = res2.json.mock.calls[0][0];
      replayed.id = 'lead-mutado';

      const res3 = makeRes();
      idempotencyKeyMiddleware(req(), res3, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res3.json).toHaveBeenCalledWith({ id: 'lead-140' });
    });

    // FIX-AUTH-141: a key só era gravada na resposta 2xx — concorrente
    // com a mesma key executava a mutação em paralelo.
    it('concorrente mesma key/payload recebe 409 em execução e retry posterior faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-141-concorrente' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      expect(next).toHaveBeenCalledTimes(1);

      // Primeira ainda não respondeu: a segunda não executa.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('Retry-After', '1');
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_IN_PROGRESS' }),
      );

      res1.status(201).json({ id: 'lead-141' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(req(), res3, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res3.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res3.status).toHaveBeenCalledWith(201);
      expect(res3.json).toHaveBeenCalledWith({ id: 'lead-141' });
    });

    it('concorrente mesma key com payload diferente recebe 409 de conflito', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (name: string) =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name },
          get: (header: string) =>
            header.toLowerCase() === 'x-idempotency-key' ? 'key-141-conflito' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('A'), res1, next);
      expect(next).toHaveBeenCalledTimes(1);

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('B'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );
    });

    it('primeira falha 5xx libera a reserva e retry concorrente seguinte reexecuta', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-141-falha' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(500).json({ success: false });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      res2.status(201).json({ id: 'lead-141' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(req(), res3, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res3.json).toHaveBeenCalledWith({ id: 'lead-141' });
    });

    // FIX-AUTH-142: reservas em voo expiradas só saíam quando a mesma
    // key voltava e o mapa em voo não tinha teto — keys distintas de
    // handlers travados acumulavam sem limite.
    const fillInFlight = (counter: { calls: number }): void => {
      let currentKey = '';
      const req = makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body: { name: 'A' },
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? currentKey : undefined,
      });
      const res = makeRes();
      const next = () => {
        counter.calls += 1;
      };
      for (let i = 0; i < 10_000; i += 1) {
        currentKey = `key-142-${i}`;
        idempotencyKeyMiddleware(req, res, next);
      }
    };
    const req142 = (key: string) =>
      makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body: { name: 'A' },
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });

    it('mapa em voo no teto nega nova key fail-closed sem executar', () => {
      __resetIdempotencyStoreForTests();
      const counter = { calls: 0 };
      fillInFlight(counter);
      expect(counter.calls).toBe(10_000);

      const next = vi.fn();
      const res = makeRes();
      idempotencyKeyMiddleware(req142('key-142-nova'), res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.set).toHaveBeenCalledWith('Retry-After', '1');
      expect(res.status).toHaveBeenCalledWith(503);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_IN_FLIGHT_LIMIT' }),
      );
    });

    it('reservas expiradas são varridas e liberam o teto para key distinta', () => {
      __resetIdempotencyStoreForTests();
      const counter = { calls: 0 };
      const t0 = Date.now();
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(t0);
      try {
        fillInFlight(counter);
        expect(counter.calls).toBe(10_000);

        // Passado o TTL em voo (10min), key distinta entra: a varredura
        // remove as expiradas em vez de negar pelo teto.
        nowSpy.mockReturnValue(t0 + 11 * 60 * 1000);
        const next = vi.fn();
        idempotencyKeyMiddleware(req142('key-142-depois'), makeRes(), next);
        expect(next).toHaveBeenCalledTimes(1);
      } finally {
        nowSpy.mockRestore();
      }
    });

    // FIX-AUTH-143: só res.write/res.end tinha teto de 1 MiB — corpo
    // grande via res.json/res.send era cacheado sem limite no store de
    // até 10.000 entradas.
    const req143 = (key: string) =>
      makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body: { name: 'A' },
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });

    it('json acima de 1 MiB não é cacheado nem gasta a key', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const big = { data: 'x'.repeat(1024 * 1024) };

      const res1 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-json'), res1, next);
      res1.status(201).json(big);

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-json'), res2, next);
      // Sem replay: a segunda execução entra no handler de novo.
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('send acima de 1 MiB não é cacheado nem gasta a key', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const big = 'x'.repeat(1024 * 1024 + 1);

      const res1 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-send'), res1, next);
      res1.status(200).send(big);

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-send'), res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('send de exatamente 1 MiB segue cacheado e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const exact = 'x'.repeat(1024 * 1024);

      const res1 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-exato'), res1, next);
      res1.status(200).send(exact);

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-143-exato'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.send).toHaveBeenCalledWith(exact);
    });

    // FIX-AUTH-144: o teto da 143 é por entrada — 10.000 entradas de
    // 1 MiB seriam ~10 GiB no processo. Orçamento agregado de 64 MiB
    // despeja as mais antigas.
    const oneMiB = 'x'.repeat(1024 * 1024);
    const fillStore144 = (count: number, next: () => void): void => {
      for (let i = 0; i < count; i += 1) {
        const res = makeRes();
        idempotencyKeyMiddleware(req143(`key-144-${i}`), res, next);
        res.status(200).send(oneMiB);
      }
    };

    it('acima do orçamento agregado despeja a entrada mais antiga', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      fillStore144(65, next);
      expect(next).toHaveBeenCalledTimes(65);

      // As recentes seguem em replay; só a mais antiga foi despejada.
      for (const key of ['key-144-64', 'key-144-1']) {
        const res = makeRes();
        idempotencyKeyMiddleware(req143(key), res, next);
        expect(res.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      }
      expect(next).toHaveBeenCalledTimes(65);

      const resOld = makeRes();
      idempotencyKeyMiddleware(req143('key-144-0'), resOld, next);
      expect(next).toHaveBeenCalledTimes(66);
      expect(resOld.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('exatamente no orçamento agregado nada é despejado', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      fillStore144(64, next);
      expect(next).toHaveBeenCalledTimes(64);

      const res = makeRes();
      idempotencyKeyMiddleware(req143('key-144-0'), res, next);
      expect(next).toHaveBeenCalledTimes(64);
      expect(res.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('headers capturados contam no orçamento agregado', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      fillStore144(63, next);

      // 64ª entrada: corpo de 1 MiB + header — passa de 64 MiB no
      // agregado e despeja a mais antiga.
      const resHeader = makeRes();
      resHeader.getHeaders = () => ({ 'x-big': 'h'.repeat(100) });
      idempotencyKeyMiddleware(req143('key-144-header'), resHeader, next);
      resHeader.status(200).send(oneMiB);

      const resOld = makeRes();
      idempotencyKeyMiddleware(req143('key-144-0'), resOld, next);
      expect(resOld.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const resReplay = makeRes();
      idempotencyKeyMiddleware(req143('key-144-header'), resReplay, next);
      expect(resReplay.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-145: montado em /api/leads e /api/leads/:leadId/notes,
    // o POST de nota atravessa o middleware duas vezes na mesma
    // requisição — a segunda passagem achava a reserva em voo da
    // própria requisição e respondia 409 contra si mesma.
    it('segunda montagem na mesma requisição atravessa sem 409 e retry faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = req143('key-145-nota');
      req.originalUrl = '/api/leads/lead-145/notes';

      const res1 = makeRes();
      idempotencyKeyMiddleware(req, res1, next);
      // leadRoutes não casa /:leadId/notes: cai na segunda montagem.
      idempotencyKeyMiddleware(req, res1, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res1.status).not.toHaveBeenCalledWith(409);
      res1.status(201).json({ id: 'nota-145' });

      const retry = req143('key-145-nota');
      retry.originalUrl = '/api/leads/lead-145/notes';
      const res2 = makeRes();
      idempotencyKeyMiddleware(retry, res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
      expect(res2.json).toHaveBeenCalledWith({ id: 'nota-145' });
    });

    it('requisição distinta com a mesma key em voo segue 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req143('key-145-concorrente'), res1, next);
      expect(next).toHaveBeenCalledTimes(1);

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-145-concorrente'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    it('passthrough sem organização não marca a requisição para a montagem seguinte', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = req143('key-145-sem-org');
      req.user = {};

      const res1 = makeRes();
      idempotencyKeyMiddleware(req, res1, next);
      expect(next).toHaveBeenCalledTimes(1);

      req.user = { id: 'user-137', organizationId: 'org-137' };
      idempotencyKeyMiddleware(req, res1, next);
      expect(next).toHaveBeenCalledTimes(2);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-145-sem-org'), res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-146: headers capturados não tinham teto por entrada —
    // um header gigante entrava no store e a varredura do orçamento
    // agregado despejava o cache inteiro.
    it('header gigante não é cacheado nem gasta a key e retry reexecuta', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      res1.getHeaders = vi.fn(() => ({ 'x-custom': 'a'.repeat(100_000) }));
      idempotencyKeyMiddleware(req143('key-146-header-gigante'), res1, next);
      res1.status(201).json({ id: 'lead-146' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-146-header-gigante'), res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('header exatamente no teto de 64 KiB segue cacheado com replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      // Nome (8) + valor = 65.536 bytes exatos.
      const value = 'a'.repeat(64 * 1024 - 'x-custom'.length);

      const res1 = makeRes();
      res1.getHeaders = vi.fn(() => ({ 'x-custom': value }));
      idempotencyKeyMiddleware(req143('key-146-header-exato'), res1, next);
      res1.status(201).json({ id: 'lead-146' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req143('key-146-header-exato'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('x-custom', value);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-146' });
    });

    it('header gigante não despeja entradas anteriores do cache', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req143('key-146-anterior'), res1, next);
      res1.status(201).json({ id: 'anterior' });

      const res2 = makeRes();
      res2.getHeaders = vi.fn(() => ({ 'x-custom': 'a'.repeat(70 * 1024 * 1024) }));
      idempotencyKeyMiddleware(req143('key-146-gigante'), res2, next);
      res2.status(201).json({ id: 'gigante' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(req143('key-146-anterior'), res3, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res3.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res3.json).toHaveBeenCalledWith({ id: 'anterior' });
    });

    // FIX-AUTH-147: o namespace era só a organização — outro usuário da
    // mesma org com a mesma key e o mesmo payload recebia o replay da
    // resposta original sem passar pela autorização da rota.
    const req147 = (user: unknown) => {
      const req = req143('key-147-usuario');
      req.user = user;
      return req;
    };

    it('outro usuário da mesma org não recebe replay e executa por conta própria', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-147-a', organizationId: 'org-137' }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-147' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-147-b', organizationId: 'org-137' }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('mesmo usuário segue recebendo replay da própria resposta', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-147-a', organizationId: 'org-137' }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-147' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-147-a', organizationId: 'org-137' }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-147' });
    });

    it('id malformado não coage para o compartimento de outro usuário', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-147-a', organizationId: 'org-137' }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-147' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: ['user-147-a'], organizationId: 'org-137' }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-148: id fora da forma caía no compartimento vazio
    // compartilhado — duas requisições da mesma org sem identidade
    // válida dividiam o namespace '' e a segunda recebia replay da
    // primeira. Sem identidade válida não deduplica (mesmo fail-open
    // da organizationId em branco, FIX-AUTH-103).
    it('sem identidade válida não compartilha replay nem gasta a key', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req147({ organizationId: 'org-137' }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-148' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: '   ', organizationId: 'org-137' }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).not.toHaveBeenCalled();
    });

    it('sem identidade válida não reserva em voo contra outra requisição', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      // Primeira requisição sem id válido ainda "em execução" (sem
      // responder): a segunda, também sem id válido e mesma key,
      // executa em vez de receber 409 do compartimento vazio.
      idempotencyKeyMiddleware(
        req147({ id: ['user-148'], organizationId: 'org-137' }),
        makeRes(),
        next,
      );
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ organizationId: 'org-137' }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.status).not.toHaveBeenCalledWith(409);
    });

    it('identidade válida segue deduplicando após passthrough sem identidade', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req147({ organizationId: 'org-137' }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-148-sem-id' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-148', organizationId: 'org-137' }),
        res2,
        next,
      );
      res2.status(201).json({ id: 'lead-148-com-id' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req147({ id: 'user-148', organizationId: 'org-137' }),
        res3,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res3.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res3.json).toHaveBeenCalledWith({ id: 'lead-148-com-id' });
    });

    // FIX-AUTH-149: o hash do payload não seguia a semântica JSON —
    // {a: undefined} e {} são o mesmo payload no fio, mas o retry
    // recebia 409 de conflito em vez do replay.
    const req149 = (key: string, body: unknown) =>
      makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body,
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });

    it('propriedade undefined e chave omitida são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req149('key-149-undefined', { name: 'A', note: undefined }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-149' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req149('key-149-undefined', { name: 'A' }), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-149' });
    });

    it('undefined em array e null são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req149('key-149-array', { tags: ['a', undefined] }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-149-array' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req149('key-149-array', { tags: ['a', null] }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-149-array' });
    });

    it('undefined e null em propriedade seguem payloads distintos com 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req149('key-149-null', { name: 'A', note: undefined }),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-149-null' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req149('key-149-null', { name: 'A', note: null }),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-150: corpo profundamente aninhado/circular/BigInt
    // fazia o hash do payload lançar síncrono no middleware (500 sem
    // executar a mutação). Sem hash calculável não deduplica.
    const req150 = (key: string, body: unknown) =>
      makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body,
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });
    const deepBody = (levels: number): unknown => {
      let value: unknown = { name: 'A' };
      for (let i = 0; i < levels; i += 1) value = { nested: value };
      return value;
    };

    it('corpo profundamente aninhado não derruba o middleware nem deduplica', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      expect(() =>
        idempotencyKeyMiddleware(req150('key-150-deep', deepBody(5000)), res1, next),
      ).not.toThrow();
      res1.status(201).json({ id: 'lead-150-deep' });

      // Retry idêntico executa de novo (sem replay nem 409): a key
      // não foi gasta porque o payload não tem hash calculável.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req150('key-150-deep', deepBody(5000)), res2, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).not.toHaveBeenCalledWith(409);
    });

    it('corpo circular ou com BigInt não derruba o middleware nem deduplica', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const circular: Record<string, unknown> = { name: 'A' };
      circular.self = circular;
      expect(() =>
        idempotencyKeyMiddleware(req150('key-150-circular', circular), makeRes(), next),
      ).not.toThrow();
      expect(() =>
        idempotencyKeyMiddleware(
          req150('key-150-bigint', { amount: 10n }),
          makeRes(),
          next,
        ),
      ).not.toThrow();
      expect(next).toHaveBeenCalledTimes(2);
    });

    it('aninhamento legítimo segue deduplicando com replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req150('key-150-ok', deepBody(50)), res1, next);
      res1.status(201).json({ id: 'lead-150-ok' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req150('key-150-ok', deepBody(50)), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-150-ok' });
    });

    // FIX-AUTH-151: corpo ausente (sem content-type, req.body
    // undefined) e `{}` (application/json vazio) são a mesma mutação
    // vazia no fio, mas o hash diferia e o retry recebia 409 de
    // conflito em vez do replay.
    const req151 = (key: string, body: unknown) =>
      makeReq({
        method: 'POST',
        originalUrl: '/api/leads',
        body,
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });

    it('corpo ausente e objeto vazio são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-absent', undefined), res1, next);
      res1.status(201).json({ id: 'lead-151' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-absent', {}), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-151' });
    });

    it('objeto vazio e corpo ausente são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-empty', {}), res1, next);
      res1.status(201).json({ id: 'lead-151-empty' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-empty', undefined), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-151-empty' });
    });

    it('corpo ausente e null seguem payloads distintos com 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-null', undefined), res1, next);
      res1.status(201).json({ id: 'lead-151-null' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req151('key-151-null', null), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-152: o hash usava originalUrl cru — mesma mutação com
    // a query reserializada (ordem dos pares, '+' × '%20', 'flag' ×
    // 'flag=') é o mesmo req.query para o Express, mas o retry
    // recebia 409 de conflito em vez do replay.
    const req152 = (key: string, originalUrl: string) =>
      makeReq({
        method: 'POST',
        originalUrl,
        body: { name: 'A' },
        get: (name: string) =>
          name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
      });

    it('query reordenada e recodificada é o mesmo payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-152-order', '/api/leads?origem=outbox+mobile&force=true'),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-152' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-152-order', '/api/leads?force=true&origem=outbox%20mobile'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-152' });
    });

    it('flag sem igual e query vazia são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req152('key-152-flag', '/api/leads?force'), res1, next);
      res1.status(201).json({ id: 'lead-152-flag' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req152('key-152-flag', '/api/leads?force='), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-152-flag' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(req152('key-152-empty', '/api/leads?'), res3, next);
      res3.status(201).json({ id: 'lead-152-empty' });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req152('key-152-empty', '/api/leads'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res4.json).toHaveBeenCalledWith({ id: 'lead-152-empty' });
    });

    it('ordem de mesma chave e valor distinto seguem payloads distintos com 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-152-tags', '/api/leads?tag=a&tag=b&force=true'),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-152-tags' });

      // No qs, tag vira array na ordem dos pares: inverter a ordem da
      // mesma raiz é payload distinto, não reserialização.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-152-tags', '/api/leads?force=true&tag=b&tag=a'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-152-tags', '/api/leads?tag=a&tag=b&force=false'),
        res3,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res3.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-153: a caixa dos hexadecimais dos percent-triplets do
    // path ('%2f' × '%2F') é o mesmo parâmetro decodificado pelo
    // Express, mas o hash cru diferia e o retry recebia 409 de
    // conflito em vez do replay.
    it('caixa hexadecimal do percent-encoding no path é o mesmo payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-slash', '/api/leads/a%2fb/enrich'), res1, next);
      res1.status(201).json({ id: 'lead-153' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-slash', '/api/leads/a%2Fb/enrich'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-153' });

      const res3 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-utf8', '/api/leads/jos%c3%a9/enrich'), res3, next);
      res3.status(201).json({ id: 'lead-153-utf8' });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-153-utf8', '/api/leads/jos%C3%A9/enrich?force=true'),
        res4,
        next,
      );
      // Query distinta continua payload distinto: só a caixa do
      // percent-encoding foi normalizada, não o restante da URL.
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-utf8', '/api/leads/jos%C3%A9/enrich'), res5, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res5.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res5.json).toHaveBeenCalledWith({ id: 'lead-153-utf8' });
    });

    it('percent-encoding decodificado segue payload distinto com 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-distinct', '/api/leads/a%2Fb/enrich'), res1, next);
      res1.status(201).json({ id: 'lead-153-distinct' });

      // '%2F' × '/': segmento a mais é outra rota, não reserialização.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-distinct', '/api/leads/a/b/enrich'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      // '%31' × '1': nenhum caractere é decodificado na canonização —
      // fundir decodificado misturaria segmento estático com ':id'.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-digit', '/api/leads/%31%32/enrich'), res3, next);
      res3.status(201).json({ id: 'lead-153-digit' });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req152('key-153-digit', '/api/leads/12/enrich'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-154: a ordenação da 152 era estável só pela raiz —
    // subchaves da mesma raiz reordenadas são o mesmo req.query no
    // qs, mas o retry recebia 409 de conflito em vez do replay.
    it('subchaves da mesma raiz reordenadas são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-154-subkeys', '/api/leads?filter[name]=x&filter[status]=y&force=true'),
        res1,
        next,
      );
      res1.status(201).json({ id: 'lead-154' });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-154-subkeys', '/api/leads?force=true&filter[status]=y&filter[name]=x'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.json).toHaveBeenCalledWith({ id: 'lead-154' });
    });

    it('ordem com conflito de caminho segue payload distinto com 409', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();

      const res1 = makeRes();
      idempotencyKeyMiddleware(req152('key-154-array', '/api/leads?a[]=2&a=1'), res1, next);
      res1.status(201).json({ id: 'lead-154-array' });

      // No qs, 'a[]=2&a=1' vira ['2','1'] e invertido vira ['1','2']:
      // caminho prefixo do outro não é reserialização.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req152('key-154-array', '/api/leads?a=1&a[]=2'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.set).not.toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-154-nested', '/api/leads?a[b]=1&a[b][]=2'),
        res3,
        next,
      );
      res3.status(201).json({ id: 'lead-154-nested' });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req152('key-154-nested', '/api/leads?a[b][]=2&a[b]=1'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-155: res.end(chunk, encoding) não-UTF8 guardava a
    // string crua e o replay saía em UTF-8, bytes diferentes do
    // original.
    it('end com encoding latin1/base64 faz replay dos bytes originais', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (key: string) =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('key-155-latin1'), res1, next);
      res1.status(201);
      res1.end('José', 'latin1');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('key-155-latin1'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.end).toHaveBeenCalledTimes(1);
      const replayedLatin1 = res2.end.mock.calls[0][0];
      expect(Buffer.isBuffer(replayedLatin1)).toBe(true);
      expect(replayedLatin1.equals(Buffer.from('José', 'latin1'))).toBe(true);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('key-155-base64'), res3, next);
      res3.status(201);
      res3.end(Buffer.from('criado').toString('base64'), 'base64');

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('key-155-base64'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      const replayedBase64 = res4.end.mock.calls[0][0];
      expect(Buffer.isBuffer(replayedBase64)).toBe(true);
      expect(replayedBase64.toString()).toBe('criado');
    });

    it('end com string UTF-8 segue replay da string crua', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = () =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-155-utf8' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(), res1, next);
      res1.status(201);
      res1.end('criado', 'utf-8');

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.end).toHaveBeenCalledWith('criado');
    });

    // FIX-AUTH-156: Date/toJSON/primitivo encaixotado no corpo
    // serializava como '{}' no hash — mutações distintas colidiam e
    // a segunda recebia replay em vez de 409.
    it('datas distintas com a mesma key seguem 409, sem replay da primeira', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (at: Date) =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { at },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-156-date' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(new Date('2026-01-01T00:00:00.000Z')), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(new Date('2027-01-01T00:00:00.000Z')), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );
    });

    it('Date e sua string ISO são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (at: unknown) =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body: { at },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-156-iso' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(new Date('2026-01-01T00:00:00.000Z')), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('2026-01-01T00:00:00.000Z'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('primitivo encaixotado e toJSON seguem a semântica JSON no hash', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (body: unknown, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl: '/api/leads',
          body,
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req({ name: new String('A') }, 'key-156-boxed'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req({ name: 'A' }, 'key-156-boxed'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req({ total: { toJSON: () => 42 } }, 'key-156-tojson'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req({ total: 43 }, 'key-156-tojson'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-157: percent-encoding UTF-8 inválido na query colapsava
    // no URLSearchParams ('%FF' e '%FE' viravam '�') e payloads que o
    // qs distingue colidiam no hash — replay em vez de 409.
    it('percent-encoding inválido distinto na query segue 409, sem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-157-invalid' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%FF'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%FE'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );
    });

    it('percent-encoding inválido e o caractere de substituição são payloads distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? 'key-157-replacement' : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%FF'), res1, next);
      res1.status(201).json({ ok: true });

      // '%EF%BF%BD' é o '�' de verdade; o qs lê '%FF' cru e '�' como
      // valores distintos.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%EF%BF%BD'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    it('grafias que o qs lê igual seguem o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // O qs lê '%25FF' e '%FF' como o mesmo valor cru '%FF'.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%25FF', 'key-157-same'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=%FF', 'key-157-same'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Reserialização válida da 152 segue replay: '+' × '%20'.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=a+b', 'key-157-plus'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=a%20b', 'key-157-plus'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    // FIX-AUTH-158: par de chave vazia ('=x') é ignorado pelo qs, mas
    // entrava na forma canônica — retry reserializado recebia 409 em
    // vez do replay.
    it('par de chave vazia na query não muda o payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=a&=x', 'key-158-empty'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=a', 'key-158-empty'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Só o par vazio × sem query: mesmo req.query vazio no qs.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?=x', 'key-158-only'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads', 'key-158-only'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('colchete sem raiz e chave de espaços seguem payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // O qs lê '[]=x' como {'0':'x'}: não é par vazio ignorado.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x', 'key-158-bracket'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads', 'key-158-bracket'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );

      // Chave só de espaços ('+=x') o qs lê como {' ':'x'}.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?+=x', 'key-158-space'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads', 'key-158-space'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-159: par com segmento próprio de Object.prototype é
    // descartado pela guarda de protótipo do qs, mas entrava na
    // forma canônica — retry reserializado recebia 409 em vez do
    // replay.
    it('par descartado pela guarda de protótipo do qs não muda o payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?note=a&toString=x&filter[__proto__]=y', 'key-159-proto'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?note=a', 'key-159-proto'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('prototype e segmento além da profundidade seguem payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // 'prototype' não é próprio de Object.prototype: o qs o lê.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[prototype]=x', 'key-159-prototype'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads', 'key-159-prototype'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      // Além dos 5 grupos o qs lê '[toString]' como chave literal.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f][toString]=x', 'key-159-deep'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads', 'key-159-deep'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-160: o qs só lê os primeiros 1000 segmentos crus da
    // query (parameterLimit), mas a forma canônica incluía todos —
    // retry que omite/altera par além do limite recebia 409 em vez
    // do replay.
    it('par além do limite de 1000 segmentos do qs não muda o payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const fillers = Array.from({ length: 1000 }, (_, i) => `k${i}=v`).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers}&note=x`, 'key-160-over'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers}&note=y`, 'key-160-over'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Segmento vazio conta cru no limite: com 999 pares + vazio, o
      // note é o segmento 1001 e o qs não o lê.
      const fillers999 = Array.from({ length: 999 }, (_, i) => `k${i}=v`).join('&');
      const res3 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers999}&&note=x`, 'key-160-empty'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers999}`, 'key-160-empty'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('par dentro do limite de 1000 segmentos segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const fillers999 = Array.from({ length: 999 }, (_, i) => `k${i}=v`).join('&');

      // note é o segmento 1000: o qs o lê, valor distinto é conflito.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers999}&note=x`, 'key-160-in'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req(`/api/leads?${fillers999}&note=y`, 'key-160-in'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
      expect(res2.json).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'IDEMPOTENCY_KEY_CONFLICT' }),
      );
    });

    // FIX-AUTH-161: índice esparso abaixo do arrayLimit do qs (20)
    // é compactado no parse, mas entrava cru na forma canônica —
    // retry com outra grafia de índice recebia 409 em vez do replay.
    it('índice esparso compactado pelo qs não muda o payload e faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // tag[2]=x e tag[0]=x são o mesmo req.query (['x']).
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[2]=x', 'key-161-sparse'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[0]=x', 'key-161-sparse'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Posto entre irmãos: tag[5]=y&tag[2]=x e tag[0]=x&tag[1]=y
      // são o mesmo ['x', 'y'] no qs.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[5]=y&tag[2]=x', 'key-161-rank'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-161-rank'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('índice no limite, irmão nomeado e valor distinto seguem payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // tag[20]=x o qs lê como objeto {'20': 'x'}, não array.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[20]=x', 'key-161-limit'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[0]=x', 'key-161-limit'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      // Irmão nomeado faz o qs ler objeto com a chave crua.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[2]=x&tag[b]=1', 'key-161-named'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[b]=1', 'key-161-named'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      // Mesmo posto, valor distinto: conflito preservado.
      const res5 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[2]=x', 'key-161-value'), res5, next);
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[0]=y', 'key-161-value'), res6, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-162: array folha com colchete vazio é o mesmo
    // req.query que o índice explícito, mas a grafia '[]' entrava
    // crua na forma canônica — retry reserializado recebia 409 em
    // vez do replay.
    it('colchete vazio folha e índice explícito são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // tag[]=x&tag[]=y e tag[0]=x&tag[1]=y são o mesmo ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[]=x&tag[]=y', 'key-162-empty'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-162-empty'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Aninhado: filter[tag][]=x e filter[tag][0]=x idem.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag][]=x&filter[tag][]=y', 'key-162-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag][0]=x&filter[tag][1]=y', 'key-162-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores e colchete vazio não-folha seguem payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // Ordem importa: ['y', 'x'] não é ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag[]=y&tag[]=x', 'key-162-order'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-162-order'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      // '[]' não-folha funde num objeto só no qs ({a:[{b,c}]}),
      // diferente de índices explícitos ({a:[{b},{c}]}).
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b]=1&a[][c]=2', 'key-162-nonleaf'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b]=1&a[1][c]=2', 'key-162-nonleaf'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-163: chave folha nomeada repetida é o mesmo
    // req.query que o array explícito, mas a grafia repetida
    // entrava crua na forma canônica — retry reserializado
    // recebia 409 em vez do replay.
    it('chave repetida e array explícito são o mesmo payload e fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // tag=x&tag=y, tag[]=x&tag[]=y e tag[0]=x&tag[1]=y são o
      // mesmo ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag=x&tag=y', 'key-163-repeat'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-163-repeat'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Aninhado: filter[tag]=x repetido idem.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag]=x&filter[tag]=y', 'key-163-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag][]=x&filter[tag][]=y', 'key-163-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores e folha numérica repetida seguem payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // Ordem importa: ['y', 'x'] não é ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag=y&tag=x', 'key-163-order'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-163-order'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      // Folha numérica repetida o qs lê [['x', 'y']], diferente
      // de ['x', 'y'].
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[0]=y', 'key-163-numeric'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-163-numeric'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-164: folha nomeada misturada com colchete vazio é o
    // mesmo req.query que o array explícito, mas as grafias entravam
    // cruas na forma canônica — retry reserializado recebia 409 em
    // vez do replay.
    it('folha misturada com colchete vazio e array explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // tag=x&tag[]=y e tag[0]=x&tag[1]=y são o mesmo ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag=x&tag[]=y', 'key-164-mixed'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-164-mixed'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Repetição + vazio, aninhado: filter[tag]=x&filter[tag]=y&
      // filter[tag][]=z idem ['x', 'y', 'z'].
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag]=x&filter[tag]=y&filter[tag][]=z', 'key-164-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag][0]=x&filter[tag][1]=y&filter[tag][2]=z', 'key-164-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores no misto segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // Ordem importa: ['y', 'x'] não é ['x', 'y'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag=y&tag[]=x', 'key-164-order'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[0]=x&tag[1]=y', 'key-164-order'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-165: chave com colchete inicial é o mesmo req.query
    // que a raiz sem colchetes, mas a grafia entrava crua na forma
    // canônica — retry reserializado recebia 409 em vez do replay.
    it('colchete inicial e raiz sem colchetes fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // [tag]=x e tag=x são o mesmo {tag: 'x'}.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[tag]=x', 'key-165-root'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?tag=x', 'key-165-root'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Aninhado: [filter][tag]=x idem filter[tag]=x.
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[filter][tag]=x', 'key-165-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?filter[tag]=x', 'key-165-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('colchete inicial além da profundidade do qs segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // 6 grupos: o qs lê '[f]' literal, distinto de f aninhado.
      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f]=x', 'key-165-deep'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f]=x', 'key-165-deep'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-166: colchete vazio folha na raiz é o mesmo req.query
    // que o índice explícito na raiz, mas a grafia entrava crua na
    // forma canônica — retry reserializado recebia 409 em vez do
    // replay.
    it('colchete vazio na raiz e índice explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // []=x&[]=y e 0=x&1=y são o mesmo {'0':'x','1':'y'}.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&[]=y', 'key-166-root'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0=x&1=y', 'key-166-root'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Com raiz nomeada ao lado: []=x&a=1 idem 0=x&a=1.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&a=1', 'key-166-mixed'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a=1&0=x', 'key-166-mixed'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores do colchete vazio na raiz segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // []=y&[]=x é {'0':'y','1':'x'}, distinto de 0=x&1=y.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=y&[]=x', 'key-166-order'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0=x&1=y', 'key-166-order'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-167: texto entre grupos de colchetes ou depois do
    // último é ignorado pelo qs ('a[b]x' e 'a[b]c[d]' são o mesmo
    // req.query que 'a[b]' e 'a[b][d]'), mas a grafia entrava crua
    // na forma canônica — retry reserializado recebia 409 em vez
    // do replay.
    it('texto fora dos grupos de colchetes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // a[b]x=1 e a[b]=1 são o mesmo {a:{b:'1'}}.
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]x=1', 'key-167-junk'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]=1', 'key-167-junk'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Entre grupos: a[b]c[d]=1 idem a[b][d]=1; e []x na raiz idem 0.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]c[d]=1', 'key-167-between'), res3, next);
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b][d]=1', 'key-167-between'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]x=y', 'key-167-root'), res5, next);
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0=y', 'key-167-root'), res6, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('texto a partir do sexto grupo segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // a[b][c][d][e][f][g]x lê a chave literal '[g]x', distinta de
      // '[g]' — o texto do sexto grupo em diante não é ignorado.
      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f][g]x=1', 'key-167-deep'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f][g]=1', 'key-167-deep'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-168: colchete vazio contra irmão nomeado reordenado
    // é o mesmo req.query no qs ('a[]=1&a[b]=2' e o invertido leem
    // {a:{'0':'1',b:'2'}}), mas o grupo preservava a ordem original
    // e o retry reserializado recebia 409 em vez do replay.
    it('colchete vazio e irmão nomeado reordenados fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[]=1&a[b]=2', 'key-168-mixed'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]=2&a[]=1', 'key-168-mixed'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Entre os '[]' repetidos a ordem dos valores segue payload:
      // a[]=1&a[b]=3&a[]=2 lê {'0':'1','1':'2'}, distinto de
      // a[b]=3&a[]=2&a[]=1 ({'0':'2','1':'1'}).
      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[b]=3&a[]=2', 'key-168-order'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a[]=2&a[]=1', 'key-168-order'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    it('colchete vazio contra índice numérico reordenado segue payload distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // a[]=1&a[0]=2 lê ['1','2']; a[0]=2&a[]=1 lê ['2','1'].
      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[]=1&a[0]=2', 'key-168-numeric'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[0]=2&a[]=1', 'key-168-numeric'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-169: índice numérico contra irmão nomeado reordenado
    // é o mesmo req.query no qs ('a[0]=1&a[b]=2' e o invertido leem
    // {a:{'0':'1',b:'2'}}; idem índice esparso/acima do limite, objeto
    // misto com a chave crua), mas o grupo preservava a ordem
    // original e o retry reserializado recebia 409 em vez do replay.
    it('índice numérico e irmão nomeado reordenados fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[2]=1&a[b]=2', 'key-169-mixed'), res1, next);
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]=2&a[2]=1', 'key-169-mixed'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      // Com irmão nomeado o índice é chave crua no qs: a[2] × a[0]
      // são payloads distintos e o conflito é preservado.
      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]=2&a[0]=1', 'key-169-mixed'), res3, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res3.status).toHaveBeenCalledWith(409);
    });

    it('índice numérico repetido contra nomeado segue ordem dos valores', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      // a[0]=1&a[0]=2&a[b]=3 lê {'0':['1','2'],b:'3'}; trocar os
      // valores do índice repetido é payload distinto.
      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=1&a[0]=2&a[b]=3', 'key-169-order'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a[0]=2&a[0]=1', 'key-169-order'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-170: chave repetida no grupo contava como conflito e
    // o grupo preservava a ordem original — irmão reordenado
    // ('a[0]=1&a[0]=2&a[b]=3' × 'a[b]=3&a[0]=1&a[0]=2', mesmo
    // req.query no qs; idem 'a[]' repetido e 'a[b]' repetido)
    // recebia 409 em vez do replay.
    it('chave repetida e irmão reordenado fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=1&a[0]=2&a[b]=3', 'key-170-repeat'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a[0]=1&a[0]=2', 'key-170-repeat'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[b]=3', 'key-170-empty'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a[]=1&a[]=2', 'key-170-empty'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=1&a[b]=2&a[0]=3', 'key-170-named'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=3&a[b]=1&a[b]=2', 'key-170-named'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores da chave repetida e [] contra índice seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[b]=3', 'key-170-order'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Trocar os valores dos '[]' repetidos é payload distinto.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a[]=2&a[]=1', 'key-170-order'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[0]=3', 'key-170-empty-numeric'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // '[]' contra índice numérico: a ordem decide o array no qs.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=3&a[]=1&a[]=2', 'key-170-empty-numeric'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-171: folha repetida com descendente nomeado
    // reordenado ('a=1&a=2&a[b]=3' × 'a[b]=3&a=1&a=2', mesmo
    // req.query no qs; idem folha nomeada aninhada) recebia 409
    // em vez do replay.
    it('folha repetida e descendente nomeado reordenado fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[b]=3', 'key-171-leaf'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a=1&a=2', 'key-171-leaf'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=1&a[b]=2&a[b][c]=3', 'key-171-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c]=3&a[b]=1&a[b]=2', 'key-171-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folha única, descendente vazio/numérico e ordem dos valores seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a=1&a[b]=2', 'key-171-single'), res1, next);
      res1.status(201).json({ ok: true });

      // Folha única com filho: a ordem decide o array no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?a[b]=2&a=1', 'key-171-single'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[]=3', 'key-171-empty-child'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Descendente vazio: a ordem decide o array no qs.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=3&a=1&a=2', 'key-171-empty-child'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[b]=3', 'key-171-order'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Trocar os valores da folha repetida é payload distinto.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=3&a=2&a=1', 'key-171-order'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-172: numérico canônico >= 20 (objeto no qs, fora do
    // arrayLimit) reordenado contra folha repetida e contra '[]'
    // ('a=1&a=2&a[20]=3' × invertido, mesmo req.query; idem
    // 'a[]=1&a[]=2&a[20]=3') recebia 409 em vez do replay.
    it('numérico >= 20 reordenado contra folha repetida e [] faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[20]=3', 'key-172-leaf'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[20]=3&a=1&a=2', 'key-172-leaf'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[20]=3', 'key-172-empty'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[20]=3&a[]=1&a[]=2', 'key-172-empty'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('numérico < 20, grafia não-canônica e ordem dos valores seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[0]=3', 'key-172-small'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Descendente < 20: a ordem decide o array no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=3&a=1&a=2', 'key-172-small'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[0]=3', 'key-172-empty-small'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // '[]' contra numérico < 20: a ordem decide o array no qs.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=3&a[]=1&a[]=2', 'key-172-empty-small'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[20]=3', 'key-172-order'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Trocar os valores da folha repetida é payload distinto.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[20]=3&a=2&a=1', 'key-172-order'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-173: folha vazia repetida com único descendente
    // nomeado na ponta ('a[]=1&a[]=2&a[][b]=3' ou invertido) é o
    // mesmo req.query que o índice explícito sequencial, mas
    // recebia 409 em vez do replay.
    it('[] folha com descendente nomeado na ponta faz replay com índice explícito', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[][b]=3', 'key-173-end'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=1&a[1]=2&a[2][b]=3', 'key-173-end'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b]=3&a[]=1&a[]=2', 'key-173-start'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b]=3&a[1]=1&a[2]=2', 'key-173-start'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('descendente no meio, dois descendentes e ordem dos valores seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[][b]=3&a[]=2', 'key-173-middle'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Descendente no meio: o qs lê ['1','2',{b:'3'}], distinto do
      // índice explícito na mesma posição.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=1&a[1][b]=3&a[2]=2', 'key-173-middle'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b]=1&a[][c]=2&a[]=x', 'key-173-two'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Dois descendentes fundem num objeto só no qs.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b]=1&a[1][c]=2&a[2]=x', 'key-173-two'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[]=2&a[][b]=3', 'key-173-order'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Trocar os valores das folhas é payload distinto.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=2&a[1]=1&a[2][b]=3', 'key-173-order'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-174: grafia numérica não-canônica ('020', '00') é
    // chave de objeto no qs — reordenada contra '[]' e contra folha
    // repetida é o mesmo req.query, mas recebia 409 em vez do
    // replay.
    it('numérico não-canônico reordenado contra [] e folha repetida faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[020]=2', 'key-174-empty'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[020]=2&a[]=1', 'key-174-empty'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[00]=3', 'key-174-leaf'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[00]=3&a=1&a=2', 'key-174-leaf'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('grafia 020 × 20, ordem dos valores e numérico canônico < 20 seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[020]=2', 'key-174-grafia'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // '020' e '20' são chaves distintas no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[20]=2', 'key-174-grafia'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=1&a=2&a[020]=3', 'key-174-order'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Trocar os valores da folha repetida é payload distinto.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a=2&a=1&a[020]=3', 'key-174-order'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[0]=2', 'key-174-array'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Numérico canônico < 20 contra '[]': a ordem decide o array
      // no qs (['1','2'] × ['2','1']).
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=2&a[]=1', 'key-174-array'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-175: descendente único no meio das folhas e dois
    // descendentes sem folha são o mesmo req.query que o índice
    // explícito no qs, mas recebiam 409 em vez do replay.
    it('descendente no meio e dois descendentes sem folha fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[][b]=3&a[]=2', 'key-175-middle'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=1&a[1]=2&a[2][b]=3', 'key-175-middle'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b]=1&a[][c]=2', 'key-175-merged'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b]=1&a[0][c]=2', 'key-175-merged'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('dois descendentes com folha e ordem das folhas seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][c]=2', 'key-175-split'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Com folha antes, o qs lê objetos separados, não o fundido.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[1][c]=2', 'key-175-split'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=1&a[][b]=3&a[]=2', 'key-175-order'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Trocar os valores das folhas é payload distinto.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=2&a[][b]=3&a[]=1', 'key-175-order'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-176: dois descendentes misturados com folha são o
    // mesmo req.query que o índice explícito no qs, mas recebiam
    // 409 em vez do replay.
    it('dois descendentes com folha fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][c]=2', 'key-176-leaf-first'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[2][c]=2', 'key-176-leaf-first'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b]=1&a[]=x&a[][c]=2', 'key-176-branch-first'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b]=1&a[1]=x&a[0][c]=2', 'key-176-branch-first'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('descendente repetido após folha segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][b]=2', 'key-176-repeat'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Segmento repetido funde no objeto anterior no qs
      // (['x',{b:['1','2']}]), distinto do índice sequencial.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[2][b]=2', 'key-176-repeat'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-177: descendente repetido após folha só funde com
    // caminho completo idêntico no qs; caminho distinto ganha
    // objeto próprio, mas recebiam 409 em vez do replay.
    it('descendente repetido após folha faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][b][d]=2', 'key-177-distinct'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[2][b][d]=2', 'key-177-distinct'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][b]=2', 'key-177-merge'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[1][b]=2', 'key-177-merge'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('descendente distinto fundido no índice segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b]=1&a[][b][d]=2', 'key-177-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Caminho distinto ganha objeto próprio no qs
      // (['x',{b:'1'},{b:{d:'2'}}]), distinto do fundido.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0]=x&a[1][b]=1&a[1][b][d]=2', 'key-177-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-178: grupo aninhado balanceado é um segmento só no
    // qs ('a[[b]]' lê '[b]'); reordenado, com texto após o grupo e
    // folha repetida são o mesmo req.query, mas recebiam 409 em
    // vez do replay.
    it('grupo aninhado balanceado faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[[b]]=1&a[c]=2', 'key-178-reorder'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[c]=2&a[[b]]x=1', 'key-178-reorder'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[[b]]=1&a[[b]]=2', 'key-178-repeated'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[[b]][0]=1&a[[b]][1]=2', 'key-178-repeated'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('grupo aninhado distinto do segmento simples segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[[b]]=1', 'key-178-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // '[b]' e 'b' são chaves distintas no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=1', 'key-178-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-179: colchete sem fechar é um segmento literal só
    // no qs ('a[b' lê '[b'); irmão reordenado, texto antes do
    // grupo sem fechar, raiz sem fechar e as demais
    // normalizações são o mesmo req.query, mas recebiam 409 em
    // vez do replay.
    it('colchete sem fechar faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b=1&a[c]=2', 'key-179-reorder'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[c]=2&a[b=1', 'key-179-reorder'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?tag[]=x&tag[]=y&[a=1', 'key-179-root'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a=1&tag[0]=x&tag[1]=y', 'key-179-root'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]x[c=1', 'key-179-junk'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c=1', 'key-179-junk'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('colchete sem fechar distinto do fechado segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b=1', 'key-179-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // '[b' e 'b' são chaves distintas no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b]=1', 'key-179-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-180: folha repetida na borda da profundidade do
    // qs (raiz + 5 grupos) não vira índice explícito — o índice
    // seria o 6º grupo, chave literal '[0]' no qs, e canonizava
    // igual a payload distinto. Irmão reordenado segue replay e
    // índice explícito segue 409.
    it('folha repetida na borda da profundidade faz replay reordenada', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?a[b][c][d][e][f]=1&a[b][c][d][e][f]=2&a[b][c][d][e][g]=3',
          'key-180-reorder',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?a[b][c][d][e][g]=3&a[b][c][d][e][f]=1&a[b][c][d][e][f]=2',
          'key-180-reorder',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('folha repetida na borda distinta do índice explícito segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f]=1&a[b][c][d][e][f]=2', 'key-180-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // {f:['1','2']} × {f:{'[0]':'1','[1]':'2'}} no qs.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?a[b][c][d][e][f][0]=1&a[b][c][d][e][f][1]=2',
          'key-180-guard',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-181: colchete vazio acima de 20 ocorrências é o
    // mesmo req.query que o índice explícito no qs (objeto
    // {'0':...,'20':...}), e com descendente enquanto o maior
    // índice é 20 — o teto de 20 ocorrências bloqueava a
    // conversão e o retry reserializado recebia 409 em vez do
    // replay.
    it('colchete vazio acima do arrayLimit e índice explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = (n: number) =>
        Array.from({ length: n }, (_, i) => `a[]=v${i}`).join('&');
      const indexed = (n: number) =>
        Array.from({ length: n }, (_, i) => `a[${i}]=v${i}`).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves(21)}`, 'key-181-leaf'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${indexed(21)}`, 'key-181-leaf'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves(20)}&a[][b]=z`, 'key-181-branch'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${indexed(20)}&a[20][b]=z`, 'key-181-branch'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('descendente com maior índice acima de 20 segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');
      const indexed = Array.from(
        { length: 21 },
        (_, i) => `a[${i + 1}]=v${i}`,
      ).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b]=z&${leaves}`, 'key-181-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs funde {'0':[{b:'z'},'v0'],...}, distinto do índice
      // explícito {'0':{b:'z'},'1':'v0',...,'21':'v20'}.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[0][b]=z&${indexed}`, 'key-181-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-182: descendente único com 21+ folhas funde com a
    // primeira folha num array aninhado no índice 0 no qs —
    // descendente primeiro {'0':[{b:'z'},'v0'],...}, folha
    // primeiro {'0':['v0',{b:'z'}],...} — e o retry reserializado
    // nessa forma explícita recebia 409 em vez do replay.
    it('descendente único acima de 20 e forma aninhada fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');
      const tail = Array.from(
        { length: 20 },
        (_, i) => `a[${i + 1}]=v${i + 1}`,
      ).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b]=z&${leaves}`, 'key-182-branch-first'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[0][0][b]=z&a[0][1]=v0&${tail}`, 'key-182-branch-first'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves}&a[][b]=z`, 'key-182-leaf-first'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[0][0]=v0&a[0][1][b]=z&${tail}`, 'key-182-leaf-first'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('descendente primeiro e folha primeiro acima de 20 seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b]=z&${leaves}`, 'key-182-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {'0':['v0',{b:'z'}],...}, distinto do descendente
      // primeiro {'0':[{b:'z'},'v0'],...}.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves}&a[][b]=z`, 'key-182-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-183: dois descendentes com 21+ folhas fundem no
    // índice 0 no qs — antes da primeira folha no objeto
    // aninhado dela ({'0':[{b:'z',c:'w'},'v0'],...}), depois dela
    // o segundo funde direto no objeto do índice 0
    // ({'0':{'0':'v0','1':{b:'z'},c:'w'},...}) — e o retry
    // reserializado nessas formas explícitas recebia 409 em vez
    // do replay.
    it('dois descendentes acima de 20 e forma explícita fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');
      const tail = Array.from(
        { length: 20 },
        (_, i) => `a[${i + 1}]=v${i + 1}`,
      ).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b]=z&a[][c]=w&${leaves}`, 'key-183-branch-first'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][0][b]=z&a[0][0][c]=w&a[0][1]=v0&${tail}`,
          'key-183-branch-first',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves}&a[][b]=z&a[][c]=w`, 'key-183-leaf-first'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][0]=v0&${tail}&a[0][1][b]=z&a[0][c]=w`,
          'key-183-leaf-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('segundo descendente fundido no objeto aninhado segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');
      const tail = Array.from(
        { length: 20 },
        (_, i) => `a[${i + 1}]=v${i + 1}`,
      ).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves}&a[][b]=z&a[][c]=w`, 'key-183-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {'0':{'0':'v0','1':{b:'z',c:'w'}},...} nessa forma
      // explícita, distinto do {'0':{'0':'v0','1':{b:'z'},c:'w'},...}
      // dos descendentes após as folhas.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][0]=v0&${tail}&a[0][1][b]=z&a[0][1][c]=w`,
          'key-183-guard',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-184: descendente com '[]' no restante
    // ('a[][b][]=1&a[][b][]=2' = [{b:['1','2']}] no qs) só
    // convertia o primeiro '[]' e o retry reserializado com
    // índice explícito recebia 409 em vez do replay.
    it('descendente com colchete vazio no restante e forma explícita fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b][]=1&a[][b][]=2&a[][c][]=3', 'key-184-nested'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?a[0][b][0]=1&a[0][b][1]=2&a[0][c][0]=3',
          'key-184-nested',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[]=x&a[][b][c][]=1&a[][b][c][]=2', 'key-184-leaf'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?a[0]=x&a[1][b][c][0]=1&a[1][b][c][1]=2',
          'key-184-leaf',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem dos valores do colchete vazio interno segue distinta', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[][b][]=1&a[][b][]=2', 'key-184-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê [{b:['2','1']}] nessa ordem, distinto de
      // [{b:['1','2']}] da primeira execução.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[0][b][0]=2&a[0][b][1]=1', 'key-184-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-185: '[]' no restante com maior índice acima de
    // 20 seguia grafia distinta — o qs funde igual ao
    // descendente sem '[]' interno ({'0':[{b:['z']},'v0'],...}
    // descendente primeiro, {'0':['v0',{b:['z']}],...} folha
    // primeiro) e o retry reserializado na forma explícita
    // recebia 409 em vez do replay.
    it('colchete vazio no restante acima de 20 e forma explícita fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');
      const tail = Array.from(
        { length: 20 },
        (_, i) => `a[${i + 1}]=v${i + 1}`,
      ).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b][]=z&a[][b][]=w&${leaves}`, 'key-185-branch-first'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][0][b][0]=z&a[0][0][b][1]=w&a[0][1]=v0&${tail}`,
          'key-185-branch-first',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?${leaves}&a[][b][]=z&a[][c][]=w`, 'key-185-leaf-first'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][0]=v0&${tail}&a[0][1][b][0]=z&a[0][c][0]=w`,
          'key-185-leaf-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('índice explícito sequencial com colchete vazio interno segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });
      const leaves = Array.from({ length: 21 }, (_, i) => `a[]=v${i}`).join('&');

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(`/api/leads?a[][b][]=z&${leaves}`, 'key-185-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {'0':{b:['z']},'1':'v0',...} nessa forma
      // sequencial, distinto do {'0':[{b:['z']},'v0'],...} do
      // descendente com 21 folhas.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          `/api/leads?a[0][b][0]=z&${Array.from(
            { length: 21 },
            (_, i) => `a[${i + 1}]=v${i}`,
          ).join('&')}`,
          'key-185-guard',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-186: colchete inicial com 6+ grupos seguia
    // grafia distinta — o grupo inicial consome um dos 5 que o
    // qs lê e o restante vira chave literal sob o 5º grupo, o
    // mesmo req.query que o segmento balanceado com o restante
    // cru, e o retry reserializado recebia 409 em vez do replay.
    it('colchete inicial além da profundidade e forma balanceada fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f]=1&[a][b][c][d][e][g]=2', 'key-186-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][[g]]=2&a[b][c][d][e][[f]]=1', 'key-186-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f][g]x=1', 'key-186-rest'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][[f][g]x]=1', 'key-186-rest'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('restante literal além da profundidade segue distinto do nome', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f]=1', 'key-186-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {e:{'[f]':'1'}} na primeira forma e
      // {e:{f:'1'}} nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f]=1', 'key-186-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-187: colchete inicial com 6+ grupos e restante
    // sem nenhum ']' seguia grafia distinta — é o mesmo
    // req.query que o segmento literal sem fechar sob o 5º
    // grupo, e o retry reserializado recebia 409 em vez do
    // replay.
    it('colchete inicial além da profundidade sem fechar e segmento literal fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f=1&[a][b][c][d][e][g=2', 'key-187-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][g=2&a[b][c][d][e][f=1', 'key-187-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][[f=1', 'key-187-nested'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][[f=1', 'key-187-nested'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('restante com fechamento parcial além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[a][b][c][d][e][f][g=1', 'key-187-guard'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {e:{'[f][g':'1'}} na primeira forma e
      // {e:{f:{'[g':'1'}}} nesta — payload distinto, 409
      // preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?a[b][c][d][e][f][g=1', 'key-187-guard'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-188: '[]' na raiz com descendente nomeado seguia
    // grafia distinta — é o mesmo req.query que o índice 0
    // explícito, e o retry reserializado recebia 409 em vez do
    // replay.
    it('colchete vazio na raiz com descendente nomeado e índice explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a]=1&[][b]=2&tag[]=x&tag[]=y', 'key-188-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[b]=2&0[a]=1&tag[0]=x&tag[1]=y', 'key-188-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[]=x&[][a]=1', 'key-188-mixed'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0=x&0[a]=1', 'key-188-mixed'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('filho numérico do colchete vazio na raiz e além da profundidade seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][0]=1', 'key-188-guard'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs achata '[][0]' na raiz ({0:'1'}); '0[0]' lê
      // {0:['1']} — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[0]=1', 'key-188-guard'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1', 'key-188-depth'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Com 6 grupos o restante vira chave literal '[e]' no qs,
      // distinto do 'e' de '0[a][b][c][d][e]' — 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][e]=1', 'key-188-depth'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-189: filho numérico canônico do '[]' na raiz
    // seguia grafia distinta — o qs achata o '[]' e lê o mesmo
    // req.query que o índice explícito, e o retry reserializado
    // recebia 409 em vez do replay.
    it('filho numérico do colchete vazio na raiz e índice explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][2][b]=2&[][2][a]=1&[][3]=3&tag[]=x&tag[]=y', 'key-189-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?3=3&2[a]=1&2[b]=2&tag[0]=x&tag[1]=y', 'key-189-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('filho numérico misturado com folha ou raiz explícita segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&[][0]=1', 'key-189-leaf'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:['x','1']} na primeira e {0:['1','x']} nesta
      // — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&0=1', 'key-189-leaf'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][0]=1&0=2', 'key-189-root'), res3, next);
      res3.status(201).json({ ok: true });

      // O qs lê {0:['2','1']} na primeira e {0:['1','2']} nesta
      // — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0=1&0=2', 'key-189-root'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-190: filho vazio do '[]' na raiz seguia grafia
    // distinta — o qs achata os colchetes vazios e lê o mesmo
    // req.query que o índice explícito sequencial, e o retry
    // reserializado recebia 409 em vez do replay.
    it('filho vazio do colchete vazio na raiz e índice explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][]=1&[][]=2&[][3]=3&tag[]=x&tag[]=y', 'key-190-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?3=3&0=1&1=2&tag[0]=x&tag[1]=y', 'key-190-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('filho vazio misturado com folha ou raiz explícita segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][]=1&[]=2', 'key-190-leaf'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:['1','2']} na primeira e {'0':'1','1':'2'}
      // nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=1&[]=2', 'key-190-leaf'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][]=1&0=2', 'key-190-root'), res3, next);
      res3.status(201).json({ ok: true });

      // O qs lê {0:['2','1']} na primeira e {0:['1','2']} nesta
      // — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0=1&0=2', 'key-190-root'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-191: filho vazio com descendente nomeado seguia
    // grafia distinta — o qs achata os colchetes vazios e lê o
    // mesmo req.query que o índice 0 explícito, e o retry
    // reserializado recebia 409 em vez do replay.
    it('filho vazio com descendente nomeado e índice 0 explícito fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][a]=1&[][][b]=2&[][c]=3&tag[]=x&tag[]=y', 'key-191-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[c]=3&0[b]=2&0[a]=1&tag[0]=x&tag[1]=y', 'key-191-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('filho vazio com descendente misturado com folha vazia segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][a]=1&[][]=2', 'key-191-leaf'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:[{a:'1'},'2']} na primeira e {0:['2',{a:'1'}]}
      // nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[a]=1&0=2', 'key-191-leaf'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][2]=1&[][][3]=3', 'key-191-numeric'), res3, next);
      res3.status(201).json({ ok: true });

      // Neto numérico canônico achata para a raiz no qs
      // ({'2':'1','3':'3'}), distinto de '0[2]'/'0[3]'
      // ({0:['1','3']}) — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[2]=1&0[3]=3', 'key-191-numeric'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-192: neto numérico canônico do filho vazio seguia
    // grafia distinta — o qs achata os colchetes vazios e lê o
    // mesmo req.query que a raiz explícita, e o retry
    // reserializado recebia 409 em vez do replay.
    it('neto numérico do filho vazio e raiz explícita fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][2]=1&[][][3][a]=2&tag[]=x&tag[]=y', 'key-192-replay'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?3[a]=2&2=1&tag[0]=x&tag[1]=y', 'key-192-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('neto numérico misturado com raiz explícita igual segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][2]=1&2=2', 'key-192-root'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {2:['2','1']} na primeira e {2:['1','2']} nesta
      // — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?2=1&2=2', 'key-192-root'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&[][][0]=1', 'key-192-leaf'), res3, next);
      res3.status(201).json({ ok: true });

      // O qs lê {0:['x','1']} na primeira e {0:['1','x']} nesta
      // — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&0=1', 'key-192-leaf'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-193: três ou quatro colchetes vazios com
    // descendente nomeado seguiam grafia distinta — o qs achata
    // os colchetes vazios e lê o mesmo req.query que o índice 0
    // explícito, e o retry reserializado recebia 409 em vez do
    // replay.
    it('três ou quatro colchetes vazios com descendente nomeado e índice 0 fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][a]=1&[][][][][b]=2&[][c]=3&tag[]=x&tag[]=y',
          'key-193-replay',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[c]=3&0[b]=2&0[a]=1&tag[0]=x&tag[1]=y', 'key-193-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('colchetes vazios profundos misturados com folha, numérico ou além da profundidade seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][a]=1&[][][]=2', 'key-193-leaf'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:[{a:'1'},'2']} na primeira e {0:['2',{a:'1'}]}
      // nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[a]=1&0=2', 'key-193-leaf'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][][2]=1&[][][][3]=3', 'key-193-numeric'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Descendente numérico canônico achata para a raiz no qs
      // ({'2':'1','3':'3'}), distinto de '0[2]'/'0[3]'
      // ({0:['1','3']}) — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[2]=1&0[3]=3', 'key-193-numeric'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][][][a]=1', 'key-193-depth'), res5, next);
      res5.status(201).json({ ok: true });

      // Cinco colchetes vazios + nomeado passa dos 5 grupos que o
      // qs lê ({0:{'[a]':'1'}}), distinto de '0[a]' ({0:{a:'1'}})
      // — payload distinto, 409 preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[a]=1', 'key-193-depth'), res6, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-194: três ou quatro colchetes vazios com
    // descendente numérico canônico seguiam grafia distinta —
    // o qs achata os colchetes vazios e lê o mesmo req.query
    // que a raiz explícita, e o retry reserializado recebia
    // 409 em vez do replay.
    it('três ou quatro colchetes vazios com descendente numérico e raiz explícita fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][2][a]=1&[][][][][3]=3&[][][4]=4&tag[]=x&tag[]=y',
          'key-194-replay',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?4=4&3=3&2[a]=1&tag[0]=x&tag[1]=y', 'key-194-replay'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('colchetes vazios profundos com numérico misturados ou além da profundidade seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&[][][][0]=1', 'key-194-leaf'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:['x','1']} na primeira e {0:['1','x']} nesta
      // — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[]=x&0=1', 'key-194-leaf'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][2]=1&2=2', 'key-194-explicit'), res3, next);
      res3.status(201).json({ ok: true });

      // O qs lê {2:['2','1']} na primeira e {2:['1','2']} nesta
      // — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?2=1&2=2', 'key-194-explicit'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][][][2]=1', 'key-194-depth'), res5, next);
      res5.status(201).json({ ok: true });

      // Cinco colchetes vazios + numérico passa dos 5 grupos que
      // o qs lê ({0:{'[2]':'1'}}), distinto de '2' ({'2':'1'})
      // — payload distinto, 409 preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?2=1', 'key-194-depth'), res6, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-195: cinco colchetes vazios com restante além da
    // profundidade seguiam grafia distinta — os vazios consomem
    // os 5 grupos que o qs lê e o restante vira chave literal
    // sob o índice 0, o mesmo req.query que a forma balanceada
    // explícita, e o retry reserializado recebia 409 em vez do
    // replay.
    it('cinco colchetes vazios além da profundidade e forma balanceada fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][][][][b]=2&[][][][][][]=3&[][c]=4&tag[]=x&tag[]=y',
          'key-195-replay',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[c]=4&0[[]]=3&0[[b]]=2&0[[a]]=1&tag[0]=x&tag[1]=y',
          'key-195-replay',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('cinco colchetes vazios com restante parcial ou sobrando seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][][][a][b=1', 'key-195-partial'), res1, next);
      res1.status(201).json({ ok: true });

      // O qs lê {0:{'[a][b':'1'}} na primeira e {0:{'[[a][b]':'1'}}
      // nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[[a][b]=1', 'key-195-partial'), res2, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][][][a]]=1', 'key-195-extra'), res3, next);
      res3.status(201).json({ ok: true });

      // O qs lê {0:{'[a]]':'1'}} na primeira e {0:{'[a]':'1'}}
      // nesta — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[[a]]=1', 'key-195-extra'), res4, next);
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?[][][][][][a]=1', 'key-195-plain'), res5, next);
      res5.status(201).json({ ok: true });

      // Cinco colchetes vazios + nomeado passa dos 5 grupos que o
      // qs lê ({0:{'[a]':'1'}}), distinto de '0[a]' ({0:{a:'1'}})
      // — payload distinto, 409 preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(req('/api/leads?0[a]=1', 'key-195-plain'), res6, next);
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-196: um a quatro colchetes vazios com descendente
    // além da profundidade seguiam grafia distinta — os vazios
    // consomem grupos dos 5 que o qs lê e o restante vira chave
    // literal sob o último grupo lido, o mesmo req.query que a
    // forma balanceada explícita, e o retry reserializado
    // recebia 409 em vez do replay.
    it('colchetes vazios com descendente além da profundidade e forma balanceada fazem replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][f][g][h][i]=2&[][2][j][k][l][m]=3&[][][][][3][n]=4&[][o]=5&tag[]=x&tag[]=y',
          'key-196-replay',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[o]=5&0[f][g][h][[i]]=2&0[a][b][c][d][[e]]=1&2[j][k][l][[m]]=3&3[[n]]=4&tag[0]=x&tag[1]=y',
          'key-196-replay',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);
    });

    it('colchetes vazios além da profundidade com restante parcial ou sobrando seguem distintos', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e][f=1', 'key-196-partial'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {0:{a:{b:{c:{d:{'[e][f':'1'}}}}}} na primeira e
      // {0:{a:{b:{c:{d:{'[[e][f]':'1'}}}}}} nesta — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][[e][f]=1', 'key-196-partial'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]]=1', 'key-196-extra'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // O qs lê {0:{a:{b:{c:{d:{'[e]]':'1'}}}}}} na primeira e
      // {0:{a:{b:{c:{d:{'[e]':'1'}}}}}} nesta — payload distinto,
      // 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][[e]]=1', 'key-196-extra'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1', 'key-196-plain'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Além dos 5 grupos que o qs lê o restante é chave literal
      // ('[e]'), distinto do descendente lido ('e') — payload
      // distinto, 409 preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][e]=1', 'key-196-plain'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-197: descendente além da profundidade misturado
    // com filho numérico/folha sequencial de raiz distinta
    // seguia grafia distinta — raízes distintas não interagem
    // no qs, é o mesmo req.query que a forma explícita, e o
    // retry reserializado recebia 409 em vez do replay.
    it('além da profundidade com mistura de raiz distinta faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][2]=x&[][][3]=y',
          'key-197-numeric',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][[e]]=1&2=x&3=y', 'key-197-numeric'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][2][a][b][c][d]=1&[]=x&[]=y', 'key-197-leaf'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?2[a][b][c][[d]]=1&0=x&1=y', 'key-197-leaf'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][2][a][b][c][d]=1&[][]=x&[][]=y', 'key-197-empty'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?2[a][b][c][[d]]=1&0=x&1=y', 'key-197-empty'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('além da profundidade com mistura na mesma raiz segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&[][0]=x', 'key-197-same'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê {0:[{a:...},'x']} na primeira e
      // {0:['x',{a:...}]} nesta — payload distinto, 409
      // preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][[e]]=1&0=x', 'key-197-same'),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[]=x&[]=y&[]=z',
          'key-197-reach',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Três folhas alcançam a raiz 2: {2:[{a:...},'z']} na
      // primeira e {2:['z',{a:...}]} nesta — 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?2[a][b][c][[d]]=1&0=x&1=y&2=z', 'key-197-reach'),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&[]=x', 'key-197-root0'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[a][b][c][d][[e]]=1&0=x', 'key-197-root0'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-198: mistura além da profundidade na mesma raiz
    // seguia grafia distinta — o qs funde descendente e folha
    // da raiz num array só, igual à forma aninhada explícita,
    // e o retry reserializado recebia 409 em vez do replay.
    it('além da profundidade com mistura na mesma raiz faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&[]=x&[]=y', 'key-198-leaf'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&1=y',
          'key-198-leaf',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[]=x&[]=y&[]=z',
          'key-198-reach',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&0=x&1=y&2[1]=z',
          'key-198-reach',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][][][][a]=1&[][0]=x', 'key-198-empty'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0][[a]]=1&0[1]=x', 'key-198-empty'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[]=x&[][][a][b][c][d]=1', 'key-198-first'),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][[d]]=1',
          'key-198-first',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folha entre descendentes além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[]=x&[][f][g][h][i][j]=2',
          'key-198-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê objeto na primeira (folha entre descendentes)
      // e array fundido nesta — payload distinto, 409
      // preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=x',
          'key-198-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&0=x', 'key-198-explicit'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Raiz explícita lê {0:['x',{a:...}]} e a forma aninhada
      // lê {0:[{a:...},'x']} — 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x',
          'key-198-explicit',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-199: mistura além da profundidade com folha da
    // raiz explícita seguia grafia distinta — o qs põe a folha
    // explícita primeiro no array fundido, igual à forma
    // aninhada explícita, e o retry reserializado recebia 409
    // em vez do replay.
    it('além da profundidade com raiz explícita faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&0=x&note=y', 'key-199-root'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&note=y',
          'key-199-root',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?2=x&[][2][a][b][c][d]=1', 'key-199-numeric'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1][a][b][c][[d]]=1',
          'key-199-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][][][][a]=1&0=x', 'key-199-empty'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0]=x&0[1][[a]]=1', 'key-199-empty'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('segunda folha explícita além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&0=x&0=y', 'key-199-two'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // O qs lê objeto na primeira (duas folhas explícitas) e
      // array fundido nesta — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0=y',
          'key-199-two',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&[0]=x', 'key-199-bracket'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // '[0]=x' depois do descendente lê [{a:...},'x'] e a
      // forma aninhada lê ['x',{a:...}] — 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1',
          'key-199-bracket',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-200: duas ou mais folhas explícitas da raiz com
    // descendente além da profundidade seguiam grafia distinta
    // — o qs lê objeto, igual à forma explícita com índices, e
    // o retry reserializado recebia 409 em vez do replay.
    it('duas folhas explícitas além da profundidade faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&0=x&0=y&note=z',
          'key-200-root',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&note=z',
          'key-200-root',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?2=x&2=y&[][2][a][b][c][d]=1', 'key-200-numeric'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1]=y&2[a][b][c][[d]]=1',
          'key-200-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][][][][][a]=1&0=x&0=y', 'key-200-empty'),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0]=x&0[1]=y&0[[a]]=1', 'key-200-empty'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('ordem das folhas explícitas além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&0=x&0=y', 'key-200-order'),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Valores trocados nos índices do objeto — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=y&0[1]=x&0[a][b][c][d][[e]]=1',
          'key-200-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?[][a][b][c][d][e]=1&0=x&[0]=y', 'key-200-bracket'),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1',
          'key-200-bracket',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-201: duas ou mais folhas numéricas idênticas da
    // raiz com descendente além da profundidade seguiam grafia
    // distinta — o qs lê objeto, igual à forma explícita com
    // índices, e o retry reserializado recebia 409 em vez do
    // replay.
    it('duas folhas numéricas idênticas além da profundidade faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y&note=z',
          'key-201-root',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&note=z',
          'key-201-root',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2]=x&[][2]=y&[][2][a][b][c][d]=1',
          'key-201-numeric',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1]=y&2[a][b][c][[d]]=1',
          'key-201-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][0]=x&[][][0]=y',
          'key-201-empty',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0]=x&0[1]=y&0[[a]]=1', 'key-201-empty'),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folhas numéricas de forma mista além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y',
          'key-201-mixed',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Forma mista lê array fundido no qs, não o objeto da
      // forma explícita — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1',
          'key-201-mixed',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y',
          'key-201-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Valores trocados nos índices do objeto — payload
      // distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=y&0[1]=x&0[a][b][c][d][[e]]=1',
          'key-201-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-202: duas folhas numéricas de forma mista com
    // descendente além da profundidade seguiam grafia distinta
    // — antes dele o qs lê objeto e com folha depois lê array
    // fundido, igual à forma explícita, e o retry
    // reserializado recebia 409 em vez do replay.
    it('duas folhas numéricas mistas além da profundidade faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&note=z',
          'key-202-root',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&note=z',
          'key-202-root',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][a][b][c][d][e]=1',
          'key-202-before',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1',
          'key-202-before',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][][2]=x&[][2]=y',
          'key-202-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[1]=x&2[2]=y',
          'key-202-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][0]=x&[][][0]=y',
          'key-202-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0][[a]]=1&0[1]=x&0[2]=y', 'key-202-empty'),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas numéricas mistas além da profundidade segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][][0]=z',
          'key-202-three',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Três folhas mistas fundem parte no objeto do
      // descendente no qs, não o array da forma explícita —
      // payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[3]=z',
          'key-202-three',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y',
          'key-202-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Valores trocados nos índices do array — payload
      // distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=y&0[2]=x',
          'key-202-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-203: três ou mais folhas numéricas mistas com
    // pelo menos duas antes do descendente além da
    // profundidade seguiam grafia distinta — o qs lê objeto
    // com índices agrupados por grafia, igual à forma
    // explícita, e o retry reserializado recebia 409 em vez
    // do replay.
    it('três folhas numéricas mistas além da profundidade faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][0]=z&[][a][b][c][d][e]=1&note=z',
          'key-203-root',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=z&0[2]=y&0[a][b][c][d][[e]]=1&note=z',
          'key-203-root',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][a][b][c][d][e]=1&[][0]=z',
          'key-203-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=z&0[2]=y&0[a][b][c][d][[e]]=1',
          'key-203-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2]=x&[][][2]=y&[][2]=z&[][2][a][b][c][d]=1',
          'key-203-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1]=z&2[2]=y&2[a][b][c][[d]]=1',
          'key-203-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][0]=z&[][][][][][a]=1',
          'key-203-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req('/api/leads?0[0]=x&0[1]=z&0[2]=y&0[[a]]=1', 'key-203-empty'),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas mistas com menos de duas antes do descendente segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][a][b][c][d][e]=1&[][][0]=y&[][0]=z',
          'key-203-before-one',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Uma folha só antes do descendente o qs lê array
      // fundido, não o objeto da forma explícita — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=z&0[2]=y&0[a][b][c][d][[e]]=1',
          'key-203-before-one',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][0]=z&[][a][b][c][d][e]=1',
          'key-203-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Valores trocados nos índices agrupados do objeto —
      // payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=z&0[1]=x&0[2]=y&0[a][b][c][d][[e]]=1',
          'key-203-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-204: dois ou mais descendentes além da
    // profundidade com uma única folha colidindo na raiz
    // seguiam grafia distinta — o qs lê objeto, igual à
    // forma explícita, e o retry reserializado recebia 409
    // em vez do replay.
    it('folha entre dois descendentes além da profundidade faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[]=x&[][f][g][h][i][j]=2&note=z',
          'key-204-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[f][g][h][i][[j]]=2&note=z',
          'key-204-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[]=x&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2',
          'key-204-before',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[f][g][h][i][[j]]=2',
          'key-204-before',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&0=x',
          'key-204-explicit',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[f][g][h][i][[j]]=2',
          'key-204-explicit',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[]=x&[]=y&[]=z&[][2][f][g][h][i]=2',
          'key-204-numeric',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0=x&1=y&2[0][a][b][c][[d]]=1&2[1]=z&2[f][g][h][[i]]=2',
          'key-204-numeric',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('array fundido e segunda folha explícita seguem distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[]=x&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2',
          'key-204-array',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Folha antes dos descendentes o qs lê objeto, não o
      // array com os dois descendentes no mesmo índice —
      // payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[1][f][g][h][i][j]=2',
          'key-204-array',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&0=x&0=y&[][f][g][h][i][j]=2',
          'key-204-two-explicit',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Segunda folha explícita o qs funde no objeto de
      // outra forma — payload distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[f][g][h][i][[j]]=2',
          'key-204-two-explicit',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-205: duas ou mais folhas explícitas ou
    // numéricas idênticas com dois descendentes além da
    // profundidade seguiam grafia distinta — o qs lê objeto,
    // igual à forma explícita, e o retry reserializado
    // recebia 409 em vez do replay.
    it('duas folhas da raiz com dois descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&0=x&0=y&[][f][g][h][i][j]=2&note=z',
          'key-205-explicit',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2&note=z',
          'key-205-explicit',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2]=x&[][2]=y&[][2][f][g][h][i]=2',
          'key-205-numeric',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1]=y&2[a][b][c][[d]]=1&2[f][g][h][[i]]=2',
          'key-205-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&0=x&0=y&0=z&[][][][][][b]=2',
          'key-205-deep-empty',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[2]=z&0[[a]]=1&0[[b]]=2',
          'key-205-deep-empty',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folha mista com dois descendentes segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&0=x&[][0]=y&[][f][g][h][i][j]=2',
          'key-205-mixed',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Mistura explícita/numérica o qs lê objeto de outra
      // forma — payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2',
          'key-205-mixed',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&0=x&0=y&[][f][g][h][i][j]=2',
          'key-205-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Ordem dos valores das folhas — payload distinto,
      // 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=y&0[1]=x&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2',
          'key-205-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-206: folhas numéricas mistas com dois
    // descendentes além da profundidade seguiam grafia
    // distinta — com duas folhas antes do primeiro
    // descendente o qs lê objeto agrupado por grafia, igual
    // à forma explícita, e o retry recebia 409 em vez do
    // replay.
    it('folhas mistas com dois descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&note=z',
          'key-206-mixed',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2&note=z',
          'key-206-mixed',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][a][b][c][d][e]=1&[][0]=z&[][f][g][h][i][j]=2',
          'key-206-grouped',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=z&0[2]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2',
          'key-206-grouped',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2]=x&[][][2]=y&[][2][a][b][c][d]=1&[][2][f][g][h][i]=2',
          'key-206-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1]=y&2[a][b][c][[d]]=1&2[f][g][h][[i]]=2',
          'key-206-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][][][][][a]=1&[][][][][][b]=2',
          'key-206-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[[a]]=1&0[[b]]=2',
          'key-206-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folhas mistas entre descendentes segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&[][f][g][h][i][j]=2',
          'key-206-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Folhas entre descendentes o qs lê com o primeiro
      // aninhado no índice 0 — payload distinto da forma
      // normal, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2',
          'key-206-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][0]=y&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2',
          'key-206-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Ordem dos valores das folhas — payload distinto,
      // 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=y&0[1]=x&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2',
          'key-206-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-207: exatamente duas folhas mistas com dois
    // descendentes e menos de duas antes do primeiro
    // seguiam grafia distinta — com folha entre o primeiro
    // e o segundo descendente o qs lê objeto igual à forma
    // explícita, e o retry recebia 409 em vez do replay.
    it('folhas mistas com folha entre descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][a][b][c][d][e]=1&[][][0]=y&[][f][g][h][i][j]=2&note=z',
          'key-207-mixed',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[f][g][h][i][[j]]=2&note=z',
          'key-207-mixed',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][f][g][h][i][j]=2&[][][0]=y',
          'key-207-between',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[f][g][h][i][[j]]=2',
          'key-207-between',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2]=x&[][2][a][b][c][d]=1&[][][2]=y&[][2][f][g][h][i]=2',
          'key-207-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1][a][b][c][[d]]=1&2[2]=y&2[f][g][h][[i]]=2',
          'key-207-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][][][][][a]=1&[][][0]=y&[][][][][][f]=2',
          'key-207-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][[a]]=1&0[2]=y&0[[f]]=2',
          'key-207-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folhas mistas sem folha entre descendentes segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][][0]=y',
          'key-207-after',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Uma folha antes e outra depois de todos o qs lê
      // array fundido — payload distinto do objeto, 409
      // preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[f][g][h][i][[j]]=2',
          'key-207-after',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][a][b][c][d][e]=1&[][][0]=y&[][f][g][h][i][j]=2',
          'key-207-order',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Ordem dos valores das folhas — payload distinto,
      // 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=y&0[1][a][b][c][d][e]=1&0[2]=x&0[f][g][h][i][[j]]=2',
          'key-207-order',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-208: exatamente duas folhas mistas depois de
    // todos os descendentes seguiam grafia distinta — o qs
    // lê array fundido igual à forma explícita, e o retry
    // recebia 409 em vez do replay.
    it('folhas mistas depois dos descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][][0]=y&note=z',
          'key-208-after',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=x&0[2]=y&note=z',
          'key-208-after',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2][f][g][h][i]=2&[][][2]=x&[][2]=y',
          'key-208-numeric',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][f][g][h][[i]]=2&2[1]=x&2[2]=y',
          'key-208-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][][][][f]=2&[][0]=x&[][][0]=y',
          'key-208-deep-empty',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][[f]]=2&0[1]=x&0[2]=y',
          'key-208-deep-empty',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('folhas mistas depois dos descendentes fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][][0]=y',
          'key-208-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas — payload distinto,
      // 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=y&0[2]=x',
          'key-208-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][][0]=y&[][0]=x&[][0]=z',
          'key-208-three',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Três folhas depois de todos com a ímpar antes das
      // repetidas seguem grafia distinta — 409 preservado
      // (a sequência com a ímpar entre as repetidas
      // converte na FIX-AUTH-210).
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][0]=x&0[0][1]=z&0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=y',
          'key-208-three',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-209: três folhas com a ímpar entre
    // descendentes seguiam grafia distinta — o qs lê
    // objeto igual à forma explícita, e o retry recebia
    // 409 em vez do replay.
    it('três folhas com ímpar entre descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&[][0]=z&[][f][g][h][i][j]=2&note=ok',
          'key-209-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[1]=y&0[0][1]=z&0[f][g][h][i][[j]]=2&note=ok',
          'key-209-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2]=x&[][][2]=y&[][2]=z&[][2][f][g][h][i]=2',
          'key-209-numeric',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][0]=x&2[1]=y&2[0][1]=z&2[f][g][h][[i]]=2',
          'key-209-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][0]=x&[][][0]=y&[][0]=z&[][][][][][f]=2',
          'key-209-deep-empty',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][0]=x&0[1]=y&0[0][1]=z&0[[f]]=2',
          'key-209-deep-empty',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas com ímpar entre descendentes fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-209-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas da grafia repetida —
      // payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=z&0[1]=y&0[0][1]=x&0[f][g][h][i][[j]]=2',
          'key-209-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][][0]=y&[][0]=z',
          'key-209-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Folha ímpar depois de todos os descendentes lê
      // array fundido — segue grafia distinta, 409
      // preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[1]=y&0[0][1]=z&0[f][g][h][i][[j]]=2',
          'key-209-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-210: três folhas com a ímpar depois de
    // todos os descendentes seguiam grafia distinta — o
    // qs lê array fundido igual à forma explícita
    // aninhada, e o retry recebia 409 em vez do replay.
    it('três folhas com ímpar depois dos descendentes faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][][0]=y&[][0]=z&note=ok',
          'key-210-after',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=x&0[1]=y&0[0][1]=z&note=ok',
          'key-210-after',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2][f][g][h][i]=2&[][2]=x&[][][2]=y&[][2]=z',
          'key-210-numeric',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][f][g][h][[i]]=2&2[0][0]=x&2[1]=y&2[0][1]=z',
          'key-210-numeric',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][][][][f]=2&[][0]=x&[][][0]=y&[][0]=z',
          'key-210-deep-empty',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][[f]]=2&0[0][0]=x&0[1]=y&0[0][1]=z',
          'key-210-deep-empty',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas com ímpar depois dos descendentes fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][][0]=y&[][0]=z',
          'key-210-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas da grafia repetida —
      // payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=z&0[1]=y&0[0][1]=x',
          'key-210-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][][0]=y&[][0]=x&[][0]=z',
          'key-210-odd-first',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Folha ímpar antes das repetidas depois de todos
      // os descendentes lê array fundido na ordem dos
      // pares — segue grafia distinta, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=x&0[1]=y&0[0][1]=z',
          'key-210-odd-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-211: três folhas com as duas primeiras da
    // mesma grafia e a ímpar por último seguiam grafia
    // distinta — o qs lê igual à forma explícita
    // aninhada, e o retry recebia 409 em vez do replay.
    it('três folhas com repetidas primeiro e ímpar por último faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][][0]=z&[][f][g][h][i][j]=2&note=ok',
          'key-211-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=y&0[1]=z&0[f][g][h][i][[j]]=2&note=ok',
          'key-211-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][0]=y&[][][0]=z',
          'key-211-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=x&0[0][1]=y&0[1]=z',
          'key-211-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2]=x&[][2]=y&[][][2]=z&[][2][f][g][h][i]=2',
          'key-211-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][0]=x&2[0][1]=y&2[1]=z&2[f][g][h][[i]]=2',
          'key-211-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][0]=x&[][0]=y&[][][0]=z&[][][][][][f]=2',
          'key-211-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][0]=x&0[0][1]=y&0[1]=z&0[[f]]=2',
          'key-211-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas com repetidas primeiro fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][][0]=z&[][f][g][h][i][j]=2',
          'key-211-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas da grafia repetida —
      // payload distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=y&0[0][1]=x&0[1]=z&0[f][g][h][i][[j]]=2',
          'key-211-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=z&[][0]=x&[][0]=y&[][f][g][h][i][j]=2',
          'key-211-odd-first',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Folha ímpar primeiro e repetidas depois lê objeto
      // na ordem dos pares — segue grafia distinta, 409
      // preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=y&0[1]=z&0[f][g][h][i][[j]]=2',
          'key-211-odd-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-212: três folhas com a ímpar primeiro e as
    // repetidas depois seguiam grafia distinta — o qs lê
    // igual à forma explícita, e o retry recebia 409 em
    // vez do replay.
    it('três folhas com ímpar primeiro e repetidas depois faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2&note=ok',
          'key-212-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2&note=ok',
          'key-212-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][][0]=x&[][0]=y&[][0]=z',
          'key-212-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=x&0[2]=y&0[3]=z',
          'key-212-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][][2]=x&[][2]=y&[][2]=z&[][2][f][g][h][i]=2',
          'key-212-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[1]=x&2[2]=y&2[3]=z&2[f][g][h][[i]]=2',
          'key-212-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][0]=x&[][0]=y&[][0]=z&[][][][][][f]=2',
          'key-212-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[1]=x&0[2]=y&0[3]=z&0[[f]]=2',
          'key-212-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res9 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&[][][0]=z&[][f][g][h][i][j]=2',
          'key-212-swapped',
        ),
        res9,
        next,
      );
      res9.status(201).json({ ok: true });

      const res10 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-212-swapped',
        ),
        res10,
        next,
      );
      expect(next).toHaveBeenCalledTimes(5);
      expect(res10.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas com ímpar primeiro fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-212-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas repetidas — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=z&0[3]=y&0[f][g][h][i][[j]]=2',
          'key-212-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][f][g][h][i][j]=2&[][0]=y&[][0]=z',
          'key-212-deep-between',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Descendente entre a ímpar e a primeira repetida
      // funde parte das folhas no objeto dele — segue
      // grafia distinta, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-212-deep-between',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=y&[][0]=z',
          'key-212-odd-before-deep',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Ímpar antes dos descendentes com dois deles antes
      // das repetidas funde folhas e descendentes em
      // arrays aninhados — segue grafia distinta, 409
      // preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-212-odd-before-deep',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-213: três folhas com a ímpar sozinha antes
    // do primeiro descendente seguiam grafia distinta — o
    // qs lê igual à forma explícita, e o retry recebia
    // 409 em vez do replay.
    it('três folhas com ímpar antes do descendente faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][a][b][c][d][e]=1&[][0]=y&[][0]=z&[][f][g][h][i][j]=2&note=ok',
          'key-213-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2&note=ok',
          'key-213-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][a][b][c][d][e]=1&[][0]=y&[][f][g][h][i][j]=2&[][0]=z',
          'key-213-second-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-213-second-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][2]=x&[][2][a][b][c][d]=1&[][2]=y&[][2]=z&[][2][f][g][h][i]=2',
          'key-213-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0]=x&2[1][a][b][c][[d]]=1&2[2]=y&2[3]=z&2[f][g][h][[i]]=2',
          'key-213-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][][][][][a]=1&[][0]=y&[][0]=z&[][][][][][f]=2',
          'key-213-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][[a]]=1&0[2]=y&0[3]=z&0[[f]]=2',
          'key-213-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res9 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][0]=x&[][a][b][c][d][e]=1&[][][0]=y&[][][0]=z&[][f][g][h][i][j]=2',
          'key-213-swapped',
        ),
        res9,
        next,
      );
      res9.status(201).json({ ok: true });

      const res10 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-213-swapped',
        ),
        res10,
        next,
      );
      expect(next).toHaveBeenCalledTimes(5);
      expect(res10.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('três folhas com ímpar antes do descendente fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][a][b][c][d][e]=1&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-213-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas repetidas — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=z&0[3]=y&0[f][g][h][i][[j]]=2',
          'key-213-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=x&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=y&[][0]=z',
          'key-213-two-deep-before',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Dois descendentes antes da primeira repetida
      // fundem folhas e descendentes em arrays aninhados
      // — segue grafia distinta, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&0[f][g][h][i][[j]]=2',
          'key-213-two-deep-before',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-214: quatro folhas, três da mesma grafia e
    // uma ímpar não-primeira depois do primeiro
    // descendente, seguiam grafia distinta — o qs lê igual
    // à forma explícita aninhada, e o retry recebia 409 em
    // vez do replay.
    it('quatro folhas com três repetidas e ímpar faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][0]=z&[][][0]=w&[][f][g][h][i][j]=2&note=ok',
          'key-214-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=y&0[0][2]=z&0[1]=w&0[f][g][h][i][[j]]=2&note=ok',
          'key-214-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][0]=y&[][0]=z&[][][0]=w',
          'key-214-after',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=x&0[0][1]=y&0[0][2]=z&0[1]=w',
          'key-214-after',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2]=x&[][2]=y&[][2]=z&[][][2]=w&[][2][f][g][h][i]=2',
          'key-214-numeric',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][0]=x&2[0][1]=y&2[0][2]=z&2[1]=w&2[f][g][h][[i]]=2',
          'key-214-numeric',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][0]=x&[][0]=y&[][][0]=z&[][0]=w&[][][][][][f]=2',
          'key-214-deep-empty',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][0]=x&0[0][1]=y&0[1]=z&0[0][2]=w&0[[f]]=2',
          'key-214-deep-empty',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res9 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][][0]=z&[][][0]=w&[][f][g][h][i][j]=2',
          'key-214-swapped',
        ),
        res9,
        next,
      );
      res9.status(201).json({ ok: true });

      const res10 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[1]=y&0[0][1]=z&0[0][2]=w&0[f][g][h][i][[j]]=2',
          'key-214-swapped',
        ),
        res10,
        next,
      );
      expect(next).toHaveBeenCalledTimes(5);
      expect(res10.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('quatro folhas com três repetidas e ímpar fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][0]=z&[][][0]=w&[][f][g][h][i][j]=2',
          'key-214-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas repetidas — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=y&0[0][1]=x&0[0][2]=z&0[1]=w&0[f][g][h][i][[j]]=2',
          'key-214-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][0]=z&[][0]=w&[][f][g][h][i][j]=2',
          'key-214-odd-first',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Folha ímpar primeiro não lê a forma aninhada da
      // 214 (repetidas no objeto do índice 0) — payload
      // distinto, 409 preservado; a forma dela é a da
      // FIX-AUTH-215.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=y&0[0][1]=z&0[0][2]=w&0[1]=x&0[f][g][h][i][[j]]=2',
          'key-214-odd-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-215: quatro folhas, três da mesma grafia e
    // a ímpar primeiro, seguiam grafia distinta — o qs lê
    // igual à forma explícita, e o retry recebia 409 em
    // vez do replay.
    it('quatro folhas com ímpar primeiro faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=w&[][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2&note=ok',
          'key-215-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=w&0[2]=x&0[3]=y&0[4]=z&0[f][g][h][i][[j]]=2&note=ok',
          'key-215-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=w&[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-215-odd-before',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=w&0[1][a][b][c][d][e]=1&0[2]=x&0[3]=y&0[4]=z&0[f][g][h][i][[j]]=2',
          'key-215-odd-before',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][][0]=w&[][0]=x&[][0]=y&[][0]=z',
          'key-215-after',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[1]=w&0[2]=x&0[3]=y&0[4]=z',
          'key-215-after',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][][2]=w&[][2]=x&[][2]=y&[][2]=z&[][2][f][g][h][i]=2',
          'key-215-numeric',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[1]=w&2[2]=x&2[3]=y&2[4]=z&2[f][g][h][[i]]=2',
          'key-215-numeric',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res9 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][0]=w&[][][0]=x&[][][0]=y&[][][0]=z&[][][][][][f]=2',
          'key-215-deep-empty',
        ),
        res9,
        next,
      );
      res9.status(201).json({ ok: true });

      const res10 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[1]=w&0[2]=x&0[3]=y&0[4]=z&0[[f]]=2',
          'key-215-deep-empty',
        ),
        res10,
        next,
      );
      expect(next).toHaveBeenCalledTimes(5);
      expect(res10.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('quatro folhas com ímpar primeiro fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=w&[][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-215-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas repetidas — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=w&0[2]=y&0[3]=x&0[4]=z&0[f][g][h][i][[j]]=2',
          'key-215-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=w&[][f][g][h][i][j]=2&[][0]=x&[][0]=y&[][0]=z',
          'key-215-deep-between',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Descendente entre a ímpar e a primeira repetida
      // funde folhas e descendentes em arrays aninhados
      // — segue grafia distinta, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[1]=w&0[2]=x&0[3]=y&0[4]=z&0[f][g][h][i][[j]]=2',
          'key-215-deep-between',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][0]=w&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&[][0]=y&[][0]=z',
          'key-215-two-deep-before',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      // Dois descendentes antes da primeira repetida com
      // a ímpar antes deles idem — segue grafia distinta,
      // 409 preservado.
      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0]=w&0[1][a][b][c][d][e]=1&0[2]=x&0[3]=y&0[4]=z&0[f][g][h][i][[j]]=2',
          'key-215-two-deep-before',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.status).toHaveBeenCalledWith(409);
    });

    // FIX-AUTH-216: cinco folhas, quatro da mesma grafia
    // e a ímpar não-primeira, seguiam grafia distinta — o
    // qs lê igual à forma explícita aninhada, e o retry
    // recebia 409 em vez do replay.
    it('cinco folhas com ímpar não-primeira faz replay', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=v&[][0]=x&[][0]=y&[][0]=z&[][][0]=w&[][f][g][h][i][j]=2&note=ok',
          'key-216-between',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=v&0[0][1]=x&0[0][2]=y&0[0][3]=z&0[1]=w&0[f][g][h][i][[j]]=2&note=ok',
          'key-216-between',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
      expect(res2.status).toHaveBeenCalledWith(201);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=v&[][0]=x&[][][0]=w&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-216-middle',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=v&0[0][1]=x&0[0][2]=y&0[0][3]=z&0[1]=w&0[f][g][h][i][[j]]=2',
          'key-216-middle',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res5 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=v&[][0]=x&[][0]=y&[][0]=z&[][][0]=w',
          'key-216-after',
        ),
        res5,
        next,
      );
      res5.status(201).json({ ok: true });

      const res6 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&0[0][0]=v&0[0][1]=x&0[0][2]=y&0[0][3]=z&0[1]=w',
          'key-216-after',
        ),
        res6,
        next,
      );
      expect(next).toHaveBeenCalledTimes(3);
      expect(res6.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res7 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][2][a][b][c][d]=1&[][2]=v&[][2]=x&[][2]=y&[][2]=z&[][][2]=w&[][2][f][g][h][i]=2',
          'key-216-numeric',
        ),
        res7,
        next,
      );
      res7.status(201).json({ ok: true });

      const res8 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?2[0][a][b][c][[d]]=1&2[0][0]=v&2[0][1]=x&2[0][2]=y&2[0][3]=z&2[1]=w&2[f][g][h][[i]]=2',
          'key-216-numeric',
        ),
        res8,
        next,
      );
      expect(next).toHaveBeenCalledTimes(4);
      expect(res8.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');

      const res9 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][][][][][a]=1&[][][0]=v&[][][0]=x&[][][0]=y&[][][0]=z&[][0]=w&[][][][][][f]=2',
          'key-216-deep-empty',
        ),
        res9,
        next,
      );
      res9.status(201).json({ ok: true });

      const res10 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][[a]]=1&0[0][0]=v&0[0][1]=x&0[0][2]=y&0[0][3]=z&0[1]=w&0[[f]]=2',
          'key-216-deep-empty',
        ),
        res10,
        next,
      );
      expect(next).toHaveBeenCalledTimes(5);
      expect(res10.set).toHaveBeenCalledWith('X-Idempotent-Replay', 'true');
    });

    it('cinco folhas fora do caso segue distinto', () => {
      __resetIdempotencyStoreForTests();
      const next = vi.fn();
      const req = (originalUrl: string, key: string) =>
        makeReq({
          method: 'POST',
          originalUrl,
          body: { name: 'A' },
          get: (name: string) =>
            name.toLowerCase() === 'x-idempotency-key' ? key : undefined,
        });

      const res1 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][0]=v&[][0]=x&[][0]=y&[][0]=z&[][][0]=w&[][f][g][h][i][j]=2',
          'key-216-order',
        ),
        res1,
        next,
      );
      res1.status(201).json({ ok: true });

      // Ordem dos valores das folhas repetidas — payload
      // distinto, 409 preservado.
      const res2 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=v&0[0][2]=y&0[0][3]=z&0[1]=w&0[f][g][h][i][[j]]=2',
          'key-216-order',
        ),
        res2,
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(res2.status).toHaveBeenCalledWith(409);

      const res3 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?[][a][b][c][d][e]=1&[][][0]=w&[][0]=v&[][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2',
          'key-216-odd-first',
        ),
        res3,
        next,
      );
      res3.status(201).json({ ok: true });

      // Folha ímpar primeiro não lê a forma aninhada da
      // 216 (repetidas no objeto do índice 0) — payload
      // distinto, 409 preservado.
      const res4 = makeRes();
      idempotencyKeyMiddleware(
        req(
          '/api/leads?0[0][a][b][c][d][e]=1&0[0][0]=v&0[0][1]=x&0[0][2]=y&0[0][3]=z&0[1]=w&0[f][g][h][i][[j]]=2',
          'key-216-odd-first',
        ),
        res4,
        next,
      );
      expect(next).toHaveBeenCalledTimes(2);
      expect(res4.status).toHaveBeenCalledWith(409);
    });
  });
});
