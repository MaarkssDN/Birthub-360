import { describe, expect, it } from 'vitest';
import {
  computePhoneticKeyPtBr,
  detectDuplicateCrmContacts,
  detectScoredDuplicates,
} from '../dedup.service';

// FIX-DEDUP-56: título de tratamento (Dr./Dra./Sr./Sra./Prof.) na importação
// dividia a chave fonética do cadastro sem título — mesma pessoa, duplicata
// invisível no detector legado e abaixo do limiar fuzzy no pontuado.
describe('FIX-DEDUP-56 chave fonética sem título de tratamento', () => {
  it('título presente/ausente casa a mesma chave', () => {
    expect(computePhoneticKeyPtBr('Dr. Ana Souza')).toBe(computePhoneticKeyPtBr('Ana Souza'));
    expect(computePhoneticKeyPtBr('Dra. Maria da Silva')).toBe(
      computePhoneticKeyPtBr('Maria Silva'),
    );
    expect(computePhoneticKeyPtBr('Sr. João Santos')).toBe(computePhoneticKeyPtBr('Joao Santos'));
    expect(computePhoneticKeyPtBr('Profa. Ana Souza')).toBe(computePhoneticKeyPtBr('Ana Souza'));
  });

  it('detector legado casa só-título', () => {
    const duplicates = detectDuplicateCrmContacts([
      { id: 'c1', name: 'Ana Souza' },
      { id: 'c2', name: 'Dra. Ana Souza' },
    ]);
    expect(duplicates).toEqual([{ primaryId: 'c1', duplicateId: 'c2', reason: 'PHONETIC_NAME' }]);
  });

  it('pontuado reporta PHONETIC_NAME sem automerge e sem cruzar tenant', () => {
    const matches = detectScoredDuplicates([
      { id: 'c1', name: 'Ana Souza', organizationId: 'org-1' },
      { id: 'c2', name: 'Dr. Ana Souza', organizationId: 'org-1' },
      { id: 'c3', name: 'Dra. Ana Souza', organizationId: 'org-2' },
    ]);
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      primaryId: 'c1',
      duplicateId: 'c2',
      reasons: ['PHONETIC_NAME'],
      autoMergeEligible: false,
    });
  });

  it('nome distinto/incompleto segue distinto — título não inventa pessoa', () => {
    expect(computePhoneticKeyPtBr('Dr. Ana Souza')).not.toBe(
      computePhoneticKeyPtBr('Dr. Ana Sousa Lima'),
    );
    // Título + um token só: sem sobrar dois tokens reais, nada é removido.
    expect(computePhoneticKeyPtBr('Dr. Ana')).not.toBe(computePhoneticKeyPtBr('Ana'));
    // Sufixo geracional distingue pai/filho — nunca removido.
    expect(computePhoneticKeyPtBr('João Silva Filho')).not.toBe(
      computePhoneticKeyPtBr('João Silva'),
    );
  });
});
