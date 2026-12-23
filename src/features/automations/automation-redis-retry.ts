/**
 * Retry para desfazer estado Redis de uma automação que comprovadamente não
 * executou (liberar claim / estornar cota). As operações chamadoras são
 * idempotentes por token/membro, então repetir após erro transitório ou
 * resposta perdida não apaga estado de outro processo.
 *
 * Duas fases, ambas limitadas:
 * 1. retry curto síncrono ao lote (3 tentativas), para falha transitória;
 * 2. cleanup diferido em background, com backoff, para outage que dura mais
 *    que o retry curto. Sem ele, claim/cota de uma execução sem efeito
 *    seguiam consumidos até o TTL/janela mesmo se o Redis voltasse segundos
 *    depois. O diferido é deduplicado por identidade, tem teto de pendências
 *    e timer `unref` (nunca segura o processo vivo).
 *
 * O diferido em memória morre com o processo, mas o motor persiste um
 * descritor durável no AuditLog ao diferir (`automation-cleanup-recovery.
 * service.ts`): processo novo recupera claim/cota após restart, sem schema.
 * Sem descritor (morte antes de persistir, AuditLog fora) ou sem nenhum
 * processo do motor vivo para a varredura periódica, o estado volta a
 * expirar só pelo TTL/janela.
 * Erro de autenticação não é retentado nem agendado: é configuração, não
 * outage, e insistir só martelaria o Redis com credencial inválida.
 */
const RETRY_DELAYS_MS = [100, 300] as const;

/** Backoff do cleanup diferido: cobre outage de minutos sem martelar o Redis. */
export const DEFERRED_CLEANUP_DELAYS_MS = [
  5_000, 15_000, 45_000, 120_000, 300_000, 600_000, 900_000,
] as const;

/** Teto de cleanups diferidos pendentes por processo (anti-crescimento em outage em massa). */
export const MAX_DEFERRED_CLEANUPS = 1_000;

export function isAutomationRedisAuthError(err: unknown): boolean {
  return err instanceof Error && /NOAUTH|WRONGPASS|invalid (username-)?password/i.test(err.message);
}

export async function retryAutomationRedisCleanup<T>(
  operation: (attempt: number) => Promise<T>,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (err) {
      lastError = err;
      if (isAutomationRedisAuthError(err) || attempt === RETRY_DELAYS_MS.length) break;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
    }
  }
  throw lastError;
}

export type DeferredCleanupScheduleResult = 'scheduled' | 'duplicate' | 'dropped';

interface DeferredCleanup {
  operation: () => Promise<boolean>;
  onSuccess?: () => void;
  onExhausted?: (err: unknown) => void;
  timer: ReturnType<typeof setTimeout> | null;
}

const deferredCleanups = new Map<string, DeferredCleanup>();

export function __resetDeferredAutomationRedisCleanupsForTests(): void {
  for (const cleanup of deferredCleanups.values()) {
    if (cleanup.timer) clearTimeout(cleanup.timer);
  }
  deferredCleanups.clear();
}

function scheduleAttempt(id: string, cleanup: DeferredCleanup, delayIndex: number): void {
  const timer = setTimeout(() => {
    cleanup.timer = null;
    void (async () => {
      try {
        const done = await cleanup.operation();
        if (done) {
          deferredCleanups.delete(id);
          cleanup.onSuccess?.();
          return;
        }
        // Operação concluiu sem efeito a desfazer (ex.: claim já é de outro
        // processo): repetir não muda o resultado.
        deferredCleanups.delete(id);
      } catch (err) {
        if (
          isAutomationRedisAuthError(err) ||
          delayIndex + 1 >= DEFERRED_CLEANUP_DELAYS_MS.length
        ) {
          deferredCleanups.delete(id);
          cleanup.onExhausted?.(err);
          return;
        }
        scheduleAttempt(id, cleanup, delayIndex + 1);
      }
    })();
  }, DEFERRED_CLEANUP_DELAYS_MS[delayIndex]);
  timer.unref?.();
  cleanup.timer = timer;
}

/**
 * Agenda o cleanup diferido de uma identidade (claim/cota). Mesmo `id`
 * pendente não duplica timer nem operação. Acima do teto, descarta e o
 * chamador declara o estado consumido no histórico (sem mascarar).
 */
export function scheduleDeferredAutomationRedisCleanup(input: {
  id: string;
  operation: () => Promise<boolean>;
  onSuccess?: () => void;
  onExhausted?: (err: unknown) => void;
}): DeferredCleanupScheduleResult {
  if (deferredCleanups.has(input.id)) return 'duplicate';
  if (deferredCleanups.size >= MAX_DEFERRED_CLEANUPS) return 'dropped';
  const cleanup: DeferredCleanup = {
    operation: input.operation,
    onSuccess: input.onSuccess,
    onExhausted: input.onExhausted,
    timer: null,
  };
  deferredCleanups.set(input.id, cleanup);
  scheduleAttempt(input.id, cleanup, 0);
  return 'scheduled';
}
