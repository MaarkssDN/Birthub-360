import { describe, expect, it, vi } from 'vitest';
import { guardSignIn500 } from '../auth.js';

function mockRes(statusCode = 200) {
  return {
    statusCode,
    headersSent: false,
    writeHead: vi.fn(function (this: { statusCode: number }, code: number) {
      this.statusCode = code;
      return this;
    }),
    end: vi.fn(function (this: unknown, ..._args: unknown[]) {
      return this;
    }),
    removeHeader: vi.fn(),
    setHeader: vi.fn(),
  };
}

describe('guardSignIn500 (ST101)', () => {
  it('reescreve 500 do sign-in para 401 genérico', () => {
    const res = mockRes();
    const originalEnd = res.end;
    expect(guardSignIn500('/sign-in/email', res as never)).toBe(true);
    (res.writeHead as (code: number) => void)(500);
    expect(res.removeHeader).toHaveBeenCalledWith('Content-Length');
    (res.end as (...args: unknown[]) => void)('');
    expect(originalEnd).toHaveBeenCalledWith(
      JSON.stringify({ success: false, error: 'Invalid email or password' }),
    );
  });

  it('converte no end quando statusCode já é 500 sem writeHead', () => {
    const res = mockRes(500);
    const originalEnd = res.end;
    guardSignIn500('/api/auth/sign-in/email', res as never);
    (res.end as (...args: unknown[]) => void)('');
    expect(res.statusCode).toBe(401);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/json');
    expect(originalEnd).toHaveBeenCalledWith(expect.stringContaining('Invalid email or password'));
  });

  it('não altera resposta 401 legítima nem outras rotas', () => {
    const res = mockRes();
    const originalEnd = res.end;
    guardSignIn500('/sign-in/email', res as never);
    (res.writeHead as (code: number) => void)(401);
    (res.end as (...args: unknown[]) => void)('{"error":"x"}');
    expect(originalEnd).toHaveBeenCalledWith('{"error":"x"}');

    const other = mockRes();
    expect(guardSignIn500('/get-session', other as never)).toBe(false);
  });
});
