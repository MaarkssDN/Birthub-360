/**
 * Claim de idempotência das entregas de saída (Lia 29, 3ª frente).
 *
 * A 2ª frente entregou a chave determinística (tenant+endpoint+evento) e o
 * fingerprint; falta a semântica de posse: quem reivindica primeiro entrega,
 * duplicata simultânea espera/descarta, duplicata após sucesso é descartada,
 * mesma chave com payload diverso é conflito, e falha ao ENFILEIRAR libera o
 * claim (senão um erro transitório bloquearia a entrega legítima pelo TTL todo).
 *
 * Esta é a implementação de referência em memória — o contrato que um adapter
 * Redis/Prisma deve cumprir com a mesma atomicidade (SET NX / unique constraint).
 * A chave já carrega o tenant (buildOutboundDeliveryIdempotencyKey), por isso o
 * formato é exigido aqui: claim sem escopo de tenant não entra.
 */

export type OutboundClaimResult = 'claimed' | 'in-progress' | 'duplicate' | 'conflict';

interface ClaimEntry {
  fingerprint: string;
  state: 'in-progress' | 'completed';
  expiresAtMs: number;
}

const KEY_PATTERN = /^whk_[0-9a-f]{64}$/;
const FINGERPRINT_PATTERN = /^[0-9a-f]{64}$/;
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1_000;

export class OutboundDeliveryClaimStore {
  private readonly entries = new Map<string, ClaimEntry>();
  private readonly ttlMs: number;

  constructor(ttlMs: number = DEFAULT_TTL_MS) {
    this.ttlMs =
      typeof ttlMs === 'number' && Number.isFinite(ttlMs) && ttlMs > 0 ? ttlMs : DEFAULT_TTL_MS;
  }

  claim(input: { key: string; fingerprint: string; nowMs: number }): OutboundClaimResult {
    if (!KEY_PATTERN.test(input.key)) {
      throw new Error('Outbound delivery claim requires a tenant-scoped whk_ idempotency key');
    }
    if (!FINGERPRINT_PATTERN.test(input.fingerprint)) {
      throw new Error('Outbound delivery claim requires a sha256 payload fingerprint');
    }
    const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
    const existing = this.entries.get(input.key);
    if (existing && existing.expiresAtMs > nowMs) {
      if (existing.fingerprint !== input.fingerprint) return 'conflict';
      return existing.state === 'completed' ? 'duplicate' : 'in-progress';
    }
    this.entries.set(input.key, {
      fingerprint: input.fingerprint,
      state: 'in-progress',
      expiresAtMs: nowMs + this.ttlMs,
    });
    return 'claimed';
  }

  /** Entrega concluída: duplicatas seguintes são descartadas até o TTL expirar. */
  complete(key: string, nowMs: number): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    entry.state = 'completed';
    entry.expiresAtMs = (Number.isFinite(nowMs) ? nowMs : Date.now()) + this.ttlMs;
    return true;
  }

  /**
   * Libera um claim ainda em andamento (ex.: enqueue falhou) para a retentativa
   * legítima poder reivindicar. Claim já concluído NUNCA é liberado por aqui.
   */
  release(key: string): boolean {
    const entry = this.entries.get(key);
    if (entry?.state !== 'in-progress') return false;
    this.entries.delete(key);
    return true;
  }

  /** Remove expirados; retorna quantos saíram (higiene do adapter em memória). */
  prune(nowMs: number): number {
    let removed = 0;
    for (const [key, entry] of this.entries) {
      if (entry.expiresAtMs <= nowMs) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }
}
