import { AppError } from '../middlewares/errorHandler.js';

/**
 * Lê um campo de texto OPCIONAL vindo do corpo da requisição. `undefined`/`null` → `undefined`;
 * string → trim; qualquer outro tipo (número, objeto, array...) → 400 (nunca 500 por chamar
 * `.trim()` em valor não-string — achado do fuzz Schemathesis, PR #567).
 */
export function optionalTrimmedString(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new AppError(`Campo "${field}" deve ser texto.`, 400);
  }
  return value.trim();
}
