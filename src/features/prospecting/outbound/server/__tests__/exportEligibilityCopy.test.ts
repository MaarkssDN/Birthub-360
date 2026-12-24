import { describe, expect, it } from 'vitest';

import { checkExportEligibility } from '../exportEligibility.js';

// FIX-PROSPECCAO-54 — Base A sintética: nenhum dado real. Snapshot legado/
// importado com artefato de cópia (fullwidth/zero-width) não pode furar o
// gate de exportação ao Bitrix nem bloquear lead confirmado.
const CONFIRMED = { cnpj: '11.222.333/0001-81', cnpj_consultado: true, is_estimated: false };

describe('checkExportEligibility — cópia fullwidth/invisível casa a forma limpa', () => {
  it('existing_client em variante continua bloqueando sempre (anti-duplicidade)', () => {
    for (const bitrix_check_status of ['ｅｘｉｓｔｉｎｇ＿ｃｌｉｅｎｔ', 'existing_client\u200b']) {
      const result = checkExportEligibility({ ...CONFIRMED, bitrix_check_status }, 'lenient');
      expect(result.eligible).toBe(false);
      expect(result.reasons.join(' ')).toContain('Cliente/Contato existente');
    }
    const lead = checkExportEligibility(
      { ...CONFIRMED, bitrix_check_status: 'ｅｘｉｓｔｉｎｇ＿ｌｅａｄ' },
      'lenient',
    );
    expect(lead.eligible).toBe(true);
    expect(lead.warnings.join(' ')).toContain('já existe como Lead');
  });

  it('CNPJ com dígito fullwidth/invisível confirma como a forma limpa', () => {
    const result = checkExportEligibility(
      { ...CONFIRMED, cnpj: '１１．２２２．３３３／０００１－８１\ufeff' },
      'strict',
    );
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it('status de verificação em variante casa; e-mail só-invisível vale ausente', () => {
    const verified = checkExportEligibility(
      {
        ...CONFIRMED,
        decision_maker_email: 'ｄｅｃｉｓｏｒ＠ｅｘｅｍｐｌｏ．ｃｏｍ',
        email_verification_status: 'ｖａｌｉｄ\u200b',
      },
      'strict',
    );
    expect(verified.eligible).toBe(true);

    const ghost = checkExportEligibility(
      { ...CONFIRMED, decision_maker_email: '\u200b\ufeff', email_verification_status: 'invalid' },
      'strict',
    );
    expect(ghost.eligible).toBe(true);
    expect(ghost.warnings).toEqual([]);
  });

  it('status fora do domínio em variante segue não verificado (sem inventar)', () => {
    const result = checkExportEligibility(
      {
        ...CONFIRMED,
        decision_maker_email: 'decisor@exemplo.com',
        email_verification_status: 'ｉｎｖａｌｉｄ',
      },
      'strict',
    );
    expect(result.eligible).toBe(false);
    expect(result.reasons.join(' ')).toContain('status: invalid');
  });
});
