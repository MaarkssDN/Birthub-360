/**
 * Signal/deadline do chamador para busca e ingestão da Base de Conhecimento (H70).
 *
 * O gateway de embeddings nesta pilha ainda não aceita signal do chamador (integração com a
 * pilha da Ada, MOD-04) — então aqui o abort/deadline corta a ESPERA e os efeitos colaterais
 * (não inicia chunk novo, não persiste resultado abandonado, não degrada para keyword-only),
 * mas a chamada de embedding já disparada pode seguir em segundo plano até o timeout interno
 * do gateway/modelo local.
 *
 * SQL cru dentro de transação recebe também `statement_timeout` local: a race sozinha só
 * abandonava a espera no cliente e a query seguia consumindo o Postgres. O teto por query
 * vale mesmo para chamador só com signal (abort não muda um GUC já aplicado); com deadline,
 * o valor é recalculado pelo restante antes de cada statement.
 */
export interface KnowledgeCallOptions {
  signal?: AbortSignal;
  /** Deadline total da operação (busca ou documento inteiro), em ms. */
  deadlineMs?: number;
}

export function resolveKnowledgeDeadline(options?: KnowledgeCallOptions): number | undefined {
  const { signal, deadlineMs } = options ?? {};
  if (deadlineMs !== undefined && (!Number.isFinite(deadlineMs) || deadlineMs <= 0)) {
    throw new Error('deadlineMs da Base de Conhecimento deve ser um número finito maior que zero.');
  }
  signal?.throwIfAborted();
  return deadlineMs === undefined ? undefined : Date.now() + deadlineMs;
}

function erroDeadline(): Error {
  const erro = new Error('Deadline da Base de Conhecimento estourado.');
  erro.name = 'TimeoutError';
  return erro;
}

export function throwIfKnowledgeAborted(
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
): void {
  signal?.throwIfAborted();
  if (deadlineAt !== undefined && Date.now() >= deadlineAt) throw erroDeadline();
}

export function isKnowledgeAbort(
  err: unknown,
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
): boolean {
  if (signal?.aborted) return true;
  if (deadlineAt !== undefined && Date.now() >= deadlineAt) return true;
  const nome = (err as { name?: unknown } | null)?.name;
  return nome === 'AbortError' || nome === 'TimeoutError';
}

/** Teto servidor por statement SQL cru da Base de Conhecimento, mesmo sem deadline do chamador. */
export const KNOWLEDGE_QUERY_TIMEOUT_MS = 15_000;

/** Executor SQL mínimo de uma transação Prisma já aberta (sem acoplar este módulo ao client). */
export interface KnowledgeSqlExecutor {
  $executeRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/**
 * Quanto o próximo statement pode rodar no Postgres: o menor entre o teto por query e o
 * restante do deadline total. Já abortado/expirado falha antes de qualquer SQL.
 */
export function knowledgeStatementTimeoutMs(
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
  capMs: number = KNOWLEDGE_QUERY_TIMEOUT_MS,
  now: number = Date.now(),
): number {
  if (!Number.isFinite(capMs) || capMs <= 0) {
    throw new Error('Teto de query da Base de Conhecimento deve ser finito e maior que zero.');
  }
  signal?.throwIfAborted();
  if (deadlineAt !== undefined && now >= deadlineAt) throw erroDeadline();
  const restante = deadlineAt === undefined ? capMs : deadlineAt - now;
  return Math.max(1, Math.min(Math.ceil(capMs), Math.ceil(restante)));
}

/**
 * Aplica `statement_timeout` só nesta transação (`set_config(..., true)` = SET LOCAL).
 * Deve ser chamado imediatamente antes de cada statement quando há deadline, para o teto
 * acompanhar o restante; sem deadline, o teto fixo continua boundando a query no servidor
 * mesmo se o chamador abortar a espera no cliente.
 */
export async function applyKnowledgeStatementTimeout(
  tx: KnowledgeSqlExecutor,
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
  capMs: number = KNOWLEDGE_QUERY_TIMEOUT_MS,
): Promise<number> {
  const timeoutMs = knowledgeStatementTimeoutMs(signal, deadlineAt, capMs);
  await tx.$executeRaw`SELECT set_config('statement_timeout', ${`${timeoutMs}ms`}, true)`;
  throwIfKnowledgeAborted(signal, deadlineAt);
  return timeoutMs;
}

/** Erro do Postgres ao cancelar statement pelo `statement_timeout` (SQLSTATE 57014). */
export function isKnowledgeStatementTimeout(err: unknown): boolean {
  const candidato = err as
    | { code?: unknown; message?: unknown; meta?: { code?: unknown } }
    | null
    | undefined;
  if (candidato?.code === '57014' || candidato?.meta?.code === '57014') return true;
  return (
    typeof candidato?.message === 'string' &&
    /canceling statement due to statement timeout/i.test(candidato.message)
  );
}

/** Espera `fn()` com race de abort/deadline; já abortado/expirado nem invoca `fn`. */
export async function withKnowledgeDeadline<T>(
  fn: () => Promise<T>,
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
): Promise<T> {
  throwIfKnowledgeAborted(signal, deadlineAt);
  if (!signal && deadlineAt === undefined) return fn();
  let aoAbortar: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<never>((_resolve, reject) => {
        if (signal) {
          aoAbortar = () => reject(signal.reason);
          signal.addEventListener('abort', aoAbortar, { once: true });
        }
        if (deadlineAt !== undefined) {
          timer = setTimeout(() => reject(erroDeadline()), Math.max(0, deadlineAt - Date.now()));
        }
      }),
    ]);
  } finally {
    if (signal && aoAbortar) signal.removeEventListener('abort', aoAbortar);
    if (timer) clearTimeout(timer);
  }
}

/** Job BullMQ mínimo para espera cancelável (sem acoplar este módulo à fila, dono Pina). */
export interface KnowledgeQueueJob<T> {
  waitUntilFinished(events: unknown): Promise<T>;
  remove(): Promise<unknown>;
}

/**
 * Espera o job da fila com abort/deadline do chamador (H70).
 *
 * Ao cancelar, tenta `job.remove()`: job ainda waiting/delayed é removido e nunca roda;
 * job já ativo não pode ser removido pelo BullMQ — o erro vai para `onCancelError` e o
 * processamento segue no worker (cancelamento cooperativo é MOD-04 do dono da fila).
 * A rejeição propagada é sempre a do abort/deadline, nunca a do remove.
 */
export async function waitKnowledgeJob<T>(
  job: KnowledgeQueueJob<T>,
  events: unknown,
  options?: KnowledgeCallOptions & { onCancelError?: (err: unknown) => void },
): Promise<T> {
  let deadlineAt: number | undefined;
  try {
    deadlineAt = resolveKnowledgeDeadline(options);
    return await withKnowledgeDeadline(
      () => job.waitUntilFinished(events),
      options?.signal,
      deadlineAt,
    );
  } catch (err) {
    if (isKnowledgeAbort(err, options?.signal, deadlineAt)) {
      try {
        await job.remove();
      } catch (removeErr) {
        options?.onCancelError?.(removeErr);
      }
    }
    throw err;
  }
}
