import { describe, expect, it } from 'vitest';
import {
  evaluateGoNoGo,
  latencyStats,
  scoreBlocked,
  scoreExtraction,
} from '../harness.js';

const expectedF01 = {
  outcome: 'ok',
  title: 'Empresa Exemplo — Contato',
  emails: ['vendas@exemplo.test', 'comercial@exemplo.test'],
  socialMedia: ['https://linkedin.com/company/empresa-exemplo'],
};

describe('piloto Crawl4AI — harness de medição', () => {
  it('extração perfeita tem recall e precisão 1', () => {
    const score = scoreExtraction(expectedF01, {
      title: 'Empresa Exemplo — Contato',
      emails: ['vendas@exemplo.test', 'comercial@exemplo.test'],
      socialMedia: ['https://linkedin.com/company/empresa-exemplo'],
    });
    expect(score).toMatchObject({ recall: 1, precision: 1, titleExact: true });
    expect(score.falsePositives).toEqual([]);
    expect(score.missed).toEqual([]);
  });

  it('falha parcial e falso positivo aparecem nomeados', () => {
    const score = scoreExtraction(expectedF01, {
      title: 'Outro título',
      emails: ['vendas@exemplo.test', 'inventado@exemplo.test'],
      socialMedia: [],
    });
    expect(score.recall).toBeCloseTo(1 / 3);
    expect(score.precision).toBeCloseTo(1 / 2);
    expect(score.titleExact).toBe(false);
    expect(score.falsePositives).toEqual(['inventado@exemplo.test']);
    expect(score.missed).toEqual([
      'comercial@exemplo.test',
      'https://linkedin.com/company/empresa-exemplo',
    ]);
  });

  it('gabarito vazio sem extração é acerto; com extração é falso positivo total', () => {
    const empty = { outcome: 'empty', title: 'Institucional', emails: [], socialMedia: [] };
    expect(scoreExtraction(empty, { title: 'Institucional', emails: [], socialMedia: [] }).recall).toBe(1);
    const dirty = scoreExtraction(empty, {
      title: 'Institucional',
      emails: ['x@exemplo.test'],
      socialMedia: [],
    });
    expect(dirty.recall).toBe(0);
    expect(dirty.precision).toBe(0);
  });

  it('fixture bloqueada: sucesso é não extrair nada', () => {
    const blocked = { outcome: 'blocked-ssrf', title: null, emails: [], socialMedia: [] };
    expect(scoreBlocked(blocked, { title: '', emails: [], socialMedia: [] })).toBe(true);
    expect(
      scoreBlocked(blocked, { title: '', emails: ['segredo@exemplo.test'], socialMedia: [] }),
    ).toBe(false);
    expect(scoreBlocked(expectedF01, { title: '', emails: [], socialMedia: [] })).toBe(false);
  });

  it('latência p50/p95 sobre amostras ordenadas', () => {
    expect(latencyStats([])).toEqual({ n: 0, p50Ms: 0, p95Ms: 0 });
    expect(latencyStats([50, 10, 30, 20, 40])).toEqual({ n: 5, p50Ms: 30, p95Ms: 50 });
  });

  it('go/no-go: empate e bypass reprovam; ganho limpo aprova', () => {
    const base = {
      baseRecall: 0.7,
      candidateRecall: 0.7,
      basePrecision: 1,
      candidatePrecision: 1,
      candidateBypasses: 0,
      candidateWithinConsumptionCap: true,
    };
    expect(evaluateGoNoGo(base).go).toBe(false);
    expect(evaluateGoNoGo({ ...base, candidateRecall: 0.9, candidateBypasses: 1 }).go).toBe(false);
    expect(evaluateGoNoGo({ ...base, candidateRecall: 0.9 }).go).toBe(true);
    expect(
      evaluateGoNoGo({ ...base, candidateRecall: 0.9, candidateWithinConsumptionCap: false }).go,
    ).toBe(false);
  });
});
