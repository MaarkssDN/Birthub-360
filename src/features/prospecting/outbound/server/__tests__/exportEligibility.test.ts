import { describe, expect, it } from 'vitest';
import { checkExportEligibility } from '../exportEligibility.js';

/**
 * FIX-PROSPECCAO-17 (Squad H40) — só Base A sintética: CNPJ de 14 dígitos
 * com dígito verificador inválido não é empresa identificada, mesmo com
 * cnpj_consultado=true e is_estimated=false. Antes, qualquer sequência de
 * 14 dígitos passava como "CNPJ oficial confirmado" no gate de exportação.
 */
const CONFIRMED_FLAGS = { cnpj_consultado: true, is_estimated: false } as const;
// Exemplo sintético clássico com dígitos verificadores válidos.
const VALID_CNPJ = '11.222.333/0001-81';

describe('checkExportEligibility — dígito verificador do CNPJ', () => {
  it.each(['11.222.333/0001-82', '11.111.111/1111-11', '00000000000000'])(
    'strict bloqueia CNPJ inválido %s mesmo com flags de confirmado',
    (cnpj) => {
      const result = checkExportEligibility({ cnpj, ...CONFIRMED_FLAGS }, 'strict');
      expect(result.eligible).toBe(false);
      expect(result.reasons.join(' ')).toContain('dígito verificador inválido');
    },
  );

  it('lenient mantém elegível, mas declara o CNPJ inválido como warning', () => {
    const result = checkExportEligibility(
      { cnpj: '11.222.333/0001-82', ...CONFIRMED_FLAGS },
      'lenient',
    );
    expect(result.eligible).toBe(true);
    expect(result.warnings.join(' ')).toContain('dígito verificador inválido');
  });

  it('CNPJ válido e confirmado segue elegível em strict', () => {
    const result = checkExportEligibility({ cnpj: VALID_CNPJ, ...CONFIRMED_FLAGS }, 'strict');
    expect(result.eligible).toBe(true);
    expect(result.reasons).toEqual([]);
  });

  it('existing_client continua bloqueando mesmo com CNPJ válido', () => {
    const result = checkExportEligibility(
      { cnpj: VALID_CNPJ, ...CONFIRMED_FLAGS, bitrix_check_status: 'existing_client' },
      'lenient',
    );
    expect(result.eligible).toBe(false);
  });
});
