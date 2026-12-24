import { describe, expect, it } from 'vitest';
import {
  ASSIGNABLE_ROLES,
  COMMERCIAL_INTELLIGENCE_ROLES,
  COPILOTO_IA_MANAGEMENT_ROLES,
  COPILOTO_IA_ROLES,
  canAccessCommercialIntelligence,
  canAccessCopilotoIa,
  canManageCopilotoIaBitrixMapping,
  hasRequiredRole,
  isKnownRole,
  MESA_TRATAMENTO_ROLES,
  ROLE_HIERARCHY,
  UNVERIFIED_ROLE,
} from '../authorization.js';

describe('RBAC canônico (src/lib/auth/authorization.ts)', () => {
  it('expõe exatamente os cinco papéis realmente gravados em User.role', () => {
    expect(ASSIGNABLE_ROLES.slice().sort()).toEqual(
      ['ADMIN', 'GESTOR', 'CLOSER', 'SDR', 'VISUALIZADOR'].sort(),
    );
    expect(Object.keys(ROLE_HIERARCHY).sort()).toEqual(ASSIGNABLE_ROLES.slice().sort());
  });

  // FIX-AUTH-69: a fonte canônica era mutável por qualquer importador —
  // elevar VISUALIZADOR na hierarquia ou empurrar VISUALIZADOR numa lista
  // ADMIN/GESTOR (o piso é o MENOR nível da lista) escalava privilégio no
  // processo inteiro, sem revisão. Congelado: mutação lança e o piso fica.
  it('hierarquia e listas de papéis são imutáveis em runtime', () => {
    for (const value of [
      ROLE_HIERARCHY,
      ASSIGNABLE_ROLES,
      COMMERCIAL_INTELLIGENCE_ROLES,
      MESA_TRATAMENTO_ROLES,
      COPILOTO_IA_ROLES,
      COPILOTO_IA_MANAGEMENT_ROLES,
    ]) {
      expect(Object.isFrozen(value)).toBe(true);
    }
    expect(() => {
      (ROLE_HIERARCHY as Record<string, number>).VISUALIZADOR = 100;
    }).toThrow(TypeError);
    expect(() => {
      (COMMERCIAL_INTELLIGENCE_ROLES as string[]).push('VISUALIZADOR');
    }).toThrow(TypeError);
    expect(ROLE_HIERARCHY.VISUALIZADOR).toBe(10);
    expect(canAccessCommercialIntelligence('VISUALIZADOR')).toBe(false);
  });

  // FIX-AUTH-71: papel não-string coagia para nível pela chave de objeto —
  // `ROLE_HIERARCHY[['ADMIN']]` e `ROLE_HIERARCHY[{ toString: () => 'ADMIN' }]`
  // resolvem 100, e `Object.hasOwn` idem: um contexto de autenticação
  // parcial/malformado (role vindo de JSON sem validação de tipo) passava
  // como ADMIN. Entrada não-string na lista exigida também coagia e
  // rebaixava o piso. Só string exata da hierarquia conta, dos dois lados.
  it('papel não-string não coage para nível nem para papel conhecido', () => {
    const coerced = [
      ['ADMIN'],
      { toString: () => 'ADMIN' },
      100,
      null,
      undefined,
    ] as unknown as string[];
    for (const role of coerced) {
      expect(hasRequiredRole(role, ['ADMIN'])).toBe(false);
      expect(isKnownRole(role)).toBe(false);
      expect(canAccessCommercialIntelligence(role)).toBe(false);
    }
    // Entrada não-string na lista não rebaixa o piso ADMIN/GESTOR.
    expect(
      hasRequiredRole('VISUALIZADOR', ['ADMIN', ['VISUALIZADOR']] as unknown as string[]),
    ).toBe(false);
    expect(hasRequiredRole('ADMIN', ['ADMIN', 'GESTOR'])).toBe(true);
    expect(isKnownRole('ADMIN')).toBe(true);
  });

  // FIX-AUTH-76: a lista exigida fora da forma array lançava TypeError
  // (`.map` ausente) — 500 em vez de negação — e um objeto com `map`
  // forjado devolvendo nível baixo rebaixava o piso. Lista montada de
  // config/JSON sem validação de tipo nega até ADMIN, sem lançar.
  it('lista exigida não-array nega até ADMIN sem lançar nem aceitar map forjado', () => {
    const malformed = [
      'VISUALIZADOR',
      null,
      undefined,
      10,
      { 0: 'VISUALIZADOR', length: 1 },
      { map: () => [10] },
    ] as unknown as string[][];
    for (const allowed of malformed) {
      expect(hasRequiredRole('ADMIN', allowed)).toBe(false);
      expect(hasRequiredRole('VISUALIZADOR', allowed)).toBe(false);
    }
    expect(hasRequiredRole('ADMIN', ['ADMIN'])).toBe(true);
  });

  describe('hasRequiredRole', () => {
    it('permite papel exatamente igual ao exigido', () => {
      expect(hasRequiredRole('ADMIN', ['ADMIN'])).toBe(true);
      expect(hasRequiredRole('GESTOR', ['GESTOR'])).toBe(true);
    });

    it('permite papel de nível maior que o mínimo exigido pela lista', () => {
      expect(hasRequiredRole('ADMIN', ['GESTOR', 'CLOSER'])).toBe(true);
    });

    it('nega papel de nível menor que o exigido', () => {
      expect(hasRequiredRole('CLOSER', ['ADMIN', 'GESTOR'])).toBe(false);
      expect(hasRequiredRole('SDR', ['ADMIN', 'GESTOR'])).toBe(false);
      expect(hasRequiredRole('VISUALIZADOR', ['GESTOR'])).toBe(false);
    });

    it('nega papel desconhecido/fora da hierarquia', () => {
      expect(hasRequiredRole('SUPER_ADMIN', ['ADMIN'])).toBe(false);
      expect(hasRequiredRole('', ['VISUALIZADOR'])).toBe(false);
      expect(hasRequiredRole(UNVERIFIED_ROLE, ['VISUALIZADOR'])).toBe(false);
    });

    // FIX-AUTH-52: os ramos fail-closed da lista exigida não eram exercitados —
    // lista vazia ou só com papel desconhecido precisa negar até ADMIN (uma
    // lista montada dinamicamente errada nunca pode virar "libera geral").
    it('lista exigida vazia ou só desconhecida nega até ADMIN', () => {
      expect(hasRequiredRole('ADMIN', [])).toBe(false);
      expect(hasRequiredRole('ADMIN', ['SUPER_ADMIN'])).toBe(false);
      expect(hasRequiredRole('ADMIN', ['admin'])).toBe(false);
    });

    // FIX-AUTH-52: chaves herdadas de Object.prototype não são papéis — nem
    // do lado do usuário nem do lado da lista exigida.
    it('chaves de protótipo e caixa baixa nunca satisfazem a checagem', () => {
      for (const role of ['toString', 'constructor', '__proto__', 'hasOwnProperty', 'admin']) {
        expect(hasRequiredRole(role, ['VISUALIZADOR'])).toBe(false);
        expect(hasRequiredRole('ADMIN', [role])).toBe(false);
        expect(isKnownRole(role)).toBe(false);
      }
    });
  });

  describe('isKnownRole', () => {
    it('reconhece os quatro papéis válidos', () => {
      for (const role of ASSIGNABLE_ROLES) {
        expect(isKnownRole(role)).toBe(true);
      }
    });

    it('rejeita papéis do sistema de permissões antigo, agora removido', () => {
      expect(isKnownRole('SUPER_ADMIN')).toBe(false);
      expect(isKnownRole('TENANT_OWNER')).toBe(false);
      expect(isKnownRole('GUEST')).toBe(false);
      expect(isKnownRole(UNVERIFIED_ROLE)).toBe(false);
    });
  });

  describe('canAccessCommercialIntelligence (módulo Comercial Inteligente)', () => {
    it('define o nível mínimo como GESTOR (ADMIN e GESTOR, nada abaixo)', () => {
      expect(COMMERCIAL_INTELLIGENCE_ROLES.slice().sort()).toEqual(['ADMIN', 'GESTOR'].sort());
    });

    it('autoriza ADMIN e GESTOR', () => {
      expect(canAccessCommercialIntelligence('ADMIN')).toBe(true);
      expect(canAccessCommercialIntelligence('GESTOR')).toBe(true);
    });

    it('bloqueia CLOSER, SDR e VISUALIZADOR — cobre vendedor/operador/financeiro/suporte/usuário comum, que não são papéis distintos hoje', () => {
      expect(canAccessCommercialIntelligence('CLOSER')).toBe(false);
      expect(canAccessCommercialIntelligence('SDR')).toBe(false);
      expect(canAccessCommercialIntelligence('VISUALIZADOR')).toBe(false);
    });

    it('bloqueia papel desconhecido, vazio ou o sentinela UNVERIFIED (fail-closed)', () => {
      expect(canAccessCommercialIntelligence('DIRETOR')).toBe(false);
      expect(canAccessCommercialIntelligence('CEO')).toBe(false);
      expect(canAccessCommercialIntelligence('')).toBe(false);
      expect(canAccessCommercialIntelligence(UNVERIFIED_ROLE)).toBe(false);
    });
  });

  // FIX-AUTH-52: os pisos do Copiloto IA não tinham teste direto nesta suíte
  // (só o mapeamento no AuthContext) — trocar o piso de um deles passaria
  // despercebido aqui.
  describe('canAccessCopilotoIa (piso SDR)', () => {
    it('autoriza SDR para cima e bloqueia VISUALIZADOR/desconhecido', () => {
      expect(COPILOTO_IA_ROLES.slice().sort()).toEqual(
        ['ADMIN', 'GESTOR', 'CLOSER', 'SDR'].sort(),
      );
      for (const role of ['ADMIN', 'GESTOR', 'CLOSER', 'SDR']) {
        expect(canAccessCopilotoIa(role)).toBe(true);
      }
      expect(canAccessCopilotoIa('VISUALIZADOR')).toBe(false);
      expect(canAccessCopilotoIa('')).toBe(false);
      expect(canAccessCopilotoIa(UNVERIFIED_ROLE)).toBe(false);
    });
  });

  describe('canManageCopilotoIaBitrixMapping (piso GESTOR)', () => {
    it('configurar mapeamento/writeback é só ADMIN/GESTOR — CLOSER/SDR acessam o Copiloto mas não gerenciam', () => {
      expect(COPILOTO_IA_MANAGEMENT_ROLES.slice().sort()).toEqual(['ADMIN', 'GESTOR'].sort());
      expect(canManageCopilotoIaBitrixMapping('ADMIN')).toBe(true);
      expect(canManageCopilotoIaBitrixMapping('GESTOR')).toBe(true);
      expect(canManageCopilotoIaBitrixMapping('CLOSER')).toBe(false);
      expect(canManageCopilotoIaBitrixMapping('SDR')).toBe(false);
      expect(canManageCopilotoIaBitrixMapping('VISUALIZADOR')).toBe(false);
      expect(canManageCopilotoIaBitrixMapping(UNVERIFIED_ROLE)).toBe(false);
    });
  });
});
