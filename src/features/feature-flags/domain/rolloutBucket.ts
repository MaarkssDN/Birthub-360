import { createHash } from 'node:crypto';

/**
 * Bucket determinístico de rollout percentual, por organização (nunca por usuário).
 *
 * Primeiros 4 bytes do SHA-256 de `${key}:${organizationId}` como inteiro sem sinal,
 * `mod 100` → valor estável em 0–99. Mesma flag + mesma organização = mesmo bucket em
 * qualquer processo, réplica ou restart (stickiness). Como a resolução compara
 * `bucket < rolloutPercentage`, subir o percentual só adiciona organizações e baixar
 * remove primeiro as de bucket mais alto (monotonicidade).
 *
 * A string do hash é contrato: mudá-la reembaralha todas as organizações — tratar como
 * breaking change com decisão registrada, nunca como refactor.
 */
export function rolloutBucket(key: string, organizationId: string): number {
  const digest = createHash('sha256').update(`${key}:${organizationId}`).digest();
  return digest.readUInt32BE(0) % 100;
}
