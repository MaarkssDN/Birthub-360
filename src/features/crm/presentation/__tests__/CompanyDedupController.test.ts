import { describe, expect, it } from 'vitest';
import { parseCompanyMergeBody } from '../CompanyDedupController.js';

describe('parseCompanyMergeBody (FIX-CODIGO-6-20261215)', () => {
  it('body vazio/ausente mantém comportamento anterior', () => {
    expect(parseCompanyMergeBody(undefined)).toEqual({});
    expect(parseCompanyMergeBody({})).toEqual({});
  });

  it('aceita grupos confirmados e maxGroups', () => {
    expect(
      parseCompanyMergeBody({
        groups: [{ survivorId: 'c1', duplicateIds: ['c2'] }],
        maxGroups: 10,
      }),
    ).toEqual({ confirmedGroups: [{ survivorId: 'c1', duplicateIds: ['c2'] }], maxGroups: 10 });
  });

  it('rejeita payload malformado', () => {
    expect(parseCompanyMergeBody({ groups: 'x' })).toBeNull();
    expect(parseCompanyMergeBody({ groups: [{ survivorId: 'c1', duplicateIds: [] }] })).toBeNull();
    expect(
      parseCompanyMergeBody({ groups: [{ survivorId: 'c1', duplicateIds: ['c1'] }] }),
    ).toBeNull();
    expect(parseCompanyMergeBody({ maxGroups: '10' })).toBeNull();
  });
});
