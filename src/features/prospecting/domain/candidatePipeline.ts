import { dedupeCandidates, type DedupCandidate } from './candidateDedup.js';
import {
  rankBySiteSignals,
  type SiteSignalScore,
  type SiteSignalsForScore,
} from './siteSignalScore.js';

/**
 * Pipeline puro de candidatos: deduplica por chave forte e ordena pelo
 * score de sinais do site. Devolve também os descartados com motivo,
 * para o operador auditar o que saiu e por quê.
 */
export interface PipelineCandidate extends DedupCandidate {
  signals: SiteSignalsForScore;
}

export function prepareCandidates<T extends PipelineCandidate>(candidates: T[]): {
  ranked: Array<T & { siteScore: SiteSignalScore }>;
  dropped: Array<{ candidate: T; key: string; reason: string }>;
} {
  const { kept, dropped } = dedupeCandidates(candidates);
  return { ranked: rankBySiteSignals(kept), dropped };
}

/** Resumo auditável do pipeline para o operador decidir o corte. */
export function summarizeCandidates<T extends PipelineCandidate>(candidates: T[]): {
  total: number;
  kept: number;
  dropped: number;
  withEmail: number;
  withPhone: number;
  withCnpj: number;
  blockedByRobots: number;
  averageScore: number;
} {
  const { ranked, dropped } = prepareCandidates(candidates);
  const sum = ranked.reduce((acc, r) => acc + r.siteScore.score, 0);
  return {
    total: candidates.length,
    kept: ranked.length,
    dropped: dropped.length,
    withEmail: ranked.filter((r) => r.signals.emails.length > 0).length,
    withPhone: ranked.filter((r) => r.signals.phones.length > 0).length,
    withCnpj: ranked.filter((r) => (r.signals.cnpjs?.length ?? 0) > 0).length,
    blockedByRobots: ranked.filter((r) => r.signals.blockedByRobots).length,
    averageScore: ranked.length ? Math.round((sum / ranked.length) * 10) / 10 : 0,
  };
}

/**
 * Corte por score mínimo escolhido pelo operador. Devolve os dois lados:
 * quem passa e quem fica, com o score de cada um — corte nunca silencioso.
 */
export function cutByMinScore<T extends PipelineCandidate>(
  candidates: T[],
  minScore: number,
): {
  above: Array<T & { siteScore: SiteSignalScore }>;
  below: Array<T & { siteScore: SiteSignalScore }>;
  dropped: Array<{ candidate: T; key: string; reason: string }>;
} {
  const { ranked, dropped } = prepareCandidates(candidates);
  return {
    above: ranked.filter((r) => r.siteScore.score >= minScore),
    below: ranked.filter((r) => r.siteScore.score < minScore),
    dropped,
  };
}

/** Contagens do corte para o operador ver o efeito antes de aplicar. */
export function summarizeCut<T extends PipelineCandidate>(
  candidates: T[],
  minScore: number,
): { minScore: number; above: number; below: number; dropped: number } {
  const result = cutByMinScore(candidates, minScore);
  return {
    minScore,
    above: result.above.length,
    below: result.below.length,
    dropped: result.dropped.length,
  };
}

/** Primeiros N do ranking, com o restante devolvido — nada some. */
export function topCandidates<T extends PipelineCandidate>(
  candidates: T[],
  limit: number,
): {
  top: Array<T & { siteScore: SiteSignalScore }>;
  rest: Array<T & { siteScore: SiteSignalScore }>;
  dropped: Array<{ candidate: T; key: string; reason: string }>;
} {
  const { ranked, dropped } = prepareCandidates(candidates);
  const safeLimit = Math.max(0, Math.floor(limit));
  return { top: ranked.slice(0, safeLimit), rest: ranked.slice(safeLimit), dropped };
}

/** Faixas de score para leitura rápida do operador. */
export function scoreBands<T extends PipelineCandidate>(candidates: T[]): {
  alta: number;
  media: number;
  baixa: number;
  semSinal: number;
} {
  const { ranked } = prepareCandidates(candidates);
  return {
    alta: ranked.filter((r) => r.siteScore.score >= 70).length,
    media: ranked.filter((r) => r.siteScore.score >= 40 && r.siteScore.score < 70).length,
    baixa: ranked.filter((r) => r.siteScore.score > 0 && r.siteScore.score < 40).length,
    semSinal: ranked.filter((r) => r.siteScore.score === 0).length,
  };
}

/** Mediana do score dos mantidos, para leitura da distribuição. */
export function medianScore<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const scores = ranked.map((r) => r.siteScore.score).sort((a, b) => a - b);
  const mid = Math.floor(scores.length / 2);
  return scores.length % 2 ? scores[mid] : (scores[mid - 1] + scores[mid]) / 2;
}

/** Amplitude do score dos mantidos. */
export function scoreRange<T extends PipelineCandidate>(candidates: T[]): {
  min: number;
  max: number;
} {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return { min: 0, max: 0 };
  const scores = ranked.map((r) => r.siteScore.score);
  return { min: Math.min(...scores), max: Math.max(...scores) };
}

/** Desvio padrão do score dos mantidos. */
export function scoreStdDev<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const scores = ranked.map((r) => r.siteScore.score);
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  const variance = scores.reduce((acc, s) => acc + (s - mean) ** 2, 0) / scores.length;
  return Math.round(Math.sqrt(variance) * 10) / 10;
}

/** Quartis do score dos mantidos. */
export function scoreQuartiles<T extends PipelineCandidate>(candidates: T[]): {
  q1: number;
  median: number;
  q3: number;
} {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return { q1: 0, median: 0, q3: 0 };
  const s = ranked.map((r) => r.siteScore.score).sort((a, b) => a - b);
  const at = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { q1: at(0.25), median: medianScore(candidates), q3: at(0.75) };
}

/** Intervalo interquartil do score dos mantidos. */
export function scoreIqr<T extends PipelineCandidate>(candidates: T[]): number {
  const { q1, q3 } = scoreQuartiles(candidates);
  return q3 - q1;
}

/** Percentil p (0-100) do score dos mantidos. */
export function scorePercentile<T extends PipelineCandidate>(
  candidates: T[],
  p: number,
): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const s = ranked.map((r) => r.siteScore.score).sort((a, b) => a - b);
  const clamped = Math.min(100, Math.max(0, p));
  const idx = Math.min(s.length - 1, Math.floor((clamped / 100) * s.length));
  return s[idx];
}

/** Histograma do score em faixas de 10 pontos (0-9 ... 90-100). */
export function scoreHistogram<T extends PipelineCandidate>(candidates: T[]): number[] {
  const buckets = Array.from({ length: 10 }, () => 0);
  const { ranked } = prepareCandidates(candidates);
  for (const r of ranked) {
    buckets[Math.min(9, Math.floor(r.siteScore.score / 10))] += 1;
  }
  return buckets;
}

/** Moda do score dos mantidos; empate devolve o menor. */
export function scoreMode<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const counts = new Map<number, number>();
  for (const r of ranked) counts.set(r.siteScore.score, (counts.get(r.siteScore.score) ?? 0) + 1);
  let best = 0;
  let bestCount = -1;
  for (const [score, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
    if (count > bestCount) { best = score; bestCount = count; }
  }
  return best;
}

/** Fracao (0-1) dos mantidos com score >= limiar. */
export function scoreShareAbove<T extends PipelineCandidate>(
  candidates: T[],
  threshold: number,
): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const above = ranked.filter((r) => r.siteScore.score >= threshold).length;
  return Math.round((above / ranked.length) * 1000) / 1000;
}

/** Quantidade de mantidos com score >= limiar. */
export function scoreCountAbove<T extends PipelineCandidate>(
  candidates: T[],
  threshold: number,
): number {
  const { ranked } = prepareCandidates(candidates);
  return ranked.filter((r) => r.siteScore.score >= threshold).length;
}

/** Soma do score dos mantidos. */
export function scoreSum<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  return ranked.reduce((acc, r) => acc + r.siteScore.score, 0);
}

/** Media do score dos mantidos, 1 casa decimal. */
export function scoreAverage<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return Math.round((scoreSum(candidates) / ranked.length) * 10) / 10;
}

/** Variancia do score dos mantidos, 1 casa decimal. */
export function scoreVariance<T extends PipelineCandidate>(candidates: T[]): number {
  const sd = scoreStdDev(candidates);
  return Math.round(sd * sd * 10) / 10;
}

/** Quantidade de scores distintos entre os mantidos. */
export function scoreDistinctCount<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  return new Set(ranked.map((r) => r.siteScore.score)).size;
}

/** Quantidade de mantidos empatados no score maximo. */
export function scoreTopTieCount<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const max = Math.max(...ranked.map((r) => r.siteScore.score));
  return ranked.filter((r) => r.siteScore.score === max).length;
}

/** Quantidade de mantidos empatados no score minimo. */
export function scoreBottomTieCount<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const min = Math.min(...ranked.map((r) => r.siteScore.score));
  return ranked.filter((r) => r.siteScore.score === min).length;
}

/** Diferenca entre o maior e o segundo maior score distinto. */
export function scoreTopGap<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const distinct = [...new Set(ranked.map((r) => r.siteScore.score))].sort((a, b) => b - a);
  return distinct.length < 2 ? 0 : distinct[0] - distinct[1];
}

/** Diferenca entre o segundo menor e o menor score distinto. */
export function scoreBottomGap<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const distinct = [...new Set(ranked.map((r) => r.siteScore.score))].sort((a, b) => a - b);
  return distinct.length < 2 ? 0 : distinct[1] - distinct[0];
}

/** Ponto medio entre menor e maior score dos mantidos. */
export function scoreMidrange<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  return (min + max) / 2;
}

/** Media aparada: remove um minimo e um maximo quando ha 3+. */
export function scoreTrimmedMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const scores = ranked.map((r) => r.siteScore.score).sort((a, b) => a - b);
  if (scores.length === 0) return 0;
  const trimmed = scores.length >= 3 ? scores.slice(1, -1) : scores;
  return trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
}

/** Raiz da media dos quadrados dos scores. */
export function scoreRootMeanSquare<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return Math.sqrt(ranked.reduce((a, r) => a + r.siteScore.score ** 2, 0) / ranked.length);
}

/** Desvio absoluto medio em torno da media. */
export function scoreMeanAbsoluteDeviation<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const mean = scoreAverage(candidates);
  return ranked.reduce((a, r) => a + Math.abs(r.siteScore.score - mean), 0) / ranked.length;
}

/** Assimetria (skewness) dos scores; 0 sem dispersao. */
export function scoreSkewness<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const mean = scoreAverage(candidates);
  const sd = scoreStdDev(candidates);
  if (sd === 0) return 0;
  return ranked.reduce((a, r) => a + ((r.siteScore.score - mean) / sd) ** 3, 0) / ranked.length;
}

/** Curtose em excesso dos scores; 0 sem dispersao. */
export function scoreExcessKurtosis<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const mean = scoreAverage(candidates);
  const sd = scoreStdDev(candidates);
  if (sd === 0) return 0;
  return ranked.reduce((a, r) => a + ((r.siteScore.score - mean) / sd) ** 4, 0) / ranked.length - 3;
}

/** Coeficiente de variacao: desvio padrao sobre a media. */
export function scoreCoefficientOfVariation<T extends PipelineCandidate>(candidates: T[]): number {
  const mean = scoreAverage(candidates);
  return mean === 0 ? 0 : scoreStdDev(candidates) / mean;
}

/** Coeficiente de Gini dos scores (0 igual, perto de 1 concentrado). */
export function scoreGini<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const scores = ranked.map((r) => r.siteScore.score).sort((a, b) => a - b);
  const total = scores.reduce((a, b) => a + b, 0);
  if (scores.length === 0 || total === 0) return 0;
  const weighted = scores.reduce((a, s, i) => a + (i + 1) * s, 0);
  return (2 * weighted) / (scores.length * total) - (scores.length + 1) / scores.length;
}

/** Entropia de Shannon das faixas de 10 pontos do histograma. */
export function scoreHistogramEntropy<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return scoreHistogram(candidates).reduce((a, count) => {
    if (count === 0) return a;
    const p = count / ranked.length;
    return a - p * Math.log2(p);
  }, 0);
}

/** Fracao da soma total concentrada no decil superior. */
export function scoreTopDecileShare<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const total = ranked.reduce((a, r) => a + r.siteScore.score, 0);
  if (ranked.length === 0 || total === 0) return 0;
  const k = Math.max(1, Math.ceil(ranked.length * 0.1));
  return ranked.slice(0, k).reduce((a, r) => a + r.siteScore.score, 0) / total;
}

/** Fracao da soma total no decil inferior. */
export function scoreBottomDecileShare<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const total = ranked.reduce((a, r) => a + r.siteScore.score, 0);
  if (ranked.length === 0 || total === 0) return 0;
  const k = Math.max(1, Math.ceil(ranked.length * 0.1));
  return ranked.slice(-k).reduce((a, r) => a + r.siteScore.score, 0) / total;
}

/** Indice Herfindahl das participacoes de score (0 a 1). */
export function scoreHerfindahl<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const total = ranked.reduce((a, r) => a + r.siteScore.score, 0);
  if (ranked.length === 0 || total === 0) return 0;
  return ranked.reduce((a, r) => a + (r.siteScore.score / total) ** 2, 0);
}

/** Numero efetivo de candidatos pela inversa do Herfindahl. */
export function scoreEffectiveCount<T extends PipelineCandidate>(candidates: T[]): number {
  const h = scoreHerfindahl(candidates);
  return h === 0 ? 0 : 1 / h;
}

/** Razao de Palma: decil superior sobre os 40% inferiores. */
export function scorePalmaRatio<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const topK = Math.max(1, Math.ceil(ranked.length * 0.1));
  const bottomK = Math.max(1, Math.ceil(ranked.length * 0.4));
  const bottom = ranked.slice(-bottomK).reduce((a, r) => a + r.siteScore.score, 0);
  return bottom === 0 ? 0 : ranked.slice(0, topK).reduce((a, r) => a + r.siteScore.score, 0) / bottom;
}

/** Razao P90/P10 dos scores. */
export function scoreP90P10Ratio<T extends PipelineCandidate>(candidates: T[]): number {
  const p10 = scorePercentile(candidates, 10);
  return p10 === 0 ? 0 : scorePercentile(candidates, 90) / p10;
}

/** Razao entre quintil superior e inferior da soma. */
export function scoreQuintileRatio<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  const k = Math.max(1, Math.ceil(ranked.length * 0.2));
  const bottom = ranked.slice(-k).reduce((a, r) => a + r.siteScore.score, 0);
  return bottom === 0 ? 0 : ranked.slice(0, k).reduce((a, r) => a + r.siteScore.score, 0) / bottom;
}

/** Indice de Theil T dos scores. */
export function scoreTheil<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const mean = scoreAverage(candidates);
  if (ranked.length === 0 || mean === 0) return 0;
  return ranked.reduce((a, r) => {
    const ratio = r.siteScore.score / mean;
    return ratio === 0 ? a : a + (ratio * Math.log(ratio)) / ranked.length;
  }, 0);
}

/** Indice de Atkinson (epsilon=1, via media geometrica). */
export function scoreAtkinson<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const mean = scoreAverage(candidates);
  if (ranked.length === 0 || mean === 0) return 0;
  if (ranked.some((r) => r.siteScore.score === 0)) return 1;
  const geo = Math.exp(ranked.reduce((a, r) => a + Math.log(r.siteScore.score), 0) / ranked.length);
  return 1 - geo / mean;
}

/** Indice de Hoover: fracao a redistribuir para igualar. */
export function scoreHoover<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const total = ranked.reduce((a, r) => a + r.siteScore.score, 0);
  if (ranked.length === 0 || total === 0) return 0;
  const fair = 1 / ranked.length;
  return ranked.reduce((a, r) => a + Math.abs(r.siteScore.score / total - fair), 0) / 2;
}

/** Desvio logaritmico medio (Theil L); zero torna indefinido -> 0. */
export function scoreMeanLogDeviation<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const mean = scoreAverage(candidates);
  if (ranked.length === 0 || mean === 0 || ranked.some((r) => r.siteScore.score === 0)) return 0;
  return ranked.reduce((a, r) => a + Math.log(mean / r.siteScore.score), 0) / ranked.length;
}

/** Desvio medio relativo: MAD sobre a media. */
export function scoreRelativeMeanDeviation<T extends PipelineCandidate>(candidates: T[]): number {
  const mean = scoreAverage(candidates);
  return mean === 0 ? 0 : scoreMeanAbsoluteDeviation(candidates) / mean;
}

/** Coeficiente de dispersao quartilico (Q3-Q1)/(Q3+Q1). */
export function scoreQuartileDispersion<T extends PipelineCandidate>(candidates: T[]): number {
  const { q1, q3 } = scoreQuartiles(candidates);
  return q3 + q1 === 0 ? 0 : (q3 - q1) / (q3 + q1);
}

/** Assimetria de Bowley pelos quartis. */
export function scoreBowleySkewness<T extends PipelineCandidate>(candidates: T[]): number {
  const { q1, median, q3 } = scoreQuartiles(candidates);
  return q3 - q1 === 0 ? 0 : (q3 + q1 - 2 * median) / (q3 - q1);
}

/** Assimetria de Kelly pelos percentis 10/50/90. */
export function scoreKellySkewness<T extends PipelineCandidate>(candidates: T[]): number {
  const p10 = scorePercentile(candidates, 10);
  const p50 = scorePercentile(candidates, 50);
  const p90 = scorePercentile(candidates, 90);
  return p90 - p10 === 0 ? 0 : (p90 + p10 - 2 * p50) / (p90 - p10);
}

/** Assimetria de Pearson: 3*(media-mediana)/desvio. */
export function scorePearsonSkewness<T extends PipelineCandidate>(candidates: T[]): number {
  const sd = scoreStdDev(candidates);
  return sd === 0 ? 0 : (3 * (scoreAverage(candidates) - medianScore(candidates))) / sd;
}

/** Curtose de Moors por octis. */
export function scoreMoorsKurtosis<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const denom = p(75) - p(25);
  return denom === 0 ? 0 : ((p(87.5) - p(62.5)) + (p(37.5) - p(12.5))) / denom;
}

/** Curtose de Crow-Siddiqui: (P97.5-P2.5)/(P75-P25). */
export function scoreCrowSiddiquiKurtosis<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const denom = p(75) - p(25);
  return denom === 0 ? 0 : (p(97.5) - p(2.5)) / denom;
}

/** Dispersao por octis extremos normalizada. */
export function scoreOctileDispersion<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const sum = p(87.5) + p(12.5);
  return sum === 0 ? 0 : (p(87.5) - p(12.5)) / sum;
}

/** Dispersao por decis extremos normalizada. */
export function scoreDecileDispersion<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const sum = p(90) + p(10);
  return sum === 0 ? 0 : (p(90) - p(10)) / sum;
}

/** Dispersao por ventis extremos normalizada. */
export function scoreVentileDispersion<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const sum = p(95) + p(5);
  return sum === 0 ? 0 : (p(95) - p(5)) / sum;
}

/** Dispersao por percentis extremos normalizada. */
export function scorePercentileDispersion<T extends PipelineCandidate>(candidates: T[]): number {
  const p = (n: number) => scorePercentile(candidates, n);
  const sum = p(99) + p(1);
  return sum === 0 ? 0 : (p(99) - p(1)) / sum;
}

/** Amplitude sobre a media. */
export function scoreRangeRatio<T extends PipelineCandidate>(candidates: T[]): number {
  const mean = scoreAverage(candidates);
  const { min, max } = scoreRange(candidates);
  return mean === 0 ? 0 : (max - min) / mean;
}

/** IQR sobre a mediana. */
export function scoreIqrRatio<T extends PipelineCandidate>(candidates: T[]): number {
  const median = medianScore(candidates);
  return median === 0 ? 0 : scoreIqr(candidates) / median;
}

/** Semi-interquartil do score. */
export function scoreSemiInterquartile<T extends PipelineCandidate>(candidates: T[]): number {
  return scoreIqr(candidates) / 2;
}

/** Midhinge: media dos quartis. */
export function scoreMidhinge<T extends PipelineCandidate>(candidates: T[]): number {
  const { q1, q3 } = scoreQuartiles(candidates);
  return (q1 + q3) / 2;
}

/** Trimedia de Tukey. */
export function scoreTrimean<T extends PipelineCandidate>(candidates: T[]): number {
  const { q1, median, q3 } = scoreQuartiles(candidates);
  return (q1 + 2 * median + q3) / 4;
}

/** Media interquartilica. */
export function scoreMidmean<T extends PipelineCandidate>(candidates: T[]): number {
  return scoreTrimmedMean(candidates);
}

/** Media geometrica do score. */
export function scoreGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0 || ranked.some((r) => r.siteScore.score <= 0)) return 0;
  return Math.exp(ranked.reduce((sum, r) => sum + Math.log(r.siteScore.score), 0) / ranked.length);
}

/** Media harmonica do score. */
export function scoreHarmonicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0 || ranked.some((r) => r.siteScore.score <= 0)) return 0;
  return ranked.length / ranked.reduce((sum, r) => sum + 1 / r.siteScore.score, 0);
}

/** Media contra-harmonica do score. */
export function scoreContraharmonicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const sum = ranked.reduce((total, r) => total + r.siteScore.score, 0);
  return sum === 0 ? 0 : ranked.reduce((total, r) => total + r.siteScore.score * r.siteScore.score, 0) / sum;
}

/** Media cubica do score. */
export function scoreCubicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return Math.cbrt(ranked.reduce((sum, r) => sum + r.siteScore.score ** 3, 0) / ranked.length);
}

/** Media logaritmica entre minimo e maximo. */
export function scoreLogarithmicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  return min === max ? min : (max - min) / (Math.log(max) - Math.log(min));
}

/** Media heroniana entre minimo e maximo. */
export function scoreHeronianMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  return (min + Math.sqrt(min * max) + max) / 3;
}

/** Media identrica entre minimo e maximo. */
export function scoreIdentricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  return min === max ? min : Math.exp(-1) * (max ** max / min ** min) ** (1 / (max - min));
}

/** Media centroidal entre minimo e maximo. */
export function scoreCentroidalMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  return min + max === 0 ? 0 : (2 / 3) * (min * min + min * max + max * max) / (min + max);
}

/** Media de Lehmer p=3 do score. */
export function scoreLehmerMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const denom = ranked.reduce((sum, r) => sum + r.siteScore.score ** 2, 0);
  return denom === 0 ? 0 : ranked.reduce((sum, r) => sum + r.siteScore.score ** 3, 0) / denom;
}

/** Media de Seiffert entre minimo e maximo. */
export function scoreSeiffertMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  return min === max ? min : (max - min) / (2 * Math.asin((max - min) / (max + min)));
}

/** Media de Stolarsky p=2 entre minimo e maximo. */
export function scoreStolarskyMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  return min === max ? min : Math.sqrt((max * max - min * min) / (2 * (Math.log(max) - Math.log(min))));
}

/** Media de Gini p=2,q=1 do score. */
export function scoreGiniMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const denom = ranked.reduce((sum, r) => sum + r.siteScore.score, 0);
  return denom === 0 ? 0 : ranked.reduce((sum, r) => sum + r.siteScore.score ** 2, 0) / denom;
}

/** Media generalizada p=4 do score. */
export function scorePowerMean4<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return (ranked.reduce((sum, r) => sum + r.siteScore.score ** 4, 0) / ranked.length) ** 0.25;
}

/** Media generalizada p=-2 do score. */
export function scorePowerMeanNeg2<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0 || ranked.some((r) => r.siteScore.score <= 0)) return 0;
  return (ranked.reduce((sum, r) => sum + r.siteScore.score ** -2, 0) / ranked.length) ** -0.5;
}

/** Media generalizada p=0.5 do score. */
export function scorePowerMeanHalf<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length === 0) return 0;
  return (ranked.reduce((sum, r) => sum + Math.sqrt(r.siteScore.score), 0) / ranked.length) ** 2;
}

/** Media de Lehmer p=2 do score. */
export function scoreLehmerMean2<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const denom = ranked.reduce((sum, r) => sum + r.siteScore.score, 0);
  return denom === 0 ? 0 : ranked.reduce((sum, r) => sum + r.siteScore.score ** 2, 0) / denom;
}

/** Media de Lehmer p=4 do score. */
export function scoreLehmerMean4<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const denom = ranked.reduce((sum, r) => sum + r.siteScore.score ** 3, 0);
  return denom === 0 ? 0 : ranked.reduce((sum, r) => sum + r.siteScore.score ** 4, 0) / denom;
}

/** Media de Gini p=3,q=1 do score. */
export function scoreGiniMean3<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  const denom = ranked.reduce((sum, r) => sum + r.siteScore.score, 0);
  return denom === 0 ? 0 : Math.sqrt(ranked.reduce((sum, r) => sum + r.siteScore.score ** 3, 0) / denom);
}

/** Media de Stolarsky p=1 entre minimo e maximo. */
export function scoreStolarskyMean1<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  return min === max ? min : (max - min) / (Math.log(max) - Math.log(min));
}

/** Media de Heinz entre media e media geometrica. */
export function scoreHeinzMean<T extends PipelineCandidate>(candidates: T[]): number {
  const avg = scoreAverage(candidates);
  const geo = scoreGeometricMean(candidates);
  return avg === 0 || geo === 0 ? 0 : (avg + geo) / 2;
}

/** Media de Bonferroni p=q=1 do score. */
export function scoreBonferroniMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length < 2) return 0;
  let sum = 0;
  for (const a of ranked) for (const b of ranked) if (a !== b) sum += a.siteScore.score * b.siteScore.score;
  return Math.sqrt(sum / (ranked.length * (ranked.length - 1)));
}

/** Media simetrica de Maclaurin k=2 do score. */
export function scoreMaclaurinMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < ranked.length; i++) for (let j = i + 1; j < ranked.length; j++) sum += ranked[i].siteScore.score * ranked[j].siteScore.score;
  return Math.sqrt(sum / ((ranked.length * (ranked.length - 1)) / 2));
}

/** Media de Hamy k=2 do score. */
export function scoreHamyMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length < 2) return 0;
  let sum = 0;
  for (let i = 0; i < ranked.length; i++) for (let j = i + 1; j < ranked.length; j++) sum += Math.sqrt(ranked[i].siteScore.score * ranked[j].siteScore.score);
  return sum / ((ranked.length * (ranked.length - 1)) / 2);
}

/** Media de Muirhead (1,1,0) do score. */
export function scoreMuirheadMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { ranked } = prepareCandidates(candidates);
  if (ranked.length < 3) return 0;
  let sum = 0; let count = 0;
  for (let i = 0; i < ranked.length; i++) for (let j = i + 1; j < ranked.length; j++) { sum += ranked[i].siteScore.score * ranked[j].siteScore.score; count++; }
  return Math.sqrt(sum / count);
}

/** Media aritmetico-geometrica entre minimo e maximo. */
export function scoreArithmeticGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let a = max; let g = min;
  for (let i = 0; i < 50 && Math.abs(a - g) > 1e-12; i++) { const next = (a + g) / 2; g = Math.sqrt(a * g); a = next; }
  return a;
}

/** Media harmonico-geometrica entre minimo e maximo. */
export function scoreHarmonicGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let h = min; let g = max;
  for (let i = 0; i < 50 && Math.abs(g - h) > 1e-12; i++) { const next = (2 * h * g) / (h + g); g = Math.sqrt(h * g); h = next; }
  return h;
}

/** Media de Schwab-Borchardt entre minimo e maximo. */
export function scoreSchwabBorchardtMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let a = min; let b = max;
  for (let i = 0; i < 50 && Math.abs(a - b) > 1e-12; i++) { const next = (a + b) / 2; b = Math.sqrt(b * next); a = next; }
  return a;
}

/** Media aritmetico-harmonica entre minimo e maximo. */
export function scoreArithmeticHarmonicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let a = max; let h = min;
  for (let i = 0; i < 50 && Math.abs(a - h) > 1e-12; i++) { const next = (a + h) / 2; h = (2 * a * h) / (a + h); a = next; }
  return a;
}

/** Media contra-harmonico-geometrica entre minimo e maximo. */
export function scoreContraharmonicGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let c = max; let g = min;
  for (let i = 0; i < 50 && Math.abs(c - g) > 1e-12; i++) { const next = (c * c + g * g) / (c + g); g = Math.sqrt(c * g); c = next; }
  return c;
}

/** Media quadratico-aritmetica entre minimo e maximo. */
export function scoreQuadraticArithmeticMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let q = max; let a = min;
  for (let i = 0; i < 50 && Math.abs(q - a) > 1e-12; i++) { const next = Math.sqrt((q * q + a * a) / 2); a = (q + a) / 2; q = next; }
  return q;
}

/** Media quadratico-geometrica entre minimo e maximo. */
export function scoreQuadraticGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let q = max; let g = min;
  for (let i = 0; i < 50 && Math.abs(q - g) > 1e-12; i++) { const next = Math.sqrt((q * q + g * g) / 2); g = Math.sqrt(q * g); q = next; }
  return q;
}

/** Media quadratico-harmonica entre minimo e maximo. */
export function scoreQuadraticHarmonicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let q = max; let h = min;
  for (let i = 0; i < 50 && Math.abs(q - h) > 1e-12; i++) { const next = Math.sqrt((q * q + h * h) / 2); h = (2 * q * h) / (q + h); q = next; }
  return q;
}

/** Media contra-harmonico-aritmetica entre minimo e maximo. */
export function scoreContraharmonicArithmeticMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let c = max; let a = min;
  for (let i = 0; i < 50 && Math.abs(c - a) > 1e-12; i++) { const next = (c * c + a * a) / (c + a); a = (c + a) / 2; c = next; }
  return c;
}

/** Media contra-harmonico-harmonica entre minimo e maximo. */
export function scoreContraharmonicHarmonicMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let c = max; let h = min;
  for (let i = 0; i < 50 && Math.abs(c - h) > 1e-12; i++) { const next = (c * c + h * h) / (c + h); h = (2 * c * h) / (c + h); c = next; }
  return c;
}

/** Media cubico-aritmetica entre minimo e maximo. */
export function scoreCubicArithmeticMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let c = max; let a = min;
  for (let i = 0; i < 50 && Math.abs(c - a) > 1e-12; i++) { const next = ((c ** 3 + a ** 3) / 2) ** (1 / 3); a = (c + a) / 2; c = next; }
  return c;
}

/** Media cubico-geometrica entre minimo e maximo. */
export function scoreCubicGeometricMean<T extends PipelineCandidate>(candidates: T[]): number {
  const { min, max } = scoreRange(candidates);
  if (min <= 0 || max <= 0) return 0;
  let c = max; let g = min;
  for (let i = 0; i < 50 && Math.abs(c - g) > 1e-12; i++) { const next = ((c ** 3 + g ** 3) / 2) ** (1 / 3); g = Math.sqrt(c * g); c = next; }
  return c;
}
