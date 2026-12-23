import { describe, expect, it } from 'vitest';
import { planContactMerge } from '../dedup.service.js';

const plan = (primaryFields: Record<string, string>, duplicateFields: Record<string, string>) =>
  planContactMerge(
    { id: 'survivor-1', organizationId: 'org-1', fields: primaryFields },
    { id: 'dup-1', organizationId: 'org-1', fields: duplicateFields },
  );

describe('FIX-DEDUP-52 igualdade semântica do merge por nome de campo PT-BR', () => {
  it('campo e-mail: mesma caixa em caixa/máscara diferente não é conflito falso', () => {
    const result = plan({ 'e-mail': 'Ana@Empresa.com' }, { 'e-mail': 'ana@empresa.com.' });
    expect(result.conflicts).toEqual([]);
    expect(result.fields[0]).toMatchObject({ conflict: false, discardedValue: null });
  });

  it('campo celular/whats: mesmo número em máscara diferente não é conflito falso', () => {
    const result = plan(
      { celular: '(11) 98765-4321', whats: '+55 11 98765-4321' },
      { celular: '+5511987654321', whats: '11 98765-4321' },
    );
    expect(result.conflicts).toEqual([]);
  });

  it('placeholders de e-mail distintos são conflito auditado, nunca iguais em silêncio', () => {
    const result = plan({ email: 'sememail@empresa.com' }, { email: 'contato@sememail.com' });
    expect(result.conflicts).toEqual(['email']);
    expect(result.fields[0]).toMatchObject({
      conflict: true,
      discardedValue: 'contato@sememail.com',
    });
    expect(result.audit.conflictDetails).toEqual([
      {
        field: 'email',
        survivorValue: 'sememail@empresa.com',
        discardedValue: 'contato@sememail.com',
      },
    ]);
  });

  it('divergente real segue conflito e alias Gmail segue igual', () => {
    const divergent = plan({ 'e-mail': 'ana@empresa.com' }, { 'e-mail': 'outra@empresa.com' });
    expect(divergent.conflicts).toEqual(['e-mail']);

    const gmailAlias = plan(
      { email: 'ana.souza+news@googlemail.com' },
      { email: 'anasouza@gmail.com' },
    );
    expect(gmailAlias.conflicts).toEqual([]);
  });
});
