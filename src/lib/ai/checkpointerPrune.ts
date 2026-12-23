/**
 * Plano de prune do checkpointer LangGraph (H70).
 *
 * O critério antigo do worker era só o sufixo `-<13 dígitos>` do `thread_id`:
 * um nome reutilizável com timestamp antigo apagava dado vivo (checkpoint
 * recente na mesma thread) e as threads namespaceadas atuais
 * (`tenant:user:session:OPS|SDR|SWARM|<agentType>`, ver sessionKey.ts) nunca
 * eram apagadas — órfãs para sempre após cada troca de namespace.
 *
 * Este plano é fail-closed e não decide retenção nova:
 * - Só a classe legada (a que o prune já apagava) pode ser apagada, e só com
 *   inatividade comprovada: sufixo antigo E `ts` de TODOS os checkpoints
 *   parseável, sem nenhum no futuro, e o mais recente também antigo. O
 *   `checkpoint` JSONB gravado pelo PostgresSaver carrega `ts` ISO do
 *   checkpoint (createCheckpoint), então a atividade real é observável sem
 *   schema novo.
 * - Namespaceadas e desconhecidas entram só no inventário (contagens por
 *   classe, incluindo inativas): apagar essas classes é decisão de retenção
 *   por classe do dono de retenção/expurgo (Olavo 15), não deste plano.
 * - Lote com teto, mais antigas primeiro, `hasMore` explícito.
 * - A leitura é paginada por `thread_id` (keyset sobre a PK) e o acumulador
 *   retém só contagens + `batchLimit + 1` elegíveis: sem índice novo/schema,
 *   o inventário completo não volta inteiro para a memória do worker. A
 *   varredura total no banco continua proporcional aos checkpoints (índice
 *   sobre `(checkpoint->>'ts')`/rollup é decisão de schema do dono).
 */

export type CheckpointerThreadClass = 'namespaced' | 'legacy-timestamp' | 'unknown';

export interface CheckpointerThreadSummary {
  threadId: string;
  checkpointCount: number;
  /** Checkpoints cujo `ts` está ausente ou fora do formato ISO esperado. */
  invalidTimestampCount: number;
  /** Maior `ts` textual entre os checkpoints da thread (ISO), ou null. */
  lastCheckpointAt: string | null;
}

export interface CheckpointerPruneClassCounts {
  total: number;
  inactive: number;
  blockedInvalidTimestamp: number;
  eligible: number;
}

export interface CheckpointerPrunePlan {
  cutoffMs: number;
  deleteThreadIds: string[];
  hasMore: boolean;
  counts: Record<CheckpointerThreadClass, CheckpointerPruneClassCounts>;
}

const LEGACY_TIMESTAMP_SUFFIX = /-(\d{13})$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

export function classifyCheckpointerThread(threadId: string): CheckpointerThreadClass {
  const segments = threadId.split(':');
  if (segments.length >= 3 && segments.every((segment) => segment.trim().length > 0)) {
    return 'namespaced';
  }
  if (LEGACY_TIMESTAMP_SUFFIX.test(threadId)) return 'legacy-timestamp';
  return 'unknown';
}
function emptyCounts(): CheckpointerPruneClassCounts {
  return { total: 0, inactive: 0, blockedInvalidTimestamp: 0, eligible: 0 };
}

export interface CheckpointerPruneOptions {
  nowMs: number;
  maxAgeMs: number;
  batchLimit: number;
}

function validateOptions(options: CheckpointerPruneOptions): void {
  const { nowMs, maxAgeMs, batchLimit } = options;
  if (!Number.isFinite(nowMs) || nowMs <= 0) {
    throw new Error('planCheckpointerPrune: nowMs inválido');
  }
  if (!Number.isFinite(maxAgeMs) || maxAgeMs <= 0) {
    throw new Error('planCheckpointerPrune: maxAgeMs inválido');
  }
  if (!Number.isInteger(batchLimit) || batchLimit <= 0) {
    throw new Error('planCheckpointerPrune: batchLimit inválido');
  }
}

type EligibleThread = { threadId: string; lastMs: number };

function compareEligible(a: EligibleThread, b: EligibleThread): number {
  return a.lastMs - b.lastMs || a.threadId.localeCompare(b.threadId);
}

/**
 * Acumulador incremental do plano: recebe páginas de threads e retém somente
 * as contagens por classe e os `batchLimit + 1` elegíveis mais antigos (o
 * `+1` prova `hasMore` sem guardar todos os elegíveis). Memória O(batchLimit),
 * independente do total de threads/checkpoints inventariados.
 */
export class CheckpointerPruneAccumulator {
  readonly #nowMs: number;
  readonly #cutoffMs: number;
  readonly #batchLimit: number;
  readonly #counts: CheckpointerPrunePlan['counts'] = {
    namespaced: emptyCounts(),
    'legacy-timestamp': emptyCounts(),
    unknown: emptyCounts(),
  };
  #retained: EligibleThread[] = [];
  #eligibleTotal = 0;

  constructor(options: CheckpointerPruneOptions) {
    validateOptions(options);
    this.#nowMs = options.nowMs;
    this.#cutoffMs = options.nowMs - options.maxAgeMs;
    this.#batchLimit = options.batchLimit;
  }

  addPage(threads: readonly CheckpointerThreadSummary[]): void {
    for (const thread of threads) {
      const threadClass = classifyCheckpointerThread(thread.threadId);
      const classCounts = this.#counts[threadClass];
      classCounts.total += 1;

      const lastMs =
        thread.lastCheckpointAt && ISO_TIMESTAMP.test(thread.lastCheckpointAt)
          ? Date.parse(thread.lastCheckpointAt)
          : Number.NaN;
      const timestampsTrustworthy =
        Number.isInteger(thread.checkpointCount) &&
        thread.checkpointCount > 0 &&
        thread.invalidTimestampCount === 0 &&
        Number.isFinite(lastMs) &&
        lastMs <= this.#nowMs;
      if (!timestampsTrustworthy) {
        classCounts.blockedInvalidTimestamp += 1;
        continue;
      }

      if (lastMs >= this.#cutoffMs) continue;
      classCounts.inactive += 1;

      if (threadClass !== 'legacy-timestamp') continue;
      const suffixMatch = thread.threadId.match(LEGACY_TIMESTAMP_SUFFIX);
      const suffixMs = suffixMatch ? Number.parseInt(suffixMatch[1], 10) : Number.NaN;
      if (!Number.isFinite(suffixMs) || suffixMs >= this.#cutoffMs) continue;

      classCounts.eligible += 1;
      this.#eligibleTotal += 1;
      this.#retained.push({ threadId: thread.threadId, lastMs });
    }
    // Poda por página: nunca retém mais que batchLimit+1 entre páginas.
    if (this.#retained.length > this.#batchLimit + 1) {
      this.#retained.sort(compareEligible);
      this.#retained.length = this.#batchLimit + 1;
    }
  }

  plan(): CheckpointerPrunePlan {
    const retained = [...this.#retained].sort(compareEligible);
    return {
      cutoffMs: this.#cutoffMs,
      deleteThreadIds: retained.slice(0, this.#batchLimit).map((entry) => entry.threadId),
      hasMore: this.#eligibleTotal > this.#batchLimit,
      counts: this.#counts,
    };
  }
}

export function planCheckpointerPrune(
  threads: readonly CheckpointerThreadSummary[],
  options: CheckpointerPruneOptions,
): CheckpointerPrunePlan {
  const accumulator = new CheckpointerPruneAccumulator(options);
  accumulator.addPage(threads);
  return accumulator.plan();
}

/**
 * Revalidação pré-delete: o snapshot do inventário pode ficar velho entre a
 * leitura paginada e a deleção — thread legada reativada nesse intervalo não
 * pode ser apagada com base na leitura antiga. Só segue elegível se o resumo
 * fresco, relido fora do snapshot, ainda passa no mesmo critério fail-closed.
 * Resumo ausente (thread já sumiu) não é elegível.
 */
export function isCheckpointerThreadStillEligible(
  summary: CheckpointerThreadSummary | null,
  options: CheckpointerPruneOptions,
): boolean {
  if (!summary) return false;
  return planCheckpointerPrune([summary], options).deleteThreadIds.includes(summary.threadId);
}

export interface CheckpointerPruneSnapshotSegment {
  segmentStartedAtMs: number;
  nowMs: number;
  segmentPages: number;
  maxSegmentMs: number;
  maxSegmentPages: number;
}

/**
 * Teto do snapshot do inventário: uma transação REPEATABLE READ aberta segura
 * o horizonte xmin e retarda o vacuum enquanto durar — com páginas de até
 * 30s e total de páginas sem teto, a varredura diária seguraria o horizonte
 * por tempo proporcional ao inventário inteiro. O worker reinicia o snapshot
 * por segmento (COMMIT + BEGIN) ao atingir o teto de tempo ou de páginas:
 * as contagens passam a ser consistentes por segmento, não globalmente, mas
 * a segurança da deleção não depende do snapshot (revalidação fresca
 * pré-delete) e o cursor keyset monotônico impede contar a mesma thread duas
 * vezes entre segmentos. Thread criada atrás do cursor fica para a próxima
 * rodada; reativada à frente é vista fresca no segmento seguinte.
 */
export function shouldRestartCheckpointerPruneSnapshot(
  segment: CheckpointerPruneSnapshotSegment,
): boolean {
  const { segmentStartedAtMs, nowMs, segmentPages, maxSegmentMs, maxSegmentPages } = segment;
  if (!Number.isFinite(segmentStartedAtMs) || segmentStartedAtMs <= 0) {
    throw new Error('shouldRestartCheckpointerPruneSnapshot: segmentStartedAtMs inválido');
  }
  if (!Number.isFinite(nowMs) || nowMs < segmentStartedAtMs) {
    throw new Error('shouldRestartCheckpointerPruneSnapshot: nowMs inválido');
  }
  if (!Number.isInteger(segmentPages) || segmentPages < 0) {
    throw new Error('shouldRestartCheckpointerPruneSnapshot: segmentPages inválido');
  }
  if (!Number.isFinite(maxSegmentMs) || maxSegmentMs <= 0) {
    throw new Error('shouldRestartCheckpointerPruneSnapshot: maxSegmentMs inválido');
  }
  if (!Number.isInteger(maxSegmentPages) || maxSegmentPages <= 0) {
    throw new Error('shouldRestartCheckpointerPruneSnapshot: maxSegmentPages inválido');
  }
  return segmentPages >= maxSegmentPages || nowMs - segmentStartedAtMs >= maxSegmentMs;
}

/** Resumo fresco de uma thread, para a revalidação pré-delete. */
export function buildCheckpointerThreadSummaryQuery(threadId: string): {
  text: string;
  values: [string];
} {
  if (!threadId) {
    throw new Error('buildCheckpointerThreadSummaryQuery: threadId inválido');
  }
  return {
    text: `SELECT c.thread_id,
                  count(*)::int AS checkpoint_count,
                  count(*) FILTER (
                    WHERE c.checkpoint->>'ts' IS NULL
                       OR c.checkpoint->>'ts' !~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$'
                  )::int AS invalid_timestamp_count,
                  max(c.checkpoint->>'ts') AS last_checkpoint_at
             FROM checkpoints c
            WHERE c.thread_id = $1
            GROUP BY c.thread_id`,
    values: [threadId],
  };
}

/**
 * Página do inventário: keyset por `thread_id` sobre a PK
 * `(thread_id, checkpoint_ns, checkpoint_id)`, agregando só as threads da
 * página. Sem `OFFSET` (custo cresce com a página) e sem trazer todas as
 * threads numa resposta só. A agregação por thread continua lendo os
 * checkpoints dela — bound de transferência/memória, não de varredura total.
 */
export function buildCheckpointerPrunePageQuery(
  afterThreadId: string | null,
  pageLimit: number,
): { text: string; values: [string | null, number] } {
  if (!Number.isInteger(pageLimit) || pageLimit <= 0) {
    throw new Error('buildCheckpointerPrunePageQuery: pageLimit inválido');
  }
  return {
    text: `WITH page AS (
             SELECT thread_id
               FROM checkpoints
              WHERE ($1::text IS NULL OR thread_id > $1)
              GROUP BY thread_id
              ORDER BY thread_id
              LIMIT $2
           )
           SELECT c.thread_id,
                  count(*)::int AS checkpoint_count,
                  count(*) FILTER (
                    WHERE c.checkpoint->>'ts' IS NULL
                       OR c.checkpoint->>'ts' !~ '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?(Z|[+-]\\d{2}:\\d{2})$'
                  )::int AS invalid_timestamp_count,
                  max(c.checkpoint->>'ts') AS last_checkpoint_at
             FROM checkpoints c
             JOIN page ON page.thread_id = c.thread_id
            GROUP BY c.thread_id
            ORDER BY c.thread_id`,
    values: [afterThreadId, pageLimit],
  };
}
