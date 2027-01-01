import { describe, expect, it, vi } from 'vitest';
import { validateSessionIdParam } from '../session.routes.js';

function run(id: string) {
  const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
  const next = vi.fn();
  validateSessionIdParam({ params: { id } } as never, res as never, next);
  return { res, next };
}

describe('validateSessionIdParam', () => {
  it('aceita id válido', () => {
    const { res, next } = run('sessao-123');
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it('rejeita id vazio ou acima de 200 caracteres', () => {
    for (const id of ['   ', 'x'.repeat(201)]) {
      const { res, next } = run(id);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ error: 'INVALID_SESSION_ID' });
    }
  });
});
