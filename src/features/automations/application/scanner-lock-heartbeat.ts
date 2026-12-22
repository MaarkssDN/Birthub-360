import { logger } from '../../../lib/logger.js';
import type { DistributedLock } from '../../../lib/queue/distributedLock.js';

export interface ScannerLockHeartbeat {
  readonly lost: boolean;
  /** Lança se uma renovação já comprovou que outra réplica assumiu a trava. */
  assertOwnership(): void;
  /** Impede renovações futuras; não libera a trava (o chamador faz isso no `finally`). */
  stop(): void;
}

/**
 * Heartbeat compartilhado pelos scanners de automação.
 *
 * A trava é renovada a cada terço do TTL, sempre por compare-and-expire do
 * `DistributedLock`. `renew() === false` ou erro inesperado marca perda de posse:
 * os scanners consultam `assertOwnership()` antes de cada unidade de trabalho e
 * abortam sem iniciar novos efeitos. Uma renovação já em voo quando `stop()` é
 * chamado não reagenda outra nem ressuscita a trava após o `finally` do chamador.
 */
export function startScannerLockHeartbeat(
  lock: DistributedLock,
  ttlSeconds: number,
  scannerName: string,
): ScannerLockHeartbeat {
  let lockLost = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(
      () => {
        if (stopped) return;
        void lock
          .renew(ttlSeconds)
          .then((renewed) => {
            if (stopped) return;
            if (!renewed) {
              lockLost = true;
              logger.error(
                { runId: lock.runId, scannerName },
                'Scanner perdeu a trava distribuída; abortando sem novos disparos.',
              );
              return;
            }
            schedule();
          })
          .catch((err: unknown) => {
            if (stopped) return;
            lockLost = true;
            logger.error(
              { err, runId: lock.runId, scannerName },
              'Falha inesperada no heartbeat da trava; abortando sem novos disparos.',
            );
          });
      },
      (ttlSeconds * 1000) / 3,
    );
    timer.unref?.();
  };

  schedule();

  return {
    get lost() {
      return lockLost;
    },
    assertOwnership() {
      if (lockLost) {
        throw new Error(`Trava distribuída do ${scannerName} foi perdida.`);
      }
    },
    stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
    },
  };
}
