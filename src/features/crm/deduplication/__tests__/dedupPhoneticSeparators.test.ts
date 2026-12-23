import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
} from '../dedup.service.js';

describe('FIX-DEDUP-53 — chave fonética sem separador/espaçamento de cópia', () => {
  it('hífen, tab e espaço repetido casam a mesma chave do nome limpo', () => {
    expect(computePhoneticKeyPtBr('Maria-Clara Souza')).toBe(
      computePhoneticKeyPtBr('Maria Clara Souza'),
    );
    expect(computePhoneticKeyPtBr('Ana\tSouza')).toBe(computePhoneticKeyPtBr('Ana Souza'));
    expect(computePhoneticKeyPtBr('Ana   Souza')).toBe(computePhoneticKeyPtBr('Ana Souza'));
  });

  it('pontuação entre tokens não cola nem separa a chave', () => {
    expect(computePhoneticKeyPtBr('Maria, Clara Souza')).toBe(
      computePhoneticKeyPtBr('Maria Clara Souza'),
    );
    expect(computePhoneticKeyPtBr('Maria.Clara Souza')).toBe(
      computePhoneticKeyPtBr('Maria Clara Souza'),
    );
    expect(computePhoneticKeyPtBr("D'Ávila")).toBe(computePhoneticKeyPtBr('Davila'));
  });

  it('detector legado casa duplicata que só difere pelo separador', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'c1', name: 'Maria Clara Souza' },
      { id: 'c2', name: 'Maria-Clara  Souza' },
      { id: 'c3', name: 'Bruno\tLima' },
      { id: 'c4', name: 'Bruno Lima' },
    ]);
    expect(duplicates.map((d) => d.duplicateId).sort()).toEqual(['c2', 'c4']);
    for (const d of duplicates) expect(d.reason).toBe('PHONETIC_NAME');
  });

  it('nome distinto segue distinto e pontuado não inventa match', () => {
    expect(computePhoneticKeyPtBr('Maria Clara Souza')).not.toBe(
      computePhoneticKeyPtBr('Maria Clara Sousa Lima'),
    );
    const matches = detectScoredDuplicates([
      { id: 'c1', organizationId: 'org-1', name: 'Maria-Clara Souza' },
      { id: 'c2', organizationId: 'org-1', name: 'Maria Clara Souza' },
      { id: 'c3', organizationId: 'org-2', name: 'Maria Clara Souza' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      autoMergeEligible: false,
    });
  });
});
