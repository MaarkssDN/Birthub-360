/**
 * syncCompleteness.ts — Agente 59 (Ruy), C62/C63 (B-11/B-12).
 *
 * Decisão pura e testável de completude/saúde da sincronização Bitrix.
 * Sem I/O, sem segredo, sem payload: só contagens, cursores e timestamps.
 *
 * Por que existe (evidência na base fa85e988):
 * - B-12: `extractionPagination.ts` declarava `total` na resposta mas nunca o
 *   conferia; página vazia com `next` presente também virava
 *   `pagesExhausted: true`. Resultado: extração truncada podia terminar
 *   `completed` e avançar o checkpoint, pulando registros nunca lidos.
 * - B-11: o alerta vigente exige 5 falhas/15min; uma única regra falhando a
 *   cada tick de 15min gera 1/15min e nunca alerta. Silêncio (sem sucesso)
 *   também não tinha decisão de alerta própria para o tick de sync.
 *
 * Quem chama: 52 (Lino) em extractionPagination/extraction, 53 (Vega) em
 * syncRules, 95 (Íon) nas regras de alerta — ver handoffs. Este módulo é do
 * 59; a fiação nos arquivos dos donos vai como patch/handoff (§14/§15/§18).
 */

export type CompletenessReason =
  | 'page-cap'
  | 'cancelled'
  | 'total-mismatch'
  | 'empty-page-with-next'
  | 'cursor-pending';

export interface ExtractionCompletenessInput {
  /** Paginação terminou pelo critério da origem (sem next). */
  pagesExhausted: boolean;
  cancelled: boolean;
  /** Registros efetivamente recebidos/gravados nesta entidade (inclui retomada). */
  received: number;
  /** Total informado pela origem (`data.total`); null/undefined = origem não informou. */
  expectedTotal?: number | null;
  /** Cursor da próxima página não lida; null = nenhuma pendente conhecida. */
  nextStart?: number | null;
  /** Página vazia recebida ainda com cursor `next` presente. */
  emptyPageWithNext?: boolean;
}

export interface ExtractionCompleteness {
  status: 'complete' | 'partial';
  completeness: 'proven' | 'unproven';
  reasons: CompletenessReason[];
  /** Pode retomar do cursor sem reler o já gravado. */
  resumable: boolean;
  resumeCursor: number | null;
  /** Só completude provada pode avançar checkpoint/watermark. */
  canAdvanceCheckpoint: boolean;
}

/**
 * Completude só é `proven` quando TODAS as provas valem (frente 10, §5.3):
 * esgotou a paginação, não cancelou, sem cursor pendente, sem página vazia
 * com next e, quando a origem informa total, recebido == esperado.
 * Qualquer dúvida => partial/unproven, nunca definitivo.
 */
export function assessExtractionCompleteness(
  input: ExtractionCompletenessInput,
): ExtractionCompleteness {
  const reasons: CompletenessReason[] = [];
  if (input.cancelled) reasons.push('cancelled');
  if (!input.pagesExhausted && !input.cancelled) reasons.push('page-cap');
  if (input.emptyPageWithNext) reasons.push('empty-page-with-next');
  if (input.nextStart != null) reasons.push('cursor-pending');
  if (
    input.expectedTotal != null &&
    Number.isFinite(input.expectedTotal) &&
    input.received !== input.expectedTotal
  ) {
    reasons.push('total-mismatch');
  }

  const proven = reasons.length === 0;
  const resumable = !proven && !input.cancelled && input.nextStart != null;
  return {
    status: proven ? 'complete' : 'partial',
    completeness: proven ? 'proven' : 'unproven',
    reasons,
    resumable,
    resumeCursor: resumable ? (input.nextStart as number) : null,
    canAdvanceCheckpoint: proven,
  };
}

export type SyncAlertReason =
  | 'repeated-failure'
  | 'stale-no-success'
  | 'partial-scan'
  | 'never-succeeded';

export interface SyncHealthInput {
  /** Falhas consecutivas da mesma regra/conexão (zera num sucesso provado). */
  consecutiveFailures: number;
  /** Último sucesso provado; null = nunca houve. */
  lastSuccessAt: Date | null;
  now: Date;
  /** Intervalo esperado entre execuções (tick atual: 15min). */
  expectedIntervalMs: number;
  /** Última varredura parou por teto de páginas (recorte parcial). */
  lastScanPartial?: boolean;
}

export interface SyncHealthDecision {
  alert: boolean;
  severity: 'p1' | 'p2' | null;
  reasons: SyncAlertReason[];
  /** Idade do último sucesso provado; null quando nunca houve. */
  lastSuccessAgeMs: number | null;
}

/** Limiares iniciais († frente 10: calibrar com dados reais). */
export const SYNC_ALERT_THRESHOLDS = {
  consecutiveFailures: 3,
  staleIntervals: 2,
} as const;

/**
 * Decisão de alerta que fecha o ponto cego do limiar agregado:
 * 1 regra falhando todo tick alerta na 3ª falha seguida (~45min), e ausência
 * de sucesso além de 2× o intervalo alerta mesmo sem nenhum erro novo.
 * Parcial repetido é p2 (degradação), não sucesso silencioso.
 */
export function assessSyncHealth(input: SyncHealthInput): SyncHealthDecision {
  const reasons: SyncAlertReason[] = [];
  const ageMs = input.lastSuccessAt ? input.now.getTime() - input.lastSuccessAt.getTime() : null;

  if (input.consecutiveFailures >= SYNC_ALERT_THRESHOLDS.consecutiveFailures) {
    reasons.push('repeated-failure');
  }
  if (ageMs === null) {
    if (input.consecutiveFailures > 0) reasons.push('never-succeeded');
  } else if (ageMs > SYNC_ALERT_THRESHOLDS.staleIntervals * input.expectedIntervalMs) {
    reasons.push('stale-no-success');
  }
  if (input.lastScanPartial) reasons.push('partial-scan');

  const p1 = reasons.some((r) => r !== 'partial-scan');
  return {
    alert: reasons.length > 0,
    severity: reasons.length === 0 ? null : p1 ? 'p1' : 'p2',
    reasons,
    lastSuccessAgeMs: ageMs,
  };
}
