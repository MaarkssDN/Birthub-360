/**
 * Rate limit por domínio para o crawler de prospecção (Agente 43 Amon).
 *
 * Pendência desde o inventário da missão 51 e pré-condição de qualquer
 * coleta real: sem limite, buscas em lote martelam o mesmo site. Regras:
 * - intervalo mínimo entre inícios de requisição ao mesmo host
 *   (padrão 1s, cortesia usual de crawler identificável);
 * - hosts diferentes não se bloqueiam;
 * - fila por host é FIFO e justa entre chamadores concorrentes;
 * - relógio e sleep injetáveis para teste determinístico.
 *
 * Limite declarado: estado em memória por processo; limite global entre
 * instâncias exige adaptador compartilhado (Redis), fatia seguinte.
 */

export interface DomainRateLimiterOptions {
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class DomainRateLimiter {
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly lastStartByHost = new Map<string, number>();
  private readonly queueByHost = new Map<string, Promise<void>>();

  constructor(options: DomainRateLimiterOptions = {}) {
    this.minIntervalMs = options.minIntervalMs ?? 1000;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /**
   * Aguarda a vez do host e reserva o slot. `minIntervalOverrideMs` (ex.:
   * Crawl-delay do robots.txt) só pode aumentar o espaçamento, nunca reduzir
   * abaixo do padrão de cortesia.
   */
  async acquire(host: string, minIntervalOverrideMs?: number): Promise<void> {
    const key = host.trim().toLowerCase();
    const previous = this.queueByHost.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => (release = r));
    this.queueByHost.set(key, previous.then(() => mine));
    await previous;
    try {
      const spacing = Math.max(this.minIntervalMs, minIntervalOverrideMs ?? 0);
      const lastStart = this.lastStartByHost.get(key);
      if (lastStart !== undefined) {
        const wait = lastStart + spacing - this.now();
        if (wait > 0) await this.sleep(wait);
      }
      this.lastStartByHost.set(key, this.now());
    } finally {
      release();
    }
  }

  /** Hosts com slot reservado (observabilidade/teste). */
  trackedHosts(): number {
    return this.lastStartByHost.size;
  }
}
