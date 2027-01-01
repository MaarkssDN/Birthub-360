/**
 * Bulkhead de concorrência (Agente 24 — Ivo).
 *
 * Sem teto, um provedor lento acumula chamadas em voo até esgotar
 * conexões/memória do processo e derrubar o resto (falha em cascata).
 * O bulkhead limita execuções simultâneas e a fila de espera: acima disso,
 * rejeita rápido (BulkheadFullError, retryable pelo chamador/fila) em vez
 * de enfileirar sem fim. Limite por processo — réplicas multiplicam o teto
 * efetivo, declarar ao dimensionar.
 */

export class BulkheadFullError extends Error {
  readonly status = 503;
  constructor(name: string) {
    super(`Bulkhead "${name}" cheio: concorrência e fila no limite`);
    this.name = 'BulkheadFullError';
  }
}

export interface Bulkhead {
  run<T>(operation: () => Promise<T>): Promise<T>;
  readonly active: number;
  readonly waiting: number;
}

export function createBulkhead(
  name: string,
  options: { maxConcurrent: number; maxWaiting?: number },
): Bulkhead {
  const maxConcurrent = Number.isFinite(options.maxConcurrent)
    ? Math.max(1, Math.floor(options.maxConcurrent))
    : 1;
  const maxWaiting = Number.isFinite(options.maxWaiting)
    ? Math.max(0, Math.floor(options.maxWaiting as number))
    : maxConcurrent * 4;

  let active = 0;
  const queue: Array<() => void> = [];

  async function acquire(): Promise<void> {
    // Fast path só sem fila: quem chega não fura quem já espera (B2).
    if (active < maxConcurrent && queue.length === 0) {
      active += 1;
      return;
    }
    if (queue.length >= maxWaiting) throw new BulkheadFullError(name);
    // Ao acordar, o slot já foi transferido por release() — active já conta
    // esta execução, não incrementar de novo.
    await new Promise<void>((resolve) => queue.push(resolve));
  }

  function release(): void {
    const next = queue.shift();
    if (next) {
      // Transferência direta de slot (B2): active NÃO decrementa; o slot passa
      // ao waiter acordado. Decrementar e deixar o waiter incrementar numa
      // microtask posterior abria janela para um newcomer adquirir o slot
      // entre release e wakeup, furando a fila e estourando maxConcurrent.
      next();
      return;
    }
    active -= 1;
  }

  return {
    get active() {
      return active;
    },
    get waiting() {
      return queue.length;
    },
    async run<T>(operation: () => Promise<T>): Promise<T> {
      await acquire();
      try {
        return await operation();
      } finally {
        release();
      }
    },
  };
}
