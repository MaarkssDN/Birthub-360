import { describe, expect, it } from 'vitest';
import { rankBySiteSignals, scoreSiteSignals } from '../siteSignalScore.js';

describe('scoreSiteSignals', () => {
  it('site completo pontua alto com motivos', () => {
    const result = scoreSiteSignals({
      emails: ['a@exemplo.test', 'b@exemplo.test'],
      phones: ['+55 16 99999-0001', '+55 16 3333-0002'],
      cnpjs: ['11222333000181'],
      socialLinks: { linkedin: 'https://linkedin.com/company/x', instagram: 'https://instagram.com/x' },
    });
    expect(result.score).toBe(90);
    expect(result.reasons.length).toBeGreaterThan(3);
  });

  it('robots bloqueado zera', () => {
    expect(
      scoreSiteSignals({ emails: ['a@exemplo.test'], phones: [], socialLinks: {}, blockedByRobots: true }).score,
    ).toBe(0);
  });

  it('ranking ordena maior primeiro e preserva empate', () => {
    const ranked = rankBySiteSignals([
      { id: 'sem', signals: { emails: [], phones: [], socialLinks: {} } },
      { id: 'com', signals: { emails: ['a@exemplo.test'], phones: [], socialLinks: {} } },
      { id: 'empate', signals: { emails: [], phones: [], socialLinks: {} } },
    ]);
    expect(ranked.map((r) => r.id)).toEqual(['com', 'sem', 'empate']);
  });

  it('sem sinais é zero sem motivos', () => {
    expect(scoreSiteSignals({ emails: [], phones: [], socialLinks: {} })).toEqual({
      score: 0,
      reasons: [],
    });
  });
});
