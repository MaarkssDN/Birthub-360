export const ENRICHMENT_SYNC_BUDGET_MS = 8_000;

export type TimedResult<T> = { timedOut: false; value: T } | { timedOut: true };

/**
 * Espera `work` por até `ms`. Se estourar, devolve `{ timedOut: true }` e o trabalho continua em
 * segundo plano (rejeições tardias são registradas pelo chamador via `onLateError`, nunca viram
 * unhandledRejection). Usado por endpoints que chamam provedores externos lentos e precisam
 * responder em tempo previsível (202 Accepted) em vez de pendurar a conexão.
 */
export async function raceWithTimeout<T>(
  work: Promise<T>,
  ms: number,
  onLateError?: (error: unknown) => void,
): Promise<TimedResult<T>> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), ms);
  });
  try {
    const settled = await Promise.race([
      work.then((value) => ({ timedOut: false as const, value })),
      timeout,
    ]);
    if (settled.timedOut) work.catch((error) => onLateError?.(error));
    return settled;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
