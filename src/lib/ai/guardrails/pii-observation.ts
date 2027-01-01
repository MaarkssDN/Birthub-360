/**
 * Observação (shadow) de PII brasileira — somente relatório, nunca bloqueia.
 *
 * Fase de observação do plano shadow → enforce (Blueprint 45, item 13):
 * analisa o texto com os reconhecedores BR (P4) e devolve apenas contagens
 * por entidade e banda de limiar, para comparar com o detector legado sem
 * alterar nenhum envio. Garantias deste módulo:
 *
 * - Nunca lança: qualquer erro de detecção vira `{ ok: false }` contável.
 * - Nunca bloqueia, redige ou devolve o texto: o relatório não contém
 *   texto, span nem valor — só entidade, banda e contagem.
 * - Não é ligado a tráfego real por este lote: shadow sobre texto real é
 *   tratamento e exige decisão separada (base legal/retenção). O uso
 *   previsto é replay/canário sintético via harness
 *   (`pii-harness.ts`) e, depois de G4 + decisão, caminho piloto nomeado.
 * - Enforce continua sendo `prepareForExternalProvider` (fail-closed);
 *   observação não é fallback dele nem o substitui.
 */
import {
  PII_ACTION_THRESHOLD,
  PII_REVIEW_THRESHOLD,
  type PiiEntityType,
  type PiiSpan,
  detectPiiBr,
} from './pii-recognizers-br.js';

export type PiiObservationBand = 'action' | 'review';

export interface PiiObservationReport {
  /** false quando a análise falhou ou foi pulada; nunca significa bloqueio. */
  ok: boolean;
  /** Código contável da falha/pulo, sem eco do texto. */
  errorCode?: 'DETECTOR_ERROR' | 'TEXT_TOO_LONG' | 'EMPTY_TEXT' | 'INVALID_MAX_CHARS';
  /** Comprimento analisado (caracteres), para latência/teto auditáveis. */
  textLength: number;
  /** Contagem de spans na banda de ação automática (>= limiar de ação). */
  actionCounts: Partial<Record<PiiEntityType, number>>;
  /** Contagem de spans só na banda de revisão (sem ação automática). */
  reviewCounts: Partial<Record<PiiEntityType, number>>;
  actionTotal: number;
  reviewTotal: number;
  /**
   * Divergência vs. legado, quando o chamador informa o veredito legado.
   * `p4Only` = legado liberou e o P4 acharia ação; `legacyOnly` = legado
   * bloqueou e o P4 não acharia ação. Contagem de documentos, sem valores.
   */
  divergence?: 'agree' | 'p4Only' | 'legacyOnly';
}

export interface PiiObservationOptions {
  /** Teto de caracteres por análise; acima dele a observação é pulada. */
  maxChars?: number;
  /** Veredito do detector legado no mesmo texto, se já calculado. */
  legacyBlocked?: boolean;
  /** Detector injetável para teste de falha; padrão é o P4 real. */
  detect?: (text: string, threshold: number) => PiiSpan[];
}

/** Teto padrão alinhado ao orçamento de análise do plano (doc. longo). */
export const PII_OBSERVATION_MAX_CHARS = 10_000;

function countByEntity(spans: PiiSpan[]): Partial<Record<PiiEntityType, number>> {
  const counts: Partial<Record<PiiEntityType, number>> = {};
  for (const span of spans) counts[span.entity] = (counts[span.entity] ?? 0) + 1;
  return counts;
}

/**
 * Observa um texto sem efeito colateral sobre o caminho do chamador.
 * Span na banda de revisão é o que aparece no limiar de revisão e some no
 * limiar de ação (ex.: CEP/placa sem contexto) — contado à parte para a
 * calibração não virar redação nem passagem silenciosa.
 */
export function observePii(text: string, opts: PiiObservationOptions = {}): PiiObservationReport {
  const maxChars = opts.maxChars ?? PII_OBSERVATION_MAX_CHARS;
  const base: PiiObservationReport = {
    ok: false,
    textLength: typeof text === 'string' ? text.length : 0,
    actionCounts: {},
    reviewCounts: {},
    actionTotal: 0,
    reviewTotal: 0,
  };
  if (typeof text !== 'string' || text.length === 0) {
    return { ...base, errorCode: 'EMPTY_TEXT' };
  }
  // G4 R1: teto NaN/Infinity/não-número desligaria o teto em silêncio
  // (len > NaN é false). Observação não lança: vira falha contável.
  if (!Number.isFinite(maxChars) || maxChars <= 0) {
    return { ...base, errorCode: 'INVALID_MAX_CHARS' };
  }
  if (text.length > maxChars) {
    // Pular a observação nunca libera nem bloqueia: quem decide o envio é
    // o caminho legado/enforce, não este relatório.
    return { ...base, errorCode: 'TEXT_TOO_LONG' };
  }
  try {
    const detect = opts.detect ?? detectPiiBr;
    const action = detect(text, PII_ACTION_THRESHOLD);
    const withReview = detect(text, PII_REVIEW_THRESHOLD);
    const actionKeys = new Set(action.map((s) => `${s.start}:${s.end}:${s.entity}`));
    const review = withReview.filter((s) => !actionKeys.has(`${s.start}:${s.end}:${s.entity}`));
    const report: PiiObservationReport = {
      ok: true,
      textLength: text.length,
      actionCounts: countByEntity(action),
      reviewCounts: countByEntity(review),
      actionTotal: action.length,
      reviewTotal: review.length,
    };
    if (opts.legacyBlocked !== undefined) {
      const p4Blocked = action.length > 0;
      report.divergence =
        p4Blocked === opts.legacyBlocked ? 'agree' : p4Blocked ? 'p4Only' : 'legacyOnly';
    }
    return report;
  } catch {
    return { ...base, errorCode: 'DETECTOR_ERROR' };
  }
}

/** Agrega relatórios de um replay sintético em contagens de rodada. */
export interface PiiObservationSummary {
  documents: number;
  ok: number;
  failed: number;
  actionTotal: number;
  reviewTotal: number;
  actionCounts: Partial<Record<PiiEntityType, number>>;
  reviewCounts: Partial<Record<PiiEntityType, number>>;
  divergence: Record<'agree' | 'p4Only' | 'legacyOnly', number>;
}

export function summarizeObservations(reports: PiiObservationReport[]): PiiObservationSummary {
  const summary: PiiObservationSummary = {
    documents: reports.length,
    ok: 0,
    failed: 0,
    actionTotal: 0,
    reviewTotal: 0,
    actionCounts: {},
    reviewCounts: {},
    divergence: { agree: 0, p4Only: 0, legacyOnly: 0 },
  };
  const merge = (
    target: Partial<Record<PiiEntityType, number>>,
    source: Partial<Record<PiiEntityType, number>>,
  ) => {
    for (const [entity, count] of Object.entries(source)) {
      const key = entity as PiiEntityType;
      target[key] = (target[key] ?? 0) + (count ?? 0);
    }
  };
  for (const report of reports) {
    if (report.ok) summary.ok += 1;
    else summary.failed += 1;
    summary.actionTotal += report.actionTotal;
    summary.reviewTotal += report.reviewTotal;
    merge(summary.actionCounts, report.actionCounts);
    merge(summary.reviewCounts, report.reviewCounts);
    if (report.divergence) summary.divergence[report.divergence] += 1;
  }
  return summary;
}
