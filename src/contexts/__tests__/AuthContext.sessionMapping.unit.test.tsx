/**
 * FIX-AUTH-28 (Nera 96): mapeamento sessão -> currentUser do AuthContext.
 *
 * O logout já tinha unitário próprio (AuthContext.logoutOfflinePurge);
 * a tradução da sessão do Better Auth para papel/título/permissões/gates
 * da UI não tinha — um fallback que promovesse papel ausente/desconhecido
 * (ex.: taxonomia legada SUPER_ADMIN) passaria despercebido. Limite:
 * `useSession` mockado; não é Better Auth real, sem HTTP/cookie/banco.
 * Ressalva de governança: src/contexts/** não é da Nera; arquivo criado
 * por critério expresso desta frente, para ciência/G4.
 */
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const sessionState = vi.hoisted(() => ({
  current: { data: null as unknown, isPending: false },
}));

vi.mock('../../lib/auth-client.js', () => ({
  authClient: {
    useSession: () => sessionState.current,
    signOut: vi.fn(),
  },
}));

import { AuthProvider, useAuth } from '../AuthContext.js';

type AuthValue = ReturnType<typeof useAuth>;
let captured: AuthValue | null = null;

function Probe() {
  captured = useAuth();
  return null;
}

function renderWithSession(user: Record<string, unknown> | null, isPending = false): AuthValue {
  sessionState.current = {
    data: user ? { user } : null,
    isPending,
  };
  captured = null;
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  if (!captured) throw new Error('AuthProvider não expôs o contexto');
  return captured;
}

afterEach(() => {
  cleanup();
  captured = null;
});

describe('AuthContext — mapeamento da sessão (FIX-AUTH-28)', () => {
  it('sem sessão: currentUser null, gates fechados e isPending repassado', () => {
    const auth = renderWithSession(null, true);
    expect(auth.currentUser).toBeNull();
    expect(auth.isPending).toBe(true);
    expect(auth.isAdmin).toBe(false);
    expect(auth.canAccessAdminPanel()).toBe(false);
    expect(auth.canAccessCommercialIntelligence).toBe(false);
    expect(auth.canAccessCopilotoIa).toBe(false);
  });

  it('ADMIN: título, permissões completas e todos os gates abertos', () => {
    const auth = renderWithSession({
      id: 'u-admin',
      name: 'Admin Um',
      email: 'admin@empresa.com.br',
      role: 'ADMIN',
      image: 'https://cdn.exemplo.com/avatar.png',
    });
    expect(auth.currentUser).toMatchObject({
      id: 'u-admin',
      name: 'Admin Um',
      email: 'admin@empresa.com.br',
      role: 'ADMIN',
      roleTitle: 'Administrador',
      image: 'https://cdn.exemplo.com/avatar.png',
    });
    expect(auth.currentUser?.permissions).toEqual([
      'crm.read',
      'crm.write',
      'crm.delete',
      'settings.manage',
      'users.manage',
      'billing.manage',
    ]);
    expect(auth.isAdmin).toBe(true);
    expect(auth.canAccessAdminPanel()).toBe(true);
    expect(auth.canAccessCommercialIntelligence).toBe(true);
    expect(auth.canAccessCopilotoIa).toBe(true);
    expect(auth.isPending).toBe(false);
  });

  it('GESTOR: sem admin, com Comercial Inteligente/Copiloto; nome cai para o prefixo do e-mail', () => {
    const auth = renderWithSession({
      id: 'u-gestor',
      name: null,
      email: 'gestor@empresa.com.br',
      role: 'GESTOR',
    });
    expect(auth.currentUser).toMatchObject({
      name: 'gestor',
      role: 'GESTOR',
      roleTitle: 'Gestor',
      image: null,
    });
    expect(auth.currentUser?.permissions).toEqual(['crm.read', 'crm.write', 'crm.delete']);
    expect(auth.isAdmin).toBe(false);
    expect(auth.canAccessAdminPanel()).toBe(false);
    expect(auth.canAccessCommercialIntelligence).toBe(true);
    expect(auth.canAccessCopilotoIa).toBe(true);
  });

  it.each([
    ['CLOSER', 'Closer', ['crm.read', 'crm.write'], true],
    ['SDR', 'SDR', ['crm.read', 'crm.write'], true],
    ['VISUALIZADOR', 'Visualizador', ['crm.read'], false],
  ])(
    '%s: título/permissões fiéis e Copiloto conforme o papel',
    (role, title, permissions, copiloto) => {
      const auth = renderWithSession({
        id: `u-${role.toLowerCase()}`,
        email: `${role.toLowerCase()}@empresa.com.br`,
        role,
      });
      expect(auth.currentUser?.roleTitle).toBe(title);
      expect(auth.currentUser?.permissions).toEqual(permissions);
      expect(auth.isAdmin).toBe(false);
      expect(auth.canAccessCommercialIntelligence).toBe(false);
      expect(auth.canAccessCopilotoIa).toBe(copiloto);
    },
  );

  it('papel legado/desconhecido (SUPER_ADMIN) é fail-closed: sem permissão nem gate', () => {
    const auth = renderWithSession({
      id: 'u-legado',
      email: 'legado@empresa.com.br',
      role: 'SUPER_ADMIN',
    });
    expect(auth.currentUser?.role).toBe('SUPER_ADMIN');
    expect(auth.currentUser?.roleTitle).toBe('SUPER_ADMIN');
    expect(auth.currentUser?.permissions).toEqual([]);
    expect(auth.isAdmin).toBe(false);
    expect(auth.canAccessAdminPanel()).toBe(false);
    expect(auth.canAccessCommercialIntelligence).toBe(false);
    expect(auth.canAccessCopilotoIa).toBe(false);
  });

  it('papel ausente vira string vazia fail-closed, nunca um papel com permissões', () => {
    const auth = renderWithSession({
      id: 'u-sem-papel',
      email: 'sempapel@empresa.com.br',
    });
    expect(auth.currentUser?.role).toBe('');
    expect(auth.currentUser?.roleTitle).toBe('');
    expect(auth.currentUser?.permissions).toEqual([]);
    expect(auth.isAdmin).toBe(false);
    expect(auth.canAccessCopilotoIa).toBe(false);
  });

  it('useAuth fora do AuthProvider lança erro nomeando o provider', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Probe />)).toThrow('useAuth deve ser usado dentro de um AuthProvider');
    errorSpy.mockRestore();
  });
});
