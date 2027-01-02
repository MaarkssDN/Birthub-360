/**
 * Política de retry do envio Web Push (spike, sintético).
 * 404/410 = assinatura morta (revogar, nunca repetir); 429/5xx/rede =
 * repetir com backoff exponencial + jitter determinístico por chave,
 * respeitando Retry-After; demais 4xx = falha definitiva.
 * Teto de tentativas evita tempestade contra o push service.
 */
export const MAX_TENTATIVAS = 3;
export const BASE_MS = 1000;
export const TETO_MS = 60_000;

export type AcaoRetry = 'aceito' | 'revogar-assinatura' | 'repetir' | 'falha-definitiva';

export function classificar(status: number | null): AcaoRetry {
  if (status !== null && status >= 200 && status < 300) return 'aceito';
  if (status === 404 || status === 410) return 'revogar-assinatura';
  if (status === null || status === 429 || status >= 500) return 'repetir';
  return 'falha-definitiva';
}

export function atrasoMs(tentativa: number, retryAfterSeg: number | null, jitter01: number): number {
  if (retryAfterSeg !== null && retryAfterSeg > 0) {
    return Math.min(retryAfterSeg * 1000, TETO_MS);
  }
  const exponencial = BASE_MS * 2 ** Math.max(0, tentativa - 1);
  const jitter = Math.floor(Math.min(1, Math.max(0, jitter01)) * BASE_MS);
  return Math.min(exponencial + jitter, TETO_MS);
}

export function deveRepetir(status: number | null, tentativa: number): boolean {
  return classificar(status) === 'repetir' && tentativa < MAX_TENTATIVAS;
}
