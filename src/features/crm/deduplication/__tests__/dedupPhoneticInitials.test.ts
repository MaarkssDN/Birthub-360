import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
} from '../dedup.service';

// FIX-DEDUP-57: inicial de nome do meio ("Ana M. Souza") na importação
// dividia a chave fonética do cadastro enxuto ("Ana Souza") — mesma pessoa,
// duplicata invisível no detector legado e abaixo do limiar fuzzy no
// pontuado.
describe('FIX-DEDUP-57 chave fonética sem inicial de nome do meio', () => {
  it('inicial presente/ausente casa a mesma chave', () => {
    expect(computePhoneticKeyPtBr('Ana M. Souza')).toBe(computePhoneticKeyPtBr('Ana Souza'));
    expect(computePhoneticKeyPtBr('João P. Santos')).toBe(computePhoneticKeyPtBr('Joao Santos'));
    expect(computePhoneticKeyPtBr('Maria C. da Silva')).toBe(computePhoneticKeyPtBr('Maria Silva'));
  });

  it('detector legado casa só-inicial', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'c1', name: 'Ana Souza' },
      { id: 'c2', name: 'Ana M. Souza' },
    ]);
    expect(duplicates).toEqual([{ primaryId: 'c1', duplicateId: 'c2', reason: 'PHONETIC_NAME' }]);
  });

  it('pontuado reporta PHONETIC_NAME sem automerge e sem cruzar tenant', () => {
    const matches = detectScoredDuplicates([
      { id: 'c1', name: 'Ana Souza', organizationId: 'org-1' },
      { id: 'c2', name: 'Ana M. Souza', organizationId: 'org-1' },
      { id: 'c3', name: 'Ana P. Souza', organizationId: 'org-2' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      autoMergeEligible: false,
    });
  });

  it('nome distinto/incompleto segue distinto — inicial não inventa pessoa', () => {
    expect(computePhoneticKeyPtBr('Ana M. Souza')).not.toBe(
      computePhoneticKeyPtBr('Ana M. Sousa Lima'),
    );
    // Inicial + um token só: sem sobrar dois tokens reais, nada é removido.
    expect(computePhoneticKeyPtBr('Ana M.')).not.toBe(computePhoneticKeyPtBr('Ana'));
    expect(computePhoneticKeyPtBr('M. Souza')).not.toBe(computePhoneticKeyPtBr('Souza'));
    // Nome do meio por extenso segue distinto do cadastro enxuto.
    expect(computePhoneticKeyPtBr('Ana Maria Souza')).not.toBe(computePhoneticKeyPtBr('Ana Souza'));
  });
});
