import { describe, expect, it, vi } from 'vitest';
import { ROLE_HIERARCHY, type Role } from '../../authorization.js';
import { adminRouteGuard, evaluateAdminAccess, requiredRolesForFloor } from '../adminRouteGuard.js';
import {
  ADMIN_ROUTE_SURFACES,
  getAdminRouteSurface,
  listAdminRouteGaps,
} from '../adminRouteSurfaces.js';

// B-02 — guard de rotas administrativas por superfície registrada.
// Positivo, negativo e tenant (definição de pronto local de src/lib/auth).

const ALL_ROLES = Object.keys(ROLE_HIERARCHY) as Role[];
const ctx = (role: unknown, organizationId: unknown = 'org-a') => ({
  user: { role, organizationId },
});

describe('registro de superfícies administrativas (B-02)', () => {
  it('ids são únicos e todo mount é /api/*', () => {
    const ids = ADMIN_ROUTE_SURFACES.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of ADMIN_ROUTE_SURFACES) {
      expect(s.mount.startsWith('/api/')).toBe(true);
      expect(s.probes.length).toBeGreaterThan(0);
      expect(ALL_ROLES).toContain(s.minimumRole);
    }
  });

  it('registro é imutável em runtime (ninguém rebaixa piso sem revisão)', () => {
    expect(Object.isFrozen(ADMIN_ROUTE_SURFACES)).toBe(true);
    for (const s of ADMIN_ROUTE_SURFACES) {
      expect(Object.isFrozen(s)).toBe(true);
      expect(Object.isFrozen(s.probes)).toBe(true);
    }
  });

  it('gaps são exatamente os declarados, nunca silenciosos', () => {
    expect(listAdminRouteGaps().map((s) => s.id).sort()).toEqual([
      'intelligence-custom-tools',
      'prospecting-saved-searches-write',
    ]);
  });
});

describe('requiredRolesForFloor', () => {
  it('expande o piso para o conjunto completo do piso para cima', () => {
    expect(requiredRolesForFloor('ADMIN')).toEqual(['ADMIN']);
    expect(requiredRolesForFloor('GESTOR')).toEqual(['ADMIN', 'GESTOR']);
    expect(requiredRolesForFloor('SDR')).toEqual(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);
    expect(requiredRolesForFloor('VISUALIZADOR')).toEqual([
      'ADMIN',
      'GESTOR',
      'CLOSER',
      'SDR',
      'VISUALIZADOR',
    ]);
  });
});

describe('evaluateAdminAccess — decisão fail-closed', () => {
  it('papel no piso ou acima, com tenant, é permitido em toda superfície', () => {
    for (const s of ADMIN_ROUTE_SURFACES) {
      for (const role of ALL_ROLES) {
        const decision = evaluateAdminAccess(s, ctx(role));
        expect(decision.allowed).toBe(ROLE_HIERARCHY[role] >= ROLE_HIERARCHY[s.minimumRole]);
      }
    }
  });

  it('anônimo recebe 401 padronizado', () => {
    for (const context of [{}, { user: null }, { user: undefined }]) {
      const decision = evaluateAdminAccess('team-management', context);
      expect(decision).toMatchObject({ allowed: false, status: 401, code: 'UNAUTHORIZED' });
    }
  });

  it('papel insuficiente recebe 403 com envelope do requireRole', () => {
    const decision = evaluateAdminAccess('api-keys-management', ctx('GESTOR'));
    expect(decision).toMatchObject({ allowed: false, status: 403, code: 'FORBIDDEN' });
    if (!decision.allowed) {
      expect(decision.error).toContain('Insufficient permissions');
      expect(decision.error).toContain('Your role: GESTOR');
      expect(decision.requiredRoles).toEqual(['ADMIN']);
    }
  });

  it('VISUALIZADOR não muta nos gaps declarados (o defeito B-02 residual)', () => {
    for (const gap of listAdminRouteGaps()) {
      expect(evaluateAdminAccess(gap, ctx('VISUALIZADOR')).allowed).toBe(false);
    }
  });

  it('sem tenant válido nunca passa, nem ADMIN (defesa em profundidade)', () => {
    for (const organizationId of [undefined, null, '', '   ', 42, ['org-a']]) {
      const decision = evaluateAdminAccess('team-management', ctx('ADMIN', organizationId));
      expect(decision).toMatchObject({ allowed: false, status: 403 });
    }
  });

  it('papel desconhecido ou malformado nega sem lançar (nunca 500, nunca ADMIN)', () => {
    for (const role of ['admin', 'SUPER_ADMIN', 'UNVERIFIED', '', null, 100, ['ADMIN'], {}]) {
      expect(() => evaluateAdminAccess('team-management', ctx(role))).not.toThrow();
      expect(evaluateAdminAccess('team-management', ctx(role)).allowed).toBe(false);
    }
  });

  it('superfície não registrada lança no boot, não em runtime silencioso', () => {
    expect(() => evaluateAdminAccess('nao-existe', ctx('ADMIN'))).toThrow(/não registrada/);
    expect(() => adminRouteGuard('nao-existe')).toThrow(/não registrada/);
    expect(getAdminRouteSurface('nao-existe')).toBeUndefined();
  });
});

describe('adminRouteGuard — middleware', () => {
  const run = (surfaceId: string, user: unknown) => {
    const next = vi.fn();
    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    adminRouteGuard(surfaceId)({ user } as never, { status } as never, next);
    return { next, status, json };
  };

  it('permitido chama next e não responde', () => {
    const { next, status } = run('feature-flags-write', { role: 'ADMIN', organizationId: 'org-a' });
    expect(next).toHaveBeenCalledOnce();
    expect(status).not.toHaveBeenCalled();
  });

  it('negado responde 403 padronizado e não chama next', () => {
    const { next, status, json } = run('feature-flags-write', {
      role: 'SDR',
      organizationId: 'org-a',
    });
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(403);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code: 'FORBIDDEN', userRole: 'SDR' }),
    );
  });

  it('anônimo responde 401 e não chama next', () => {
    const { next, status, json } = run('feature-flags-write', null);
    expect(next).not.toHaveBeenCalled();
    expect(status).toHaveBeenCalledWith(401);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code: 'UNAUTHORIZED' }),
    );
  });
});
