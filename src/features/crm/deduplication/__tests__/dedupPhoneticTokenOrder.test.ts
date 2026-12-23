import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
} from '../dedup.service.js';

describe('FIX-DEDUP-54 — chave fonética sem ordem de tokens de importação', () => {
  it('sobrenome primeiro casa a mesma chave do nome limpo', () => {
    expect(computePhoneticKeyPtBr('Souza, Ana Maria')).toBe(
      computePhoneticKeyPtBr('Ana Maria Souza'),
    );
    expect(computePhoneticKeyPtBr('Silva Maria')).toBe(computePhoneticKeyPtBr('Maria Silva'));
    expect(computePhoneticKeyPtBr('Silva, Maria da')).toBe(
      computePhoneticKeyPtBr('Maria da Silva'),
    );
  });

  it('detector legado casa duplicata que só difere pela ordem', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'c1', name: 'Ana Maria Souza' },
      { id: 'c2', name: 'Souza, Ana Maria' },
      { id: 'c3', name: 'Bruno Lima' },
      { id: 'c4', name: 'Lima Bruno' },
    ]);
    expect(duplicates.map((d) => d.duplicateId).sort()).toEqual(['c2', 'c4']);
    for (const d of duplicates) expect(d.reason).toBe('PHONETIC_NAME');
  });

  it('pontuado reporta fonético sem automerge e não cruza tenant', () => {
    const matches = detectScoredDuplicates([
      { id: 'c1', organizationId: 'org-1', name: 'Ana Maria Souza' },
      { id: 'c2', organizationId: 'org-1', name: 'Souza, Ana Maria' },
      { id: 'c3', organizationId: 'org-2', name: 'Souza, Ana Maria' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      autoMergeEligible: false,
    });
  });

  it('token a mais ou repetido segue distinto — ordem não inventa pessoa', () => {
    expect(computePhoneticKeyPtBr('Ana Maria Souza')).not.toBe(
      computePhoneticKeyPtBr('Ana Maria Souza Lima'),
    );
    expect(computePhoneticKeyPtBr('Maria Maria Silva')).not.toBe(
      computePhoneticKeyPtBr('Maria Silva'),
    );
    expect(computePhoneticKeyPtBr('Ana Souza')).not.toBe(computePhoneticKeyPtBr('Ana Sousa Lima'));
  });
});
