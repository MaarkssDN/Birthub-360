import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockEnv: { PLATFORM_OPERATOR_TOKEN?: string; NODE_ENV: string } = {
  PLATFORM_OPERATOR_TOKEN: undefined,
  NODE_ENV: 'test',
};

vi.mock('@/config/env', () => ({ env: mockEnv }));

const { requirePlatformOperator, isPlatformOperatorTokenConfigured, isValidPlatformOperatorToken } =
  await import('@/shared/middlewares/requirePlatformOperator');

function buildReqRes(
  opts: {
    header?: string | string[];
    query?: string;
    cookie?: string;
    rawCookie?: string;
  } = {},
) {
  const req: any = {
    headers: {
      ...(opts.header !== undefined ? { 'x-platform-operator-token': opts.header } : {}),
      ...(opts.rawCookie
        ? { cookie: opts.rawCookie }
        : opts.cookie
          ? { cookie: `platform_operator_token=${opts.cookie}` }
          : {}),
    },
    query: opts.query ? { operator_token: opts.query } : {},
  };
  const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn(), cookie: vi.fn() };
  const next = vi.fn();
  return { req, res, next };
}

describe('requirePlatformOperator (SEC-001/SEC-002)', () => {
  beforeEach(() => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = undefined;
    mockEnv.NODE_ENV = 'test';
    vi.clearAllMocks();
  });

  it('sem PLATFORM_OPERATOR_TOKEN configurado: nega por padrão (fail-closed), mesmo sem tentar nenhum token', () => {
    const { req, res, next } = buildReqRes();

    requirePlatformOperator(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
  });

  it('token configurado, nenhum apresentado: 403', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes();

    requirePlatformOperator(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('token errado no header: 403 — não vaza se chegou perto de acertar', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ header: 'super-secret-operator-token-VALUX' });

    requirePlatformOperator(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('token correto via header: passa e seta cookie de conveniência', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ header: 'super-secret-operator-token-value' });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
    expect(res.cookie).toHaveBeenCalledWith(
      'platform_operator_token',
      'super-secret-operator-token-value',
      expect.objectContaining({ httpOnly: true, sameSite: 'strict' }),
    );
  });

  it('token via query param é ignorado (vazamento em logs/Referer): 403', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ query: 'super-secret-operator-token-value' });

    requirePlatformOperator(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('token correto via cookie já setado numa requisição anterior: passa e NÃO reseta o cookie', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ cookie: 'super-secret-operator-token-value' });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('em produção, o cookie de conveniência é setado com secure:true', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    mockEnv.NODE_ENV = 'production';
    const { req, res, next } = buildReqRes({ header: 'super-secret-operator-token-value' });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).toHaveBeenCalledWith(
      'platform_operator_token',
      'super-secret-operator-token-value',
      expect.objectContaining({ secure: true }),
    );
  });

  // FIX-AUTH-49: precedência header × cookie e parse do cookie cru — ramos
  // que nenhum caso acima exercitava.
  it('header errado tem precedência sobre cookie correto: 403, sem cair para o cookie', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({
      header: 'token-errado',
      cookie: 'super-secret-operator-token-value',
    });

    requirePlatformOperator(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('header vazio cai para o cookie correto: passa sem resetar o cookie', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({
      header: '',
      cookie: 'super-secret-operator-token-value',
    });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('header repetido (array) não é candidato: vale o cookie correto', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({
      header: ['super-secret-operator-token-value'],
      cookie: 'super-secret-operator-token-value',
    });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('cookie com percent-encoding malformado: 403 sem lançar', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ rawCookie: 'platform_operator_token=%E0%A4%A' });

    expect(() => requirePlatformOperator(req, res, next)).not.toThrow();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('cookie do operador entre outros cookies e parte sem "=": parse encontra o valor', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({
      rawCookie:
        'tema=escuro; parte-sem-igual; platform_operator_token=super-secret-operator-token-value; outro=1',
    });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  it('valor do cookie contendo "=" é lido inteiro após o primeiro separador', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'tok=en=valor';
    const { req, res, next } = buildReqRes({ rawCookie: 'platform_operator_token=tok=en=valor' });

    requirePlatformOperator(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.cookie).not.toHaveBeenCalled();
  });

  // FIX-AUTH-99: contexto malformado nega fail-closed sem lançar, e o
  // cookie de conveniência que lança não bloqueia operador já validado.
  it('headers ausentes/não-objeto negam 403 sem lançar', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    for (const headers of [undefined, null, 'texto', 42, []]) {
      const req: any = { headers };
      const res: any = { status: vi.fn().mockReturnThis(), json: vi.fn(), cookie: vi.fn() };
      const next = vi.fn();

      expect(() => requirePlatformOperator(req, res, next)).not.toThrow();
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(403);
    }
  });

  it('res.cookie que lança não impede next de operador válido via header', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    const { req, res, next } = buildReqRes({ header: 'super-secret-operator-token-value' });
    res.cookie.mockImplementation(() => {
      throw new Error('headers já enviados');
    });

    expect(() => requirePlatformOperator(req, res, next)).not.toThrow();
    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });
});

describe('isPlatformOperatorTokenConfigured / isValidPlatformOperatorToken (usado por worker.ts fora do Express)', () => {
  beforeEach(() => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = undefined;
  });

  it('reporta não configurado quando PLATFORM_OPERATOR_TOKEN está ausente', () => {
    expect(isPlatformOperatorTokenConfigured()).toBe(false);
    expect(isValidPlatformOperatorToken('qualquer-coisa')).toBe(false);
  });

  it('rejeita candidato ausente/vazio mesmo com token configurado', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    expect(isPlatformOperatorTokenConfigured()).toBe(true);
    expect(isValidPlatformOperatorToken(null)).toBe(false);
    expect(isValidPlatformOperatorToken(undefined)).toBe(false);
    expect(isValidPlatformOperatorToken('')).toBe(false);
  });

  it('rejeita token incorreto e aceita o correto', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    expect(isValidPlatformOperatorToken('token-errado')).toBe(false);
    expect(isValidPlatformOperatorToken('super-secret-operator-token-value')).toBe(true);
  });

  // FIX-AUTH-99: candidato fora da forma string (array de header repetido
  // do http cru, número/objeto de contexto parcial) e token configurado
  // só de espaços negam sem lançar — Buffer.from lançava TypeError.
  it('candidato não-string e token só de espaços negam sem lançar', () => {
    mockEnv.PLATFORM_OPERATOR_TOKEN = 'super-secret-operator-token-value';
    for (const candidate of [['super-secret-operator-token-value'], 42, { toString: () => 'super-secret-operator-token-value' }]) {
      expect(() => isValidPlatformOperatorToken(candidate as any)).not.toThrow();
      expect(isValidPlatformOperatorToken(candidate as any)).toBe(false);
    }

    mockEnv.PLATFORM_OPERATOR_TOKEN = '                                ';
    expect(isPlatformOperatorTokenConfigured()).toBe(false);
    expect(isValidPlatformOperatorToken('                                ')).toBe(false);
  });
});
