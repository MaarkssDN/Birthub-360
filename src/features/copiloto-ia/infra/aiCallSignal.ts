/**
 * Signal/deadline das chamadas de IA do copiloto (H70).
 *
 * O gateway de chat nesta pilha (`getAiModel().invoke(messages)`) ainda não aceita
 * signal/deadline do chamador — isso é integração com a pilha do gateway (Ada 72).
 * Até lá, este helper garante o lado do copiloto: signal já abortado nem chama o
 * modelo, abort/deadline durante a chamada rejeita sem logar uso nem parsear/persistir
 * resultado, e `timeoutMs` inválido falha fechado. Limite declarado: a requisição ao
 * provedor já disparada segue em segundo plano até o timeout interno do gateway —
 * a espera e os efeitos colaterais do copiloto é que são cortados.
 */
export interface CopilotoAiCallOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

export function assertValidAiCallOptions(options?: CopilotoAiCallOptions): void {
  if (
    options?.timeoutMs !== undefined &&
    (!Number.isFinite(options.timeoutMs) || options.timeoutMs <= 0)
  ) {
    throw new Error('timeoutMs deve ser um número finito maior que zero.');
  }
  options?.signal?.throwIfAborted();
}

/** Signal combinado (abort do chamador + deadline) para fetch que cancela de verdade. */
export function combineAiCallSignal(
  options: CopilotoAiCallOptions | undefined,
  defaultTimeoutMs: number,
): AbortSignal {
  assertValidAiCallOptions(options);
  const deadline = AbortSignal.timeout(options?.timeoutMs ?? defaultTimeoutMs);
  return options?.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
}

/** Race abort/deadline contra uma chamada que ainda não aceita signal (gateway). */
export async function withAiCallDeadline<T>(
  call: () => Promise<T>,
  options?: CopilotoAiCallOptions,
): Promise<T> {
  assertValidAiCallOptions(options);
  if (!options?.signal && options?.timeoutMs === undefined) return call();

  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_resolve, reject) => {
    if (options.signal) {
      onAbort = () => reject(options.signal?.reason);
      options.signal.addEventListener('abort', onAbort, { once: true });
    }
    if (options.timeoutMs !== undefined) {
      timer = setTimeout(
        () => reject(new DOMException('Deadline da chamada de IA excedido.', 'TimeoutError')),
        options.timeoutMs,
      );
    }
  });
  try {
    return await Promise.race([call(), aborted]);
  } finally {
    if (timer) clearTimeout(timer);
    if (options.signal && onAbort) options.signal.removeEventListener('abort', onAbort);
  }
}
