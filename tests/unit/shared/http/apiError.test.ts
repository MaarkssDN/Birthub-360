import { describe, expect, it } from 'vitest';
import {
  AppError,
  buildApiErrorBody,
  codeForStatus,
  defaultMessageForStatus,
  redactErrorDetails,
  sendApiError,
} from '../../../../src/shared/http/apiError.js';

/** C45 — formato único de erro: código estável + mensagem pt-BR, sem ecoar PII/segredo. */
describe('apiError (C45)', () => {
  it('código genérico deriva do status', () => {
    expect(codeForStatus(404)).toBe('NOT_FOUND');
    expect(codeForStatus(503)).toBe('SERVICE_UNAVAILABLE');
    expect(codeForStatus(418)).toBe('BAD_REQUEST');
    expect(codeForStatus(599)).toBe('INTERNAL_ERROR');
  });

  it('mensagem padrão é pt-BR por status', () => {
    expect(defaultMessageForStatus(404)).toBe('Registro não encontrado.');
    expect(defaultMessageForStatus(503)).toContain('indisponível');
  });

  it('corpo único: envelope legado + RFC 7807 + retryable', () => {
    const body = buildApiErrorBody(405, 'Método não permitido.', {
      requestId: 'req-1',
      instance: '/api/x?token=segredo',
    });
    expect(body).toMatchObject({
      success: false,
      error: 'Método não permitido.',
      code: 'METHOD_NOT_ALLOWED',
      retryable: false,
      requestId: 'req-1',
      status: 405,
      detail: 'Método não permitido.',
      instance: '/api/x',
    });
    expect(JSON.stringify(body)).not.toContain('segredo');
  });

  it('código tipado 503 não colapsa no genérico', () => {
    for (const code of ['CAPABILITY_UNAVAILABLE', 'BILLING_UNAVAILABLE'] as const) {
      const err = new AppError('Recurso indisponível.', 503, undefined, code);
      expect(err.code).toBe(code);
      expect(buildApiErrorBody(err.statusCode, err.message, { code: err.code }).code).toBe(code);
    }
    // Assinatura legada continua válida.
    expect(new AppError('x', 404).code).toBeUndefined();
  });

  it('details redige segredo/PII e corta payload', () => {
    const redacted = redactErrorDetails({
      password: 'abc',
      nested: { accessToken: 'xyz', nome: 'ok' },
      longa: 'a'.repeat(600),
    }) as Record<string, unknown>;
    expect(redacted.password).toBe('[redigido]');
    expect((redacted.nested as Record<string, unknown>).accessToken).toBe('[redigido]');
    expect((redacted.nested as Record<string, unknown>).nome).toBe('ok');
    expect(String(redacted.longa).length).toBeLessThan(510);
  });

  it('sendApiError responde status+corpo e honra problem+json', () => {
    const headers = new Map<string, string>();
    let status = 0;
    let body: unknown;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
      },
      getHeader: () => undefined,
      setHeader: (name: string, value: string) => headers.set(name, value),
    };
    sendApiError(
      { originalUrl: '/api/y', headers: { accept: 'application/problem+json' } },
      res,
      404,
      '',
    );
    expect(status).toBe(404);
    expect(body).toMatchObject({ code: 'NOT_FOUND', error: 'Registro não encontrado.' });
    expect(headers.get('Content-Type')).toContain('application/problem+json');
  });
});
