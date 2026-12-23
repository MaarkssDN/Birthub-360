import { describe, expect, it, vi } from 'vitest';
import { sendError } from '../errorHandler.js';

describe('sendError (envelope padrão)', () => {
  it('preserva status e mensagem, adicionando success/code/retryable', () => {
    const json = vi.fn();
    const res = {
      status: vi.fn(() => ({ json })),
      getHeader: vi.fn(() => undefined),
      setHeader: vi.fn(),
    } as never;
    const req = {
      originalUrl: '/api/intelligence/qualify',
      url: '/api/intelligence/qualify',
      headers: {},
      header: () => undefined,
    } as never;

    sendError(req, res, 400, 'Missing leadId');

    expect((res as { status: ReturnType<typeof vi.fn> }).status).toHaveBeenCalledWith(400);
    const body = json.mock.calls[0][0];
    expect(body).toMatchObject({
      success: false,
      error: 'Missing leadId',
      status: 400,
      retryable: false,
      instance: '/api/intelligence/qualify',
    });
    expect(body.code).toBeTruthy();
  });
});
