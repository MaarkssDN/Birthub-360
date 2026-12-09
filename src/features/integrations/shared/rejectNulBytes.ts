import type { NextFunction, Request, Response } from 'express';

const MAX_DEPTH = 6;

function containsNul(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (depth >= MAX_DEPTH || value === null || typeof value !== 'object') return false;
  for (const [key, nested] of Object.entries(value)) {
    if (key.includes('\u0000') || containsNul(nested, depth + 1)) return true;
  }
  return false;
}

/**
 * NUL (\u0000) em texto que chega ao Postgres estoura "invalid byte sequence" (22021) e vira 500.
 * Nenhum parâmetro legítimo contém NUL: rejeita na borda com 400, antes de qualquer query.
 */
export function rejectNulBytes(req: Request, res: Response, next: NextFunction): void {
  if (containsNul(req.query) || containsNul(req.params) || containsNul(req.body)) {
    res.status(400).json({ success: false, error: 'Parâmetro contém caractere inválido (NUL).' });
    return;
  }
  next();
}
