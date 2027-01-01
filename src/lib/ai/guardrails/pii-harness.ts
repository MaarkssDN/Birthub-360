/**
 * Harness de comparação de detectores de PII — métricas puras, dado sintético.
 *
 * Desenho: `preparacao/77-presidio-harness.md` (Blueprint 45). Este módulo
 * não detecta nada sozinho: recebe documentos sintéticos anotados e uma
 * função detectora, e devolve métricas por entidade (span exato), vazamento
 * Tier 1, falsos positivos em negativos, preservação e latência. O
 * relatório carrega só contagens e ids — nunca texto nem valor de PII.
 *
 * Limites: dataset sintético por templates superestima PERSON/ADDRESS por
 * regra; número daqui vale para o dataset declarado (hash no relatório de
 * quem roda), não prova texto livre real nem autoriza enforce.
 */
import type { PiiEntityType, PiiSpan } from './pii-recognizers-br.js';

export interface HarnessGoldSpan {
  start: number;
  end: number;
  entity: PiiEntityType;
  /** `preserve` = trecho legítimo que não pode ser redigido. */
  action: 'redact' | 'preserve' | 'review';
}

export interface HarnessDocument {
  id: string;
  text: string;
  spans: HarnessGoldSpan[];
}

export interface HarnessEntityMetrics {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  /** Limite inferior do IC 95% (Wilson) do recall. */
  recallWilsonLow: number;
}

export interface HarnessResult {
  documents: number;
  perEntity: Partial<Record<PiiEntityType, HarnessEntityMetrics>>;
  /** Documentos com Tier 1 sem cobertura total / documentos com Tier 1. */
  tier1Leakage: number;
  tier1Documents: number;
  /** Spans previstos em documentos sem PII acionável, por 100 negativos. */
  falsePositivesPer100Negatives: number;
  negativeDocuments: number;
  /** Trechos `preserve` intactos / total de trechos `preserve`. */
  preservation: number;
  preserveSpans: number;
  latencyMs: { p50: number; p95: number; p99: number };
  /** Ids com FN Tier 1, para causa registrada sem expor valor. */
  tier1FalseNegativeIds: string[];
}

export const TIER1_ENTITIES: ReadonlySet<PiiEntityType> = new Set([
  'BR_CPF',
  'EMAIL_ADDRESS',
  'PHONE_BR',
  'CREDIT_CARD',
  'PIX_KEY',
]);

export function wilsonLowerBound(successes: number, total: number): number {
  if (total === 0) return 0;
  const z = 1.96;
  const ph = successes / total;
  const den = 1 + (z * z) / total;
  const center = ph + (z * z) / (2 * total);
  const margin = z * Math.sqrt((ph * (1 - ph) + (z * z) / (4 * total)) / total);
  return (center - margin) / den;
}

export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  a.start < b.end && b.start < a.end;

/**
 * Avalia um detector contra documentos anotados. Acerto exige span exato
 * (entidade + intervalo); vazamento usa cobertura total do span Tier 1 por
 * qualquer previsão, porque redação parcial ainda expõe o restante.
 */
export function evaluateDetector(
  documents: HarnessDocument[],
  detect: (text: string) => PiiSpan[],
  now: () => number = () => performance.now(),
): HarnessResult {
  const counts = new Map<PiiEntityType, { tp: number; fp: number; fn: number }>();
  const get = (entity: PiiEntityType) => {
    if (!counts.has(entity)) counts.set(entity, { tp: 0, fp: 0, fn: 0 });
    return counts.get(entity) as { tp: number; fp: number; fn: number };
  };
  const latencies: number[] = [];
  let tier1Documents = 0;
  let leakedDocuments = 0;
  let negativeDocuments = 0;
  let falsePositivesInNegatives = 0;
  let preserveSpans = 0;
  let preservedSpans = 0;
  const tier1FalseNegativeIds: string[] = [];

  for (const doc of documents) {
    const started = now();
    const predicted = detect(doc.text);
    latencies.push(now() - started);

    const goldRedact = doc.spans.filter((s) => s.action === 'redact');
    const goldKeys = new Set(goldRedact.map((s) => `${s.start}:${s.end}:${s.entity}`));
    const predictedKeys = new Set(predicted.map((s) => `${s.start}:${s.end}:${s.entity}`));

    for (const span of predicted) {
      if (goldKeys.has(`${span.start}:${span.end}:${span.entity}`)) get(span.entity).tp += 1;
      else get(span.entity).fp += 1;
    }
    let leaked = false;
    for (const gold of goldRedact) {
      if (!predictedKeys.has(`${gold.start}:${gold.end}:${gold.entity}`)) {
        get(gold.entity).fn += 1;
        if (TIER1_ENTITIES.has(gold.entity)) tier1FalseNegativeIds.push(doc.id);
      }
      if (TIER1_ENTITIES.has(gold.entity)) {
        const covered = predicted.some((p) => p.start <= gold.start && p.end >= gold.end);
        if (!covered) leaked = true;
      }
    }
    if (goldRedact.some((s) => TIER1_ENTITIES.has(s.entity))) {
      tier1Documents += 1;
      if (leaked) leakedDocuments += 1;
    }
    if (goldRedact.length === 0) {
      negativeDocuments += 1;
      falsePositivesInNegatives += predicted.length;
    }
    for (const gold of doc.spans.filter((s) => s.action === 'preserve')) {
      preserveSpans += 1;
      if (!predicted.some((p) => overlaps(p, gold))) preservedSpans += 1;
    }
  }

  const perEntity: HarnessResult['perEntity'] = {};
  for (const [entity, c] of counts) {
    perEntity[entity] = {
      ...c,
      precision: c.tp + c.fp > 0 ? c.tp / (c.tp + c.fp) : 1,
      recall: c.tp + c.fn > 0 ? c.tp / (c.tp + c.fn) : 1,
      recallWilsonLow: wilsonLowerBound(c.tp, c.tp + c.fn),
    };
  }

  return {
    documents: documents.length,
    perEntity,
    tier1Leakage: tier1Documents > 0 ? leakedDocuments / tier1Documents : 0,
    tier1Documents,
    falsePositivesPer100Negatives:
      negativeDocuments > 0 ? (falsePositivesInNegatives / negativeDocuments) * 100 : 0,
    negativeDocuments,
    preservation: preserveSpans > 0 ? preservedSpans / preserveSpans : 1,
    preserveSpans,
    latencyMs: {
      p50: percentile(latencies, 50),
      p95: percentile(latencies, 95),
      p99: percentile(latencies, 99),
    },
    tier1FalseNegativeIds,
  };
}

/** Categoria de negativo duro para medir falso positivo por causa. */
export interface FalsePositiveCategory {
  name: string;
  /** Textos sintéticos sem PII acionável. */
  documents: string[];
  /**
   * `preserve`: nada pode cair na banda de ação nem na de revisão.
   * `review`: banda de revisão é aceita e contada; ação automática é FP.
   * `policy`: ação automática conhecida cuja preservação é decisão de
   * política pendente (ex.: e-mail genérico, empresa, endereço comercial)
   * — contada à parte para não maquiar o FP das demais categorias.
   */
  expected: 'preserve' | 'review' | 'policy';
}

export interface FalsePositiveCategoryResult {
  name: string;
  expected: FalsePositiveCategory['expected'];
  documents: number;
  /** Documentos com ao menos um span na banda de ação (FP acionável). */
  actionDocuments: number;
  actionSpans: number;
  /** Documentos só na banda de revisão (custo de fila, não redação). */
  reviewDocuments: number;
  reviewSpans: number;
  actionByEntity: Partial<Record<PiiEntityType, number>>;
  reviewByEntity: Partial<Record<PiiEntityType, number>>;
}

/**
 * Mede FP por categoria usando as duas bandas de limiar. O detector recebe
 * o limiar explicitamente para o mesmo instrumento servir a variantes de
 * calibração sem mudar o código medido.
 */
export function evaluateFalsePositives(
  categories: FalsePositiveCategory[],
  detect: (text: string, threshold: number) => PiiSpan[],
  thresholds: { action: number; review: number },
): FalsePositiveCategoryResult[] {
  // G4 R1: limiar NaN/Infinity zeraria a detecção e maquiaria FP como 0.
  if (!Number.isFinite(thresholds.action) || !Number.isFinite(thresholds.review)) {
    throw new RangeError('limiares do harness de FP precisam ser números finitos');
  }
  return categories.map((category) => {
    const result: FalsePositiveCategoryResult = {
      name: category.name,
      expected: category.expected,
      documents: category.documents.length,
      actionDocuments: 0,
      actionSpans: 0,
      reviewDocuments: 0,
      reviewSpans: 0,
      actionByEntity: {},
      reviewByEntity: {},
    };
    for (const text of category.documents) {
      const action = detect(text, thresholds.action);
      const actionKeys = new Set(action.map((s) => `${s.start}:${s.end}:${s.entity}`));
      const review = detect(text, thresholds.review).filter(
        (s) => !actionKeys.has(`${s.start}:${s.end}:${s.entity}`),
      );
      if (action.length > 0) result.actionDocuments += 1;
      if (review.length > 0) result.reviewDocuments += 1;
      result.actionSpans += action.length;
      result.reviewSpans += review.length;
      for (const span of action) {
        result.actionByEntity[span.entity] = (result.actionByEntity[span.entity] ?? 0) + 1;
      }
      for (const span of review) {
        result.reviewByEntity[span.entity] = (result.reviewByEntity[span.entity] ?? 0) + 1;
      }
    }
    return result;
  });
}
