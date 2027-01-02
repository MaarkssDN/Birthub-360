import { describe, expect, it } from 'vitest';
import { resolveSessionIdToKeep, sessionRevocationWhere } from '../session-revocation.js';

// C27 (Nera 96): revogar as outras sessões na troca de senha não pode
// depender do flag `revokeOtherSessions` do cliente — o servidor revoga
// sempre, poupando só a sessão da troca (ou a nova emitida pela lib).
describe('session-revocation (C27)', () => {
  it('poupa a sessão chamadora quando a lib não emitiu sessão nova', () => {
    expect(
      resolveSessionIdToKeep({ session: { id: 'sess-1' }, user: { id: 'u1' } }, null),
    ).toBe('sess-1');
    expect(resolveSessionIdToKeep({ session: { id: 'sess-1' } }, undefined)).toBe('sess-1');
  });

  it('sessão nova da lib tem precedência sobre a chamadora', () => {
    expect(
      resolveSessionIdToKeep({ session: { id: 'antiga' } }, { session: { id: 'nova' } }),
    ).toBe('nova');
  });

  it('id fora da forma não poupa sessão nenhuma (fail-closed)', () => {
    for (const bad of ['', '   ', 42, true, [], {}, null, undefined]) {
      expect(
        resolveSessionIdToKeep({ session: { id: bad } }, { session: { id: bad } }),
        String(bad),
      ).toBeNull();
    }
    expect(resolveSessionIdToKeep(null, null)).toBeNull();
    expect(resolveSessionIdToKeep(undefined, undefined)).toBeNull();
    expect(resolveSessionIdToKeep({}, {})).toBeNull();
  });

  it('filtro sempre escopado ao usuário, poupando só a sessão identificada', () => {
    expect(sessionRevocationWhere('u1', 'sess-1')).toEqual({
      userId: 'u1',
      id: { not: 'sess-1' },
    });
    // Sem sessão identificável: revoga todas as do usuário (novo login),
    // nunca deixa sessão anterior viva por dado malformado.
    for (const bad of [null, undefined, '', '   ', 42, [], {}]) {
      expect(sessionRevocationWhere('u1', bad), String(bad)).toEqual({ userId: 'u1' });
    }
  });
});
