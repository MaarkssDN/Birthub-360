/**
 * Rotação do segredo de assinatura por endpoint (Lia 29, lote 40).
 *
 * signing.ts já verifica com múltiplos segredos, mas nada governava o ciclo:
 * rotacionar "na mão" ou derruba o receptor (segredo antigo some antes de ele
 * atualizar) ou deixa segredo vazado válido para sempre. Aqui a rotação é um
 * plano com janela de graça explícita: assina sempre com o novo, verifica com
 * novo+antigo só até o fim da graça, e segredo igual/fraco é recusado.
 */

export interface SecretRotationPlan {
  /** Segredo usado para assinar novas entregas. */
  signingSecret: string;
  /** Segredos aceitos na verificação (receptor em transição). */
  verificationSecrets: string[];
  /** Fim da janela em que o segredo antigo ainda verifica. */
  previousValidUntilMs: number | null;
}

const MIN_SECRET_LENGTH = 16;
const DEFAULT_GRACE_MS = 24 * 60 * 60 * 1_000;
const MAX_GRACE_MS = 7 * 24 * 60 * 60 * 1_000;

function requireStrongSecret(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.length < MIN_SECRET_LENGTH) {
    throw new Error(`Webhook ${field} secret missing or too short (fail-closed)`);
  }
  return value;
}

export function planSecretRotation(input: {
  currentSecret: string;
  nextSecret: string;
  nowMs: number;
  graceMs?: number;
}): SecretRotationPlan {
  const current = requireStrongSecret(input.currentSecret, 'current');
  const next = requireStrongSecret(input.nextSecret, 'next');
  if (current === next) throw new Error('Webhook rotation requires a different next secret');
  const graceMs =
    typeof input.graceMs === 'number' && Number.isFinite(input.graceMs) && input.graceMs > 0
      ? Math.min(Math.floor(input.graceMs), MAX_GRACE_MS)
      : DEFAULT_GRACE_MS;
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  return {
    signingSecret: next,
    verificationSecrets: [next, current],
    previousValidUntilMs: nowMs + graceMs,
  };
}

/** Segredos de verificação vigentes no instante dado; graça vencida aposenta o antigo. */
export function activeVerificationSecrets(plan: SecretRotationPlan, nowMs: number): string[] {
  if (plan.previousValidUntilMs === null || nowMs >= plan.previousValidUntilMs) {
    return [plan.signingSecret];
  }
  return [...plan.verificationSecrets];
}
