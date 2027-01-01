/**
 * Utilidades numéricas/de data compartilhadas por todos os relatórios de Comercial Inteligente.
 * Nenhuma regra de negócio mora aqui — só arredondamento e agregação genéricos reaproveitados por
 * `application/queries/*` e `application/scoring/*`.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export function daysBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

export function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 100) / 100;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const result = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(result * 100) / 100;
}

/**
 * Arredonda para 2 casas com half-away-from-zero decimal-exato (via deslocamento de
 * expoente em string, imune ao erro binário de 1.005/2.675 e simétrico para negativos —
 * gap negativo arredonda em magnitude igual ao positivo). Não-finito vira 0: dinheiro
 * inválido nunca propaga NaN/Infinity para soma nem para JSON (onde viraria null).
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const sign = value < 0 ? -1 : 1;
  const shifted = Number(`${Math.abs(value)}e2`);
  return (sign * Math.round(shifted)) / 100;
}

/** Valor monetário de negócio saneado na borda: finito e > 0, já em centavos (2 casas). */
export function sanitizeMoneyAmount(value: number): number {
  return Number.isFinite(value) && value > 0 ? roundMoney(value) : 0;
}
