import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
} from '../dedup.service.js';

describe('FIX-DEDUP-55 — chave fonética sem partícula de ligação do nome', () => {
  it('partícula presente ou ausente casa a mesma chave do nome limpo', () => {
    expect(computePhoneticKeyPtBr('Maria da Silva')).toBe(computePhoneticKeyPtBr('Maria Silva'));
    expect(computePhoneticKeyPtBr('João dos Santos')).toBe(computePhoneticKeyPtBr('Joao Santos'));
    expect(computePhoneticKeyPtBr('Ana de Souza Lima')).toBe(
      computePhoneticKeyPtBr('Ana Souza Lima'),
    );
    expect(computePhoneticKeyPtBr('Maria das Graças')).toBe(computePhoneticKeyPtBr('Maria Gracas'));
  });

  it('detector legado casa duplicata que só difere pela partícula', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'c1', name: 'Maria da Silva' },
      { id: 'c2', name: 'Maria Silva' },
      { id: 'c3', name: 'João dos Santos' },
      { id: 'c4', name: 'Joao Santos' },
    ]);
    expect(duplicates.map((d) => d.duplicateId).sort()).toEqual(['c2', 'c4']);
    for (const d of duplicates) expect(d.reason).toBe('PHONETIC_NAME');
  });

  it('pontuado reporta fonético sem automerge e não cruza tenant', () => {
    const matches = detectScoredDuplicates([
      { id: 'c1', organizationId: 'org-1', name: 'Maria da Silva' },
      { id: 'c2', organizationId: 'org-1', name: 'Maria Silva' },
      { id: 'c3', organizationId: 'org-2', name: 'Maria Silva' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      autoMergeEligible: false,
    });
  });

  it('nome distinto ou incompleto segue distinto — partícula não inventa pessoa', () => {
    expect(computePhoneticKeyPtBr('Maria da Silva')).not.toBe(
      computePhoneticKeyPtBr('Maria da Silva Lima'),
    );
    expect(computePhoneticKeyPtBr('Maria da')).not.toBe(computePhoneticKeyPtBr('Maria'));
    expect(computePhoneticKeyPtBr('Ana de Souza')).not.toBe(
      computePhoneticKeyPtBr('Ana de Sousa Lima'),
    );
  });
});
