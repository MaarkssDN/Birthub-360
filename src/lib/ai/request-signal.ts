/**
 * Signal de desconexão do cliente HTTP para chamadas de IA (H70).
 *
 * Express não expõe `req.signal`; a desconexão antes do fim da resposta
 * aparece como `close` na response com `writableEnded === false` (o `close`
 * normal pós-`res.end()` tem `writableEnded === true` e NÃO aborta).
 * Quem chama deve passar `signal` ao gateway e chamar `cleanup()` no
 * `finally` para remover o listener.
 */
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { resolveGatewayDeadlineMs } from './gateway/http-client.js';

export interface RequestAbortSignal {
  signal: AbortSignal;
  cleanup: () => void;
  /** Orçamento total da rota (ms), já limitado pelo teto do gateway. */
  deadlineMs: number;
  /** Teto absoluto (epoch ms) da rota: passar como `deadlineAt` a TODAS as chamadas de IA
   * da rota (inclusive reparo/fallback sequenciais) para nenhuma reiniciar o relógio. */
  deadlineAt: number;
}

interface ClosableResponse {
  writableEnded?: boolean;
  on: (event: 'close', listener: () => void) => unknown;
  off?: (event: 'close', listener: () => void) => unknown;
  removeListener?: (event: 'close', listener: () => void) => unknown;
}

export function createRequestAbortSignal(
  res: ClosableResponse,
  options?: { deadlineMs?: number },
): RequestAbortSignal {
  const deadlineMs = resolveGatewayDeadlineMs(options?.deadlineMs);
  const deadlineAt = Date.now() + deadlineMs;
  const controller = new AbortController();
  const onClose = (): void => {
    if (!res.writableEnded) controller.abort();
  };
  res.on('close', onClose);
  return {
    signal: controller.signal,
    deadlineMs,
    deadlineAt,
    cleanup: () => {
      if (res.off) res.off('close', onClose);
      else res.removeListener?.('close', onClose);
    },
  };
}

/** Orçamento restante da rota para a etapa pós-geração (persistência). */
export interface RequestBudget {
  signal?: AbortSignal;
  deadlineAt?: number;
}

export class RequestDeadlineExceededError extends AppError {
  constructor() {
    super('Deadline da rota de IA excedido antes de concluir a persistência.', 504);
    this.name = 'RequestDeadlineExceededError';
  }
}

/**
 * Gate pré-persistência: cliente desconectado ou orçamento já estourado NÃO
 * inicia a escrita (sem registro órfão de quem já foi embora / rota vencida).
 */
export function assertWithinRequestBudget(budget?: RequestBudget): void {
  budget?.signal?.throwIfAborted();
  if (
    budget?.deadlineAt !== undefined &&
    Number.isFinite(budget.deadlineAt) &&
    budget.deadlineAt <= Date.now()
  ) {
    throw new RequestDeadlineExceededError();
  }
}

/**
 * Executa a persistência pós-geração dentro do orçamento restante da rota:
 * gate antes de iniciar + race contra abort/deadline para a rota não pendurar
 * além do teto numa escrita travada. A escrita já disparada não é cancelável
 * (Prisma sem signal): se ela concluir DEPOIS do abort/deadline (ou já fora
 * do orçamento), `compensateLateSuccess` desfaz o registro órfão (ex.: delete
 * tenant-scoped pelo id criado) em segundo plano, sem declarar sucesso.
 * Falha da compensação é engolida aqui — quem chama loga dentro dela.
 */
export async function runWithinRequestBudget<T>(
  budget: RequestBudget | undefined,
  operation: () => Promise<T>,
  compensateLateSuccess?: (result: T) => Promise<void> | void,
): Promise<T> {
  assertWithinRequestBudget(budget);
  const signal = budget?.signal;
  const deadlineAt = budget?.deadlineAt;
  const hasDeadline = deadlineAt !== undefined && Number.isFinite(deadlineAt);
  if (!signal && !hasDeadline) return operation();

  const compensate = (result: T): void => {
    if (!compensateLateSuccess) return;
    void Promise.resolve()
      .then(() => compensateLateSuccess(result))
      .catch(() => {});
  };

  const operationPromise = operation();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  let result: T;
  try {
    result = await Promise.race([
      operationPromise,
      new Promise<never>((_resolve, reject) => {
        if (signal) {
          onAbort = () => reject(signal.reason ?? new Error('Aborted'));
          signal.addEventListener('abort', onAbort, { once: true });
        }
        if (hasDeadline) {
          timer = setTimeout(
            () => reject(new RequestDeadlineExceededError()),
            Math.max(0, deadlineAt - Date.now()),
          );
          timer.unref?.();
        }
      }),
    ]);
  } catch (error) {
    // Race perdida (abort/deadline/erro da escrita): se a escrita ainda
    // concluir em segundo plano, compensa para não deixar registro órfão.
    void operationPromise.then(compensate, () => {});
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
  // Escrita venceu a race mas já fora do orçamento: compensa e falha.
  try {
    assertWithinRequestBudget(budget);
  } catch (error) {
    compensate(result);
    throw error;
  }
  return result;
}
