import { describe, expect, it } from 'vitest';
import {
  isAlreadyAnonymizedContactName,
  normalizeAutoAnonymizeOrganizationIds,
  selectAutoAnonymizeTargets,
} from '../autoAnonymizeDisqualified.worker.js';

// FIX-LEADS-60: snapshot legado/importado com artefato de cópia (fullwidth/zero-width) não pode
// fazer a anonimização automática pular organização/contato, duplicar a varredura nem reprocessar
// quem já foi anonimizado.
describe('anonimização automática — artefato de cópia', () => {
  it('organização em variante casa a forma limpa e a mesma org nas duas grafias varre uma vez só', () => {
    expect(
      normalizeAutoAnonymizeOrganizationIds([
        { id: 'org-1' },
        { id: 'ｏｒｇ-１' },
        { id: 'org-2​' },
      ]),
    ).toEqual(['org-1', 'org-2']);
  });

  it('organização só-invisível/ausente não vira tenant fantasma', () => {
    expect(
      normalizeAutoAnonymizeOrganizationIds([{ id: '​​' }, { id: null }, { id: 'org-1' }]),
    ).toEqual(['org-1']);
  });

  it('contato em variante casa a forma limpa e o mesmo contato nas duas grafias anonimiza uma vez só', () => {
    expect(
      selectAutoAnonymizeTargets([
        { id: 'lead-1', contactId: 'contact-1' },
        { id: 'ｌｅａｄ-２', contactId: 'ｃｏｎｔａｃｔ-１' },
        { id: 'lead-3', contactId: 'contact-2​' },
      ]),
    ).toEqual([
      { leadId: 'lead-1', contactId: 'contact-1' },
      { leadId: 'lead-3', contactId: 'contact-2' },
    ]);
  });

  it('contato só-invisível/ausente não dispara anonimização fantasma', () => {
    expect(
      selectAutoAnonymizeTargets([
        { id: 'lead-1', contactId: '​​' },
        { id: 'lead-2', contactId: null },
        { id: 'lead-3', contactId: 'contact-1' },
      ]),
    ).toEqual([{ leadId: 'lead-3', contactId: 'contact-1' }]);
  });

  it('nome já anonimizado em variante é reconhecido e não reprocessa; nome real não casa', () => {
    expect(isAlreadyAnonymizedContactName('[titular anonimizado — LGPD]')).toBe(true);
    expect(
      isAlreadyAnonymizedContactName('［ｔｉｔｕｌａｒ ａｎｏｎｉｍｉｚａｄｏ — ＬＧＰＤ］​'),
    ).toBe(true);
    expect(isAlreadyAnonymizedContactName('Maria Silva')).toBe(false);
    expect(isAlreadyAnonymizedContactName('​​')).toBe(false);
    expect(isAlreadyAnonymizedContactName(null)).toBe(false);
  });
});
