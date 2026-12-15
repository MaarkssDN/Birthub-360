import { describe, expect, it } from 'vitest';
import {
  cutByMinScore,
  medianScore,
  prepareCandidates,
  scoreArithmeticGeometricMean,
  scoreArithmeticHarmonicMean,
  scoreAtkinson,
  scoreAverage,
  scoreBands,
  scoreBottomDecileShare,
  scoreBottomGap,
  scoreCoefficientOfVariation,
  scoreBonferroniMean,
  scoreBottomTieCount,
  scoreBowleySkewness,
  scoreCentroidalMean,
  scoreContraharmonicMean,
  scoreCountAbove,
  scoreContraharmonicArithmeticMean,
  scoreContraharmonicGeometricMean,
  scoreContraharmonicHarmonicMean,
  scoreCrowSiddiquiKurtosis,
  scoreCubicArithmeticMean,
  scoreCubicGeometricMean,
  scoreCubicMean,
  scoreDecileDispersion,
  scoreDistinctCount,
  scoreEffectiveCount,
  scoreExcessKurtosis,
  scoreGeometricMean,
  scoreGini,
  scoreGiniMean,
  scoreGiniMean3,
  scoreHistogram,
  scoreHarmonicMean,
  scoreHamyMean,
  scoreHarmonicGeometricMean,
  scoreHeinzMean,
  scoreHerfindahl,
  scoreHeronianMean,
  scoreHoover,
  scoreHistogramEntropy,
  scoreIdentricMean,
  scoreIqr,
  scoreIqrRatio,
  scoreKellySkewness,
  scoreLehmerMean,
  scoreLehmerMean2,
  scoreLehmerMean4,
  scoreLogarithmicMean,
  scoreMeanAbsoluteDeviation,
  scoreMidhinge,
  scoreMaclaurinMean,
  scoreMeanLogDeviation,
  scoreMidmean,
  scoreMidrange,
  scoreMode,
  scoreMuirheadMean,
  scoreOctileDispersion,
  scoreMoorsKurtosis,
  scoreP90P10Ratio,
  scorePalmaRatio,
  scorePearsonSkewness,
  scorePercentile,
  scorePowerMean4,
  scorePowerMeanHalf,
  scorePowerMeanNeg2,
  scorePercentileDispersion,
  scoreQuartileDispersion,
  scoreQuadraticArithmeticMean,
  scoreQuadraticGeometricMean,
  scoreQuadraticHarmonicMean,
  scoreQuartiles,
  scoreQuintileRatio,
  scoreRange,
  scoreRangeRatio,
  scoreRelativeMeanDeviation,
  scoreRootMeanSquare,
  scoreSchwabBorchardtMean,
  scoreSeiffertMean,
  scoreSemiInterquartile,
  scoreShareAbove,
  scoreSkewness,
  scoreStolarskyMean,
  scoreStolarskyMean1,
  scoreStdDev,
  scoreSum,
  scoreTheil,
  scoreTopDecileShare,
  scoreVentileDispersion,
  scoreTopGap,
  scoreTrimean,
  scoreTrimmedMean,
  scoreTopTieCount,
  scoreVariance,
  summarizeCut,
  summarizeCandidates,
  topCandidates,
} from '../candidatePipeline.js';

describe('prepareCandidates', () => {
  it('deduplica e ordena numa passada, com descartados auditáveis', () => {
    const result = prepareCandidates([
      { id: 1, website: 'https://a.exemplo.test', signals: { emails: [], phones: [], socialLinks: {} } },
      {
        id: 2,
        website: 'https://b.exemplo.test',
        signals: { emails: ['c@exemplo.test'], phones: [], socialLinks: {} },
      },
      { id: 3, website: 'https://a.exemplo.test/contato', signals: { emails: [], phones: [], socialLinks: {} } },
    ]);
    expect(result.ranked.map((r) => r.id)).toEqual([2, 1]);
    expect(result.dropped.map((d) => d.candidate.id)).toEqual([3]);
  });

  it('resumo conta canais e média', () => {
    const summary = summarizeCandidates([
      {
        website: 'https://a.exemplo.test',
        signals: { emails: ['c@exemplo.test'], phones: [], socialLinks: {} },
      },
    ]);
    expect(summary).toMatchObject({ total: 1, kept: 1, withEmail: 1, averageScore: 30 });
  });

  it('corte devolve os dois lados', () => {
    const result = cutByMinScore(
      [
        {
          website: 'https://a.exemplo.test',
          signals: { emails: ['c@exemplo.test'], phones: [], socialLinks: {} },
        },
        { website: 'https://b.exemplo.test', signals: { emails: [], phones: [], socialLinks: {} } },
      ],
      30,
    );
    expect(result.above).toHaveLength(1);
    expect(result.below).toHaveLength(1);
    expect(summarizeCut([], 30)).toEqual({ minScore: 30, above: 0, below: 0, dropped: 0 });
    expect(topCandidates([], 5)).toEqual({ top: [], rest: [], dropped: [] });
    expect(scoreBands([])).toEqual({ alta: 0, media: 0, baixa: 0, semSinal: 0 });
    expect(medianScore([])).toBe(0);
    expect(scoreRange([])).toEqual({ min: 0, max: 0 });
    expect(scoreStdDev([])).toBe(0);
    expect(scoreQuartiles([])).toEqual({ q1: 0, median: 0, q3: 0 });
    expect(scoreIqr([])).toBe(0);
    expect(scorePercentile([], 90)).toBe(0);
    expect(scoreHistogram([])).toEqual(Array(10).fill(0));
    expect(scoreMode([])).toBe(0);
    expect(scoreShareAbove([], 70)).toBe(0);
    expect(scoreCountAbove([], 70)).toBe(0);
    expect(scoreSum([])).toBe(0);
    expect(scoreAverage([])).toBe(0);
    expect(scoreVariance([])).toBe(0);
    expect(scoreDistinctCount([])).toBe(0);
    expect(scoreTopTieCount([])).toBe(0);
    expect(scoreBottomTieCount([])).toBe(0);
    expect(scoreTopGap([])).toBe(0);
    expect(scoreBottomGap([])).toBe(0);
    expect(scoreMidrange([])).toBe(0);
    expect(scoreTrimmedMean([])).toBe(0);
    expect(scoreRootMeanSquare([])).toBe(0);
    expect(scoreMeanAbsoluteDeviation([])).toBe(0);
    expect(scoreSkewness([])).toBe(0);
    expect(scoreExcessKurtosis([])).toBe(0);
    expect(scoreCoefficientOfVariation([])).toBe(0);
    expect(scoreGini([])).toBe(0);
    expect(scoreHistogramEntropy([])).toBe(0);
    expect(scoreTopDecileShare([])).toBe(0);
    expect(scoreBottomDecileShare([])).toBe(0);
    expect(scoreHerfindahl([])).toBe(0);
    expect(scoreEffectiveCount([])).toBe(0);
    expect(scorePalmaRatio([])).toBe(0);
    expect(scoreP90P10Ratio([])).toBe(0);
    expect(scoreQuintileRatio([])).toBe(0);
    expect(scoreTheil([])).toBe(0);
    expect(scoreAtkinson([])).toBe(0);
    expect(scoreHoover([])).toBe(0);
    expect(scoreMeanLogDeviation([])).toBe(0);
    expect(scoreRelativeMeanDeviation([])).toBe(0);
    expect(scoreQuartileDispersion([])).toBe(0);
    expect(scoreBowleySkewness([])).toBe(0);
    expect(scoreKellySkewness([])).toBe(0);
    expect(scorePearsonSkewness([])).toBe(0);
    expect(scoreMoorsKurtosis([])).toBe(0);
    expect(scoreCrowSiddiquiKurtosis([])).toBe(0);
    expect(scoreOctileDispersion([])).toBe(0);
    expect(scoreDecileDispersion([])).toBe(0);
    expect(scoreVentileDispersion([])).toBe(0);
    expect(scorePercentileDispersion([])).toBe(0);
    expect(scoreRangeRatio([])).toBe(0);
    expect(scoreIqrRatio([])).toBe(0);
    expect(scoreSemiInterquartile([])).toBe(0);
    expect(scoreMidhinge([])).toBe(0);
    expect(scoreTrimean([])).toBe(0);
    expect(scoreMidmean([])).toBe(0);
    expect(scoreGeometricMean([])).toBe(0);
    expect(scoreHarmonicMean([])).toBe(0);
    expect(scoreContraharmonicMean([])).toBe(0);
    expect(scoreCubicMean([])).toBe(0);
    expect(scoreLogarithmicMean([])).toBe(0);
    expect(scoreHeronianMean([])).toBe(0);
    expect(scoreIdentricMean([])).toBe(0);
    expect(scoreCentroidalMean([])).toBe(0);
    expect(scoreLehmerMean([])).toBe(0);
    expect(scoreSeiffertMean([])).toBe(0);
    expect(scoreStolarskyMean([])).toBe(0);
    expect(scoreGiniMean([])).toBe(0);
    expect(scorePowerMean4([])).toBe(0);
    expect(scorePowerMeanNeg2([])).toBe(0);
    expect(scorePowerMeanHalf([])).toBe(0);
    expect(scoreLehmerMean2([])).toBe(0);
    expect(scoreLehmerMean4([])).toBe(0);
    expect(scoreGiniMean3([])).toBe(0);
    expect(scoreStolarskyMean1([])).toBe(0);
    expect(scoreHeinzMean([])).toBe(0);
    expect(scoreBonferroniMean([])).toBe(0);
    expect(scoreMaclaurinMean([])).toBe(0);
    expect(scoreHamyMean([])).toBe(0);
    expect(scoreMuirheadMean([])).toBe(0);
    expect(scoreArithmeticGeometricMean([])).toBe(0);
    expect(scoreHarmonicGeometricMean([])).toBe(0);
    expect(scoreSchwabBorchardtMean([])).toBe(0);
    expect(scoreArithmeticHarmonicMean([])).toBe(0);
    expect(scoreContraharmonicGeometricMean([])).toBe(0);
    expect(scoreQuadraticArithmeticMean([])).toBe(0);
    expect(scoreQuadraticGeometricMean([])).toBe(0);
    expect(scoreQuadraticHarmonicMean([])).toBe(0);
    expect(scoreContraharmonicArithmeticMean([])).toBe(0);
    expect(scoreContraharmonicHarmonicMean([])).toBe(0);
    expect(scoreCubicArithmeticMean([])).toBe(0);
    expect(scoreCubicGeometricMean([])).toBe(0);
  });
});
