import { describe, expect, it } from 'vitest';
import { detectScoredDuplicates, type ScoredCrmContact } from '../dedup.service.js';

const contact = (over: Partial<ScoredCrmContact> & { id: string }): ScoredCrmContact => ({
  organizationId: 'org-1',
  name: 'Contato Sintetico',
  ...over,
});

const nearNames = [
  contact({ id: 'c1', name: 'Ana Beatriz Costa' }),
  contact({ id: 'c2', name: 'Ana Beatriz Cota' }),
];

describe('FIX-DEDUP-48 — fuzzyNameThreshold em variante', () => {
  it('limiar textual fullwidth/vírgula casa o limiar limpo', () => {
    const matches = detectScoredDuplicates(nearNames, {
      fuzzyNameThreshold: '０,８' as unknown as number,
    });
    expect(matches.length).toBeGreaterThanOrEqual(1);
    expect(matches[0].reasons).toContain('FUZZY_NAME');
  });

  it('limiar só-invisível/NaN cai no default, sem desligar o fuzzy', () => {
    for (const bad of ['\u200B\uFEFF', Number.NaN] as unknown as number[]) {
      const matches = detectScoredDuplicates(nearNames, { fuzzyNameThreshold: bad });
      expect(matches.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('limiar fora de (0,1] cai no default, sem passe livre nem desligar', () => {
    const unrelated = [
      contact({ id: 'c1', name: 'Ana Beatriz Costa' }),
      contact({ id: 'c2', name: 'Aline Souza Prado' }),
    ];
    expect(detectScoredDuplicates(unrelated, { fuzzyNameThreshold: -1 })).toHaveLength(0);
    expect(detectScoredDuplicates(unrelated, { fuzzyNameThreshold: 0 })).toHaveLength(0);
    expect(
      detectScoredDuplicates(nearNames, { fuzzyNameThreshold: 2 }).length,
    ).toBeGreaterThanOrEqual(1);
  });
});
