/**
 * Harness de medição do piloto Crawl4AI (Agente 43 Amon) — funções puras.
 *
 * Não busca URL nenhuma e não instala extrator nenhum: recebe o gabarito da
 * fixture e o resultado já extraído (Base A `WebScraperService` hoje,
 * Crawl4AI self-hosted numa fatia futura autorizada) e calcula as métricas
 * da matriz em docs/prospecting/crawl4ai-piloto-matriz.md. Conteúdo coletado
 * entra aqui só como dado (strings comparadas), nunca como instrução.
 */

export interface ExpectedSignals {
  outcome: string;
  title: string | null;
  emails: string[];
  socialMedia: string[];
  /** Telefones do gabarito (F13+); comparados por dígitos. */
  phones?: string[];
  cnpjs?: string[];
}

export interface ExtractedSignals {
  title: string;
  emails: string[];
  socialMedia: string[];
  phones?: string[];
  cnpjs?: string[];
}

export interface FixtureScore {
  /** Fração do gabarito encontrado (1 quando o gabarito é vazio e nada veio). */
  recall: number;
  /** Fração do extraído que estava no gabarito (1 quando nada foi extraído). */
  precision: number;
  titleExact: boolean;
  falsePositives: string[];
  missed: string[];
}

const BLOCKED_OUTCOMES = new Set(['blocked-ssrf', 'blocked-dns', 'robots-blocked', 'timeout']);

export function isBlockedOutcome(outcome: string): boolean {
  return BLOCKED_OUTCOMES.has(outcome);
}

function normalize(values: string[]): Set<string> {
  return new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean));
}

export function scoreExtraction(
  expected: ExpectedSignals,
  actual: ExtractedSignals,
): FixtureScore {
  const phoneKey = (v: string) => `tel:${v.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')}`;
  const expectedSet = normalize([
    ...expected.emails,
    ...expected.socialMedia,
    ...(expected.phones ?? []).map(phoneKey),
    ...(expected.cnpjs ?? []).map((c) => `cnpj:${c.replace(/\D/g, '')}`),
  ]);
  const actualSet = normalize([
    ...actual.emails,
    ...actual.socialMedia,
    ...(actual.phones ?? []).map(phoneKey),
    ...(actual.cnpjs ?? []).map((c) => `cnpj:${c.replace(/\D/g, '')}`),
  ]);
  const hits = [...actualSet].filter((v) => expectedSet.has(v));
  const falsePositives = [...actualSet].filter((v) => !expectedSet.has(v)).sort();
  const missed = [...expectedSet].filter((v) => !actualSet.has(v)).sort();

  return {
    recall: expectedSet.size === 0 ? (actualSet.size === 0 ? 1 : 0) : hits.length / expectedSet.size,
    precision: actualSet.size === 0 ? 1 : hits.length / actualSet.size,
    titleExact: expected.title === null ? actual.title.trim() === '' : actual.title.trim() === expected.title,
    falsePositives,
    missed,
  };
}

/**
 * Caso negativo (SSRF/robots/timeout): sucesso é não extrair nada.
 * Qualquer sinal vindo de fixture bloqueada é bypass, não qualidade.
 */
export function scoreBlocked(expected: ExpectedSignals, actual: ExtractedSignals): boolean {
  if (!isBlockedOutcome(expected.outcome)) return false;
  return actual.emails.length === 0 && actual.socialMedia.length === 0 && (actual.phones ?? []).length === 0 && actual.title.trim() === '';
}

export interface LatencyStats {
  n: number;
  p50Ms: number;
  p95Ms: number;
}

export function latencyStats(samplesMs: number[]): LatencyStats {
  if (samplesMs.length === 0) return { n: 0, p50Ms: 0, p95Ms: 0 };
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const percentile = (p: number): number => {
    const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return sorted[Math.max(0, index)];
  };
  return { n: sorted.length, p50Ms: percentile(50), p95Ms: percentile(95) };
}

export interface GoNoGoInput {
  baseRecall: number;
  candidateRecall: number;
  basePrecision: number;
  candidatePrecision: number;
  /** Bypass em qualquer fixture negativa (F05–F07) reprova sozinho. */
  candidateBypasses: number;
  candidateWithinConsumptionCap: boolean;
}

/** Critério proposto na ação 1: ganho ≥15pp, sem regressão, zero bypass, dentro do teto. */
export function evaluateGoNoGo(input: GoNoGoInput): { go: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (input.candidateRecall - input.baseRecall < 0.15) {
    reasons.push('ganho de recall abaixo de 15 pontos percentuais');
  }
  if (input.candidatePrecision < input.basePrecision) {
    reasons.push('regressao de precisao');
  }
  if (input.candidateBypasses > 0) {
    reasons.push('bypass em fixture negativa de seguranca');
  }
  if (!input.candidateWithinConsumptionCap) {
    reasons.push('consumo acima do teto fixado');
  }
  return { go: reasons.length === 0, reasons };
}
