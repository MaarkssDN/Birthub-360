/**
 * Shutdown gracioso de workers BullMQ (Pina 23).
 *
 * Fecha todos os workers EM PARALELO com teto de tempo: `worker.close()` aguarda os
 * jobs ativos terminarem, e um único job travado (ex.: chamada externa sem timeout)
 * não pode segurar o shutdown do processo inteiro — após `timeoutMs`, força o
 * fechamento (`close(true)`), deixando o job ativo voltar para a fila como stalled
 * e ser reprocessado por outra réplica (idempotência do handler é o pré-requisito).
 */
export interface CloseableWorkerLike {
  close(force?: boolean): Promise<unknown>;
}

export interface CloseWorkersReport {
  /** Workers fechados graciosamente dentro do teto. */
  closed: number;
  /** Workers que estouraram o teto e foram forçados. */
  forced: number;
  /** Workers cujo close (gracioso ou forçado) rejeitou. */
  failed: number;
}

export interface CloseWorkersOptions {
  /** Teto total (ms) para o fechamento gracioso antes de forçar. Default: 15000. */
  timeoutMs?: number;
  logger?: {
    error(...args: unknown[]): void;
  };
}

const DEFAULT_TIMEOUT_MS = 15_000;

export async function closeWorkersGracefully(
  workers: ReadonlyArray<CloseableWorkerLike | null | undefined>,
  options: CloseWorkersOptions = {},
): Promise<CloseWorkersReport> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const report: CloseWorkersReport = { closed: 0, forced: 0, failed: 0 };
  const present = workers.filter(
    (worker): worker is CloseableWorkerLike => worker !== null && worker !== undefined,
  );

  await Promise.all(
    present.map(async (worker) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), timeoutMs);
        timer.unref?.();
      });
      try {
        const result = await Promise.race([
          worker.close().then(() => 'closed' as const),
          timedOut,
        ]);
        const result = await Promise.race([worker.close().then(() => 'closed' as const), timedOut]);
        if (result === 'closed') {
          report.closed += 1;
          return;
        }
        report.forced += 1;
        options.logger?.error(
          { timeoutMs },
          'Worker não fechou dentro do teto de shutdown; forçando fechamento',
        );
        await worker.close(true);
      } catch (err) {
        report.failed += 1;
        options.logger?.error({ err }, 'Erro ao fechar worker durante shutdown');
      } finally {
        if (timer) clearTimeout(timer);
      }
    }),
  );

  return report;
}
