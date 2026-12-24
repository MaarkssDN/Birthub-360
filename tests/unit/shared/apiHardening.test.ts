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
          error: expect.objectContaining({ code: 'RATE_LIMIT_EXCEEDED' }),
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
  });
});
