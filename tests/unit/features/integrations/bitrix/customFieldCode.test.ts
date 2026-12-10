import { describe, expect, it } from 'vitest';
import { normalizeCustomFieldCode } from '@/features/integrations/bitrix/service/customFieldCode';

describe('normalizeCustomFieldCode', () => {
  it.each([
    ['UF_CRM_123456', 'UF_CRM_123456'],
    ['uf_crm_abc_9', 'UF_CRM_ABC_9'],
    ['  UF_CRM_X1 ', 'UF_CRM_X1'],
  ])('aceita código válido %j → %j', (raw, expected) => {
    expect(normalizeCustomFieldCode(raw)).toBe(expected);
  });

  it.each([
    '__proto__',
    'constructor',
    'prototype',
    '',
    'UF_CRM_',
    'TITLE',
    'UF_CRM_a-b',
    'UF_CRM_X.Y',
    '%TITLE',
    `UF_CRM_${'A'.repeat(65)}`,
    'UF_CRM_X\u0000',
    undefined,
    null,
    42,
    ['UF_CRM_X'],
    { a: 1 },
  ])('rejeita %j', (raw) => {
    expect(normalizeCustomFieldCode(raw)).toBeNull();
  });
});
