import { describe, it, expect, vi } from 'vitest';
import { validateRequest } from '@/shared/middlewares/validateRequest';
import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';

describe('validateRequest Middleware', () => {
  const schema = z.object({
    name: z.string().min(1),
  });
  const middleware = validateRequest(schema);

  it('should call next if validation passes', async () => {
    const req = { body: { name: 'Test' } } as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    await middleware(req, res, next);
    expect(next).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalledWith(expect.any(Error));
  });

  it('should call next with error if validation fails', async () => {
    const req = { body: { name: '' } } as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    await middleware(req, res, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  // FIX-AUTH-106: config inválida falha na construção, nunca fail-open
  it.each([
    ['config vazia', {}],
    ['chave desconhecida', { boddy: schema }],
    ['segmento não-Zod', { body: { parseAsync: 'x' } }],
    ['segmento nulo', { params: null }],
    ['null', null],
    ['undefined', undefined],
    ['array', [schema]],
    ['schema forjado', { parseAsync: 'x', safeParse: 'y' }],
    // FIX-AUTH-110: forjado com funções passava no duck-typing e não
    // validava nada (parseAsync identidade)
    ['schema forjado com funções', { parseAsync: async (v: unknown) => v, safeParse: () => ({ success: true }) }],
    ['segmento forjado com funções', { body: { parseAsync: async (v: unknown) => v, safeParse: () => ({ success: true }) } }],
    // FIX-AUTH-108: chave conhecida só com undefined não valida nada
    ['só body undefined', { body: undefined }],
    ['todos undefined', { body: undefined, query: undefined, params: undefined }],
  ])('rejeita na construção: %s', (_name, config) => {
    expect(() => validateRequest(config as any)).toThrow(TypeError);
  });

  // FIX-AUTH-109: mutar a config após a construção não desliga nem troca
  // a validação conferida no boot
  it.each([
    ['segmento apagado', (config: any) => { config.body = undefined; }],
    ['segmento trocado por permissivo', (config: any) => { config.body = z.any(); }],
  ])('ignora mutação pós-construção: %s', async (_name, mutate) => {
    const config: any = { body: schema };
    const mw = validateRequest(config);
    mutate(config);
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  // FIX-AUTH-111: getter na config devolvia schema válido na conferência
  // e permissivo/undefined na releitura do snapshot (TOCTOU)
  it.each([
    ['permissivo na releitura', z.any()],
    ['undefined na releitura', undefined],
  ])('lê o segmento uma única vez: getter %s', async (_name, later) => {
    let reads = 0;
    const config: any = {};
    Object.defineProperty(config, 'body', {
      enumerable: true,
      get: () => (++reads === 1 ? schema : later),
    });
    const mw = validateRequest(config);
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  // FIX-AUTH-112: trocar parseAsync do schema após a construção não
  // desliga a validação conferida
  it.each([
    ['schema único', (s: any) => validateRequest(s)],
    ['segmento body', (s: any) => validateRequest({ body: s })],
  ])('ignora monkey-patch de parseAsync pós-construção: %s', async (_name, build) => {
    const localSchema: any = z.object({ name: z.string().min(1) });
    const mw = build(localSchema);
    localSchema.parseAsync = async (v: unknown) => v;
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  it('aceita segmento válido ao lado de undefined', async () => {
    const mw = validateRequest({ body: schema, query: undefined });
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  it('aceita config multi-segmento válida e valida params', async () => {
    const mw = validateRequest({ params: z.object({ id: z.string().min(1) }) });
    const req = { params: { id: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  // FIX-AUTH-107: falha em segmento posterior não deixa params/query
  // coagidos na requisição (sem mutação parcial)
  it('não muta params/query quando body falha', async () => {
    const mw = validateRequest({
      params: z.object({ id: z.coerce.number() }),
      query: z.object({ page: z.coerce.number() }),
      body: z.object({ name: z.string().min(1) }),
    });
    const req = {
      params: { id: '42' },
      query: { page: '2' },
      body: { name: '' },
    } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
    expect(req.params).toEqual({ id: '42' });
    expect(req.query).toEqual({ page: '2' });
    expect(req.body).toEqual({ name: '' });
  });

  it('aplica todos os segmentos coagidos quando tudo valida', async () => {
    const mw = validateRequest({
      params: z.object({ id: z.coerce.number() }),
      query: z.object({ page: z.coerce.number() }),
      body: z.object({ name: z.string().min(1) }),
    });
    const req = {
      params: { id: '42' },
      query: { page: '2' },
      body: { name: 'ok' },
    } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.params).toEqual({ id: 42 });
    expect(req.query).toEqual({ page: 2 });
    expect(req.body).toEqual({ name: 'ok' });
  });

  // FIX-AUTH-113/114: parseAsync trocado na instância antes da
  // construção é ignorado — o parser capturado é o legítimo do Zod,
  // inclusive quando a função permissiva se chama `_parseAsync` e é
  // bindada, com o mesmo nome `bound _parseAsync` do bound legítimo
  it.each([
    ['schema único', (s: any) => validateRequest(s)],
    ['segmento body', (s: any) => validateRequest({ body: s })],
  ])('ignora parseAsync trocado antes da construção: %s', async (_name, build) => {
    const patched = z.object({ name: z.string().min(1) });
    (patched as any).parseAsync = async (value: unknown) => value;
    const mw = build(patched);
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });

  // FIX-AUTH-115: trocar def/shape/check do schema após a construção
  // fazia o parser capturado validar com o schema trocado; divergência
  // do grafo conferido nega fail-closed
  it.each([
    ['shape trocado', (s: any) => { s.def.shape.name = z.any(); }],
    ['def trocado', (s: any) => { s.def = z.any().def; }],
    ['check removido', (s: any) => { s.def.shape.name.def.checks.length = 0; }],
  ])('recusa schema alterado após a construção: %s', async (_name, mutate) => {
    const localSchema: any = z.object({ name: z.string().min(1) });
    const mw = validateRequest(localSchema);
    mutate(localSchema);
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
    expect(req.body).toEqual({ name: '' });
  });

  // FIX-AUTH-116: acrescentar chave/item novo após a construção não
  // divergia de nenhuma entrada registrada na FIX-AUTH-115 — campo
  // nunca conferido entrava no body validado
  it.each([
    ['campo novo no shape', (s: any) => { s.def.shape.admin = z.any().optional(); }],
    ['chave nova no def', (s: any) => { s.def.extra = z.any(); }],
    ['check novo no array', (s: any) => { s.def.shape.name.def.checks.push(s.def.shape.name.def.checks[0]); }],
  ])('recusa acréscimo ao schema após a construção: %s', async (_name, mutate) => {
    const localSchema: any = z.object({ name: z.string().min(1) });
    const mw = validateRequest(localSchema);
    mutate(localSchema);
    const req = { body: { name: 'ok', admin: true } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
    expect(req.body).toEqual({ name: 'ok', admin: true });
  });

  it('schema íntegro segue validando em requisições repetidas', async () => {
    const mw = validateRequest(z.object({ name: z.string().min(1) }));
    for (const body of [{ name: 'ok' }, { name: 'ok' }, { name: '' }]) {
      const req = { body } as unknown as Request;
      const next = vi.fn() as NextFunction;
      await mw(req, {} as Response, next);
      if (body.name) {
        expect(next).toHaveBeenCalledWith();
      } else {
        expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
      }
    }
  });

  it.each([
    ['schema único', (s: any) => validateRequest(s)],
    ['segmento body', (s: any) => validateRequest({ body: s })],
  ])('ignora bound _parseAsync forjado antes da construção: %s', async (_name, build) => {
    const patched = z.object({ name: z.string().min(1) });
    const fake = async function _parseAsync(value: unknown) {
      return value;
    };
    (patched as any).parseAsync = fake.bind(patched);
    const mw = build(patched);
    const req = { body: { name: '' } } as unknown as Request;
    const next = vi.fn() as NextFunction;
    await mw(req, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(z.ZodError));
  });
  // FIX-AUTH-121: segmento atrás de accessor em req (req.query
  // getter-only do Express 5 devolve objeto novo a cada leitura) fazia
  // o fallback in-place mutar objetos efêmeros e chamar next() de
  // sucesso — o handler relia o getter com o valor cru, sem coerção
  // nem strip do schema
  it('instala query validada atrás de getter que devolve objeto novo', async () => {
    const mw = validateRequest({
      query: z.object({ page: z.coerce.number() }),
    });
    const req: any = {};
    Object.defineProperty(req, 'query', {
      enumerable: true,
      configurable: true,
      get: () => ({ page: '2', admin: 'true' }),
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.query).toEqual({ page: 2 });
  });

  it('instala body validado atrás de setter que ignora a atribuição', async () => {
    const mw = validateRequest(z.object({ name: z.string().min(1) }));
    const raw = { name: 'ok', admin: true };
    const req: any = {};
    Object.defineProperty(req, 'body', {
      enumerable: true,
      configurable: true,
      get: () => raw,
      set: () => undefined,
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.body).toEqual({ name: 'ok' });
  });

  it('nega quando o validado não pode ser instalado (getter não-configurável, objeto novo)', async () => {
    const mw = validateRequest({
      query: z.object({ page: z.coerce.number() }),
    });
    const req: any = {};
    Object.defineProperty(req, 'query', {
      enumerable: true,
      configurable: false,
      get: () => ({ page: '2' }),
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
  });

  // FIX-AUTH-122: falha de instalação em segmento posterior não
  // deixa os anteriores instalados/coagidos (mutação parcial)
  it('não instala params/body quando query não pode ser instalada', async () => {
    const mw = validateRequest({
      params: z.object({ id: z.coerce.number() }),
      query: z.object({ page: z.coerce.number() }),
      body: z.object({ name: z.string().min(1) }),
    });
    const req: any = {
      params: { id: '42' },
      body: { name: 'ok', admin: true },
    };
    Object.defineProperty(req, 'query', {
      enumerable: true,
      configurable: false,
      get: () => ({ page: '2' }),
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
    expect(req.params).toEqual({ id: '42' });
    expect(req.body).toEqual({ name: 'ok', admin: true });
  });

  it('não instala params/query quando body não pode ser instalado', async () => {
    const mw = validateRequest({
      params: z.object({ id: z.coerce.number() }),
      query: z.object({ page: z.coerce.number() }),
      body: z.object({ name: z.string().min(1) }),
    });
    const req: any = {
      params: { id: '42' },
      query: { page: '2' },
    };
    Object.defineProperty(req, 'body', {
      enumerable: true,
      configurable: false,
      get: () => ({ name: 'ok', admin: true }),
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith(expect.any(TypeError));
    expect(req.params).toEqual({ id: '42' });
    expect(req.query).toEqual({ page: '2' });
  });

  it('instala todos os segmentos quando todos são instaláveis', async () => {
    const mw = validateRequest({
      params: z.object({ id: z.coerce.number() }),
      query: z.object({ page: z.coerce.number() }),
      body: z.object({ name: z.string().min(1) }),
    });
    const req: any = {
      params: { id: '42' },
      body: { name: 'ok', admin: true },
    };
    Object.defineProperty(req, 'query', {
      enumerable: true,
      configurable: true,
      get: () => ({ page: '2', admin: 'true' }),
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.params).toEqual({ id: 42 });
    expect(req.query).toEqual({ page: 2 });
    expect(req.body).toEqual({ name: 'ok' });
  });

  it('schema transform/pipe valida em requisições repetidas (JIT)', async () => {
    const schema = z.object({
      cnpj: z.string().transform((v) => v.replace(/\D/g, '')).pipe(z.string().min(14)),
      email: z.string().transform((v) => v.trim().toLowerCase()).pipe(z.string().email()),
      status: z.string().default('ativo'),
    });
    const mw = validateRequest({ body: schema });
    void schema.partial();
    for (let i = 0; i < 2; i++) {
      const req: any = { body: { cnpj: '12.345.678/0001-90', email: ' A@B.COM ' } };
      const next = vi.fn() as NextFunction;
      await mw(req as Request, {} as Response, next);
      expect(next).toHaveBeenCalledWith();
      expect(req.body).toEqual({ cnpj: '12345678000190', email: 'a@b.com', status: 'ativo' });
    }
  });

  it('muta in-place objeto estável atrás de getter não-configurável', async () => {
    const mw = validateRequest({
      query: z.object({ page: z.coerce.number() }),
    });
    const stable: any = { page: '2', admin: 'true' };
    const req: any = {};
    Object.defineProperty(req, 'query', {
      enumerable: true,
      configurable: false,
      get: () => stable,
    });
    const next = vi.fn() as NextFunction;
    await mw(req as Request, {} as Response, next);
    expect(next).toHaveBeenCalledWith();
    expect(req.query).toEqual({ page: 2 });
  });
});
