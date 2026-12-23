/**
 * Concorrência por tenant dentro de um worker BullMQ (Pina 23).
 *
 * A `concurrency` do BullMQ é global da fila: um tenant com muitos jobs ocupa todos
 * os slots e os demais esperam (noisy neighbor). Este limitador em processo garante
 * um teto por tenant sem reduzir a concorrência global: jobs acima do teto do seu
 * tenant aguardam em FIFO do próprio tenant, liberando os slots globais para outros
 * tenants já puxados pelo worker.
 *
 * Limite conhecido: é por processo. Com N réplicas do worker, o teto efetivo por
 * tenant é N × maxPerTenant — dimensionar maxPerTenant considerando as réplicas.
 * Não substitui rate limit distribuído (Redis) quando o teto precisa ser global.
 */
export class TenantConcurrencyLimiter {
  private readonly maxPerTenant: number;
  private readonly active = new Map<string, number>();
  private readonly waiters = new Map<string, Array<() => void>>();

  constructor(maxPerTenant: number) {
    if (!Number.isInteger(maxPerTenant) || maxPerTenant < 1) {
      throw new Error(`maxPerTenant deve ser inteiro >= 1, recebido: ${maxPerTenant}`);
    }
    this.maxPerTenant = maxPerTenant;
  }

  /** Jobs em execução agora para o tenant. */
  activeFor(tenantId: string): number {
    return this.active.get(tenantId) ?? 0;
  }

  /** Jobs aguardando slot do tenant (FIFO). */
  waitingFor(tenantId: string): number {
    return this.waiters.get(tenantId)?.length ?? 0;
  }

  /**
   * Executa `fn` respeitando o teto do tenant. Erro de `fn` propaga e o slot é
   * sempre liberado (inclusive para o próximo da fila do tenant).
   */
  async run<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
    await this.acquire(tenantId);
    try {
      return await fn();
    } finally {
      this.release(tenantId);
    }
  }

  private acquire(tenantId: string): Promise<void> {
    const current = this.activeFor(tenantId);
    if (current < this.maxPerTenant) {
      this.active.set(tenantId, current + 1);
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      const queue = this.waiters.get(tenantId) ?? [];
      queue.push(resolve);
      this.waiters.set(tenantId, queue);
    });
  }

  private release(tenantId: string): void {
    const queue = this.waiters.get(tenantId);
    const next = queue?.shift();
    if (next) {
      // Slot transferido direto ao próximo do tenant: active permanece no teto.
      if (queue && queue.length === 0) this.waiters.delete(tenantId);
      next();
      return;
    }
    const current = this.activeFor(tenantId);
    if (current <= 1) {
      this.active.delete(tenantId);
    } else {
      this.active.set(tenantId, current - 1);
    }
  }
}
