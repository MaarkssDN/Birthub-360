import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config/env', () => ({
  env: { NODE_ENV: 'test', PII_BLIND_INDEX_KEY: undefined },
}));

import {
  parseBackfillArgs,
  planE164Row,
} from '../../../scripts/backfill-contact-phone-e164-index';

describe('backfill E.164 dedup 1b — plano puro e args', () => {
  it('dry-run é o padrão; --apply/--force/--organizationId/--batch-size parseiam', () => {
    expect(parseBackfillArgs([])).toEqual({
      apply: false,
      force: false,
      organizationId: null,
      batchSize: 500,
    });
    expect(
      parseBackfillArgs(['--apply', '--force', '--organizationId=org1', '--batch-size=50']),
    ).toEqual({ apply: true, force: true, organizationId: 'org1', batchSize: 50 });
    expect(parseBackfillArgs(['--batch-size=abc']).batchSize).toBe(500);
  });

  it('plano: formatos casam entre canais, inválido conta e fica null', () => {
    const plan = planE164Row({ phone: '(16) 99999-0000', whatsapp: '+5516999990000' });
    expect(plan.phoneE164Index).not.toBeNull();
    expect(plan.phoneE164Index).toBe(plan.whatsappE164Index);
    expect(plan.writableFields).toBe(2);
    expect(plan.invalidFields).toBe(0);

    const invalid = planE164Row({ phone: 'curto', whatsapp: null });
    expect(invalid.phoneE164Index).toBeNull();
    expect(invalid.writableFields).toBe(0);
    expect(invalid.invalidFields).toBe(1);

    const empty = planE164Row({ phone: null, whatsapp: null });
    expect(empty).toEqual({
      phoneE164Index: null,
      whatsappE164Index: null,
      invalidFields: 0,
      writableFields: 0,
    });
  });
});
