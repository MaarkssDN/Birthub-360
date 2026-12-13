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
