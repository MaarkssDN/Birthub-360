import { describe, expect, it } from 'vitest';
import {
  buildPredictiveScoreInsights,
  mapPredictiveLeadScoreToCardData,
  resolveLookalikeSimilarityScore,
  resolvePredictiveScoreTemperature,
  type PredictiveLeadScoreResult,
} from '../../../../src/features/intelligence/services/PredictiveScoringNbaService.js';
import type { PredictiveScoreData } from '../../../../src/features/intelligence/components/PredictiveScoringNbaCard.js';

/**
 * R-Q6-4B-SCORE — alinhamento do contrato do lead-score (rota #21).
 *
 * A rota devolvia o `PredictiveLeadScoreResult` cru, sem `insights` /
 * `finalPredictiveScore` / `temperature`, e o card quebrava em
 * `scoreData.insights.length` ao abrir qualquer drawer de lead
 * (`RQ6-4B-VERIFICACAO-2.md`, §1.2). Estes testes cobrem o mapper
 * `mapPredictiveLeadScoreToCardData` (espelho do `mapPredictiveNbaToCardData`
 * da #22) e o teste de contrato que teria pego o drift.
 */

const baseResult = (overrides: Partial<PredictiveLeadScoreResult> = {}): PredictiveLeadScoreResult => ({
  leadId: 'lead-123',
  organizationId: 'org-1',
  predictiveScore: 82,
  fitScore: 85,
  qdrantVectorScore: 80,
  pgvectorLookalikeScore: 75,
  qdrantMatchesCount: 3,
  confidence: 0.9,
  modelVersion: 'v2-predictive-qdrant',
  calculatedAt: Date.parse('2026-10-08T18:00:00.000Z'),
  ...overrides,
});

describe('mapPredictiveLeadScoreToCardData', () => {
  it('mapeia os campos de identidade e score (leadId, fit → ICP, predictive → final)', () => {
    const mapped = mapPredictiveLeadScoreToCardData(baseResult());

    expect(mapped.leadId).toBe('lead-123');
    expect(mapped.deterministicIcpScore).toBe(85);
    expect(mapped.finalPredictiveScore).toBe(82);
  });

  it('converte calculatedAt (epoch ms) para computedAt ISO', () => {
    const mapped = mapPredictiveLeadScoreToCardData(baseResult());

    expect(mapped.computedAt).toBe('2026-10-08T18:00:00.000Z');
  });

  it('devolve exatamente os 7 campos do contrato do card — nenhum campo cru vaza', () => {
    const mapped = mapPredictiveLeadScoreToCardData(baseResult());

    expect(Object.keys(mapped).sort()).toEqual([
      'computedAt',
      'deterministicIcpScore',
      'finalPredictiveScore',
      'insights',
      'leadId',
      'lookalikeSimilarityScore',
      'temperature',
    ]);
    expect(mapped).not.toHaveProperty('predictiveScore');
    expect(mapped).not.toHaveProperty('fitScore');
    expect(mapped).not.toHaveProperty('qdrantVectorScore');
    expect(mapped).not.toHaveProperty('pgvectorLookalikeScore');
    expect(mapped).not.toHaveProperty('qdrantMatchesCount');
    expect(mapped).not.toHaveProperty('confidence');
    expect(mapped).not.toHaveProperty('modelVersion');
    expect(mapped).not.toHaveProperty('calculatedAt');
  });
});

describe('resolvePredictiveScoreTemperature', () => {
  it.each([
    [100, 'Quente'],
    [70, 'Quente'],
    [69, 'Morno'],
    [50, 'Morno'],
    [40, 'Morno'],
    [39, 'Frio'],
    [0, 'Frio'],
  ] as const)('score %i → %s (limiares do calculateLeadScore: 70/40)', (score, expected) => {
    expect(resolvePredictiveScoreTemperature(score)).toBe(expected);
  });

  it('aplica os limiares ao finalPredictiveScore, não ao fit', () => {
    // fit 85 (Quente) com predictive 35 (Frio): a temperatura é do final.
    const mapped = mapPredictiveLeadScoreToCardData(
      baseResult({ fitScore: 85, predictiveScore: 35 }),
    );
    expect(mapped.temperature).toBe('Frio');
  });
});

describe('resolveLookalikeSimilarityScore', () => {
  it('compõe Qdrant 0.6 / pgvector 0.4 (mesma ponderação do §3 do serviço)', () => {
    // 80 * 0.6 + 75 * 0.4 = 78.
    expect(resolveLookalikeSimilarityScore(baseResult())).toBe(78);
  });

  it('com só o Qdrant, o resultado é o próprio score (renormalização)', () => {
    expect(
      resolveLookalikeSimilarityScore(baseResult({ pgvectorLookalikeScore: null })),
    ).toBe(80);
  });

  it('com só o pgvector, o resultado é o próprio score (renormalização)', () => {
    expect(
      resolveLookalikeSimilarityScore(baseResult({ qdrantVectorScore: null })),
    ).toBe(75);
  });

  it('sem nenhum score vetorial, 0 — nenhuma similaridade medida', () => {
    expect(
      resolveLookalikeSimilarityScore(
        baseResult({ qdrantVectorScore: null, pgvectorLookalikeScore: null }),
      ),
    ).toBe(0);
  });
});

describe('buildPredictiveScoreInsights', () => {
  it('deriva só fatos do resultado (caso completo)', () => {
    expect(buildPredictiveScoreInsights(baseResult())).toEqual([
      'Fit firmográfico alto (85/100).',
      '3 negócios ganhos similares no histórico (Qdrant).',
      'Similaridade vetorial Qdrant: 80/100.',
      'Similaridade lookalike (pgvector): 75/100.',
      'Confiança do modelo: 90% (modelo v2-predictive-qdrant).',
    ]);
  });

  it('sem evidência vetorial, declara isso — sem inventar similaridade', () => {
    expect(
      buildPredictiveScoreInsights(
        baseResult({
          predictiveScore: 50,
          fitScore: 50,
          qdrantVectorScore: null,
          pgvectorLookalikeScore: null,
          qdrantMatchesCount: 0,
          confidence: 0.6,
        }),
      ),
    ).toEqual([
      'Sem similaridade vetorial medida — score baseado só no fit firmográfico.',
      'Confiança do modelo: 60% (modelo v2-predictive-qdrant).',
    ]);
  });

  it('fit baixo (< 40) vira sinal; fit médio (40–69) não vira sinal', () => {
    expect(buildPredictiveScoreInsights(baseResult({ fitScore: 30 }))).toContain(
      'Fit firmográfico baixo (30/100).',
    );
    const mid = buildPredictiveScoreInsights(baseResult({ fitScore: 50 }));
    expect(mid.some((insight) => insight.startsWith('Fit firmográfico'))).toBe(false);
  });

  it('1 match no singular', () => {
    const insights = buildPredictiveScoreInsights(
      baseResult({ qdrantMatchesCount: 1, pgvectorLookalikeScore: null }),
    );
    expect(insights).toContain('1 negócio ganho similar no histórico (Qdrant).');
    expect(insights.some((insight) => insight.includes('pgvector'))).toBe(false);
  });
});

describe('contrato do card (o teste que teria pego o drift)', () => {
  /**
   * Payload real da verificação ao vivo (`RQ6-4B-VERIFICACAO-2.md`, §1.4,
   * fase B): o corpo cru que a rota #21 devolvia — e que quebrava o card em
   * `scoreData.insights.length` porque não tinha `insights`.
   */
  const rawFromLiveVerification: PredictiveLeadScoreResult = {
    leadId: 'lead-d',
    organizationId: 'org-b',
    predictiveScore: 50,
    fitScore: 50,
    qdrantVectorScore: null,
    pgvectorLookalikeScore: null,
    qdrantMatchesCount: 0,
    confidence: 0.6,
    modelVersion: 'v2-predictive-qdrant',
    calculatedAt: Date.parse('2026-12-08T21:00:00.000Z'),
  };

  it('o resultado cru NÃO satisfaz o contrato do card (documenta o drift)', () => {
    expect(rawFromLiveVerification).not.toHaveProperty('insights');
    expect(rawFromLiveVerification).not.toHaveProperty('finalPredictiveScore');
    expect(rawFromLiveVerification).not.toHaveProperty('temperature');
    expect(rawFromLiveVerification).not.toHaveProperty('deterministicIcpScore');
    expect(rawFromLiveVerification).not.toHaveProperty('lookalikeSimilarityScore');
    expect(rawFromLiveVerification).not.toHaveProperty('computedAt');
  });

  it('o mapper fecha o drift: o payload real vira PredictiveScoreData válido', () => {
    const mapped: PredictiveScoreData = mapPredictiveLeadScoreToCardData(
      rawFromLiveVerification,
    );

    expect(mapped.leadId).toBe('lead-d');
    expect(mapped.finalPredictiveScore).toBe(50);
    expect(mapped.deterministicIcpScore).toBe(50);
    expect(mapped.lookalikeSimilarityScore).toBe(0);
    expect(mapped.temperature).toBe('Morno');
    expect(mapped.computedAt).toBe('2026-12-08T21:00:00.000Z');
    // A linha exata do crash (`scoreData.insights.length`) agora lê sem TypeError.
    expect(Array.isArray(mapped.insights)).toBe(true);
    expect(mapped.insights.length).toBeGreaterThan(0);
    expect(mapped.insights.every((insight) => typeof insight === 'string')).toBe(true);
    expect(mapped.insights).toEqual([
      'Sem similaridade vetorial medida — score baseado só no fit firmográfico.',
      'Confiança do modelo: 60% (modelo v2-predictive-qdrant).',
    ]);
  });
});
