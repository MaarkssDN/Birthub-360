import { acquireDistributedLock } from '../../../lib/queue/distributedLock.js';
import type { CadenceRunLockPort } from '../application/cadenceService.js';

/**
 * Implementação real de `CadenceRunLockPort` (CYC-008, onda-19) — reusa a mesma trava distribuída
 * via Redis já usada por `cold-leads-scanner.service.ts`/`stagnation-scanner.service.ts`
 * (`SET key value NX EX ttl`, fail-closed se o Redis estiver configurado mas indisponível).
 *
 * TTL folgado o suficiente para cobrir o pior caso de latência de despacho real (rede até o
 * WhatsApp/SMTP) sem liberar a trava no meio de um ciclo em andamento — não precisa ser exato,
 * só maior que qualquer chamada de rede plausível de um único toque.
 */
const LOCK_TTL_SECONDS = 90;

// Segmento de chave válido: sem vazio (trava compartilhada), sem ':' (colisão
// entre pares distintos, ex. ("a:b","c") × ("a","b:c")) e sem curingas/espaços.
const LOCK_SEGMENT = /^[A-Za-z0-9._-]+$/;

export const redisCadenceRunLock: CadenceRunLockPort = {
  async acquire(organizationId: string, runId: string) {
    // Erro de programação: fail-closed (lança) antes de adquirir, em vez de
    // executar sem exclusão mútua real ou sob chave colidível entre tenants.
    if (!LOCK_SEGMENT.test(organizationId)) {
      throw new Error('[CadenceRunLock] organizationId inválido para chave de trava.');
    }
    if (!LOCK_SEGMENT.test(runId)) {
      throw new Error('[CadenceRunLock] runId inválido para chave de trava.');
    }
    // Chave tenant-scoped: isolamento por organização também na trava distribuída.
    const lock = await acquireDistributedLock(
      `cadence-run:${organizationId}:${runId}`,
      LOCK_TTL_SECONDS,
    );
    return { acquired: lock.acquired, release: lock.release, renew: lock.renew };
  },
};
