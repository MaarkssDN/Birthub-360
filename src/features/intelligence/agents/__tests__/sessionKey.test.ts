import { describe, expect, it } from 'vitest';
import {
  buildAgentSessionKey,
  buildScopedAgentSessionKey,
  resolveAgentOrganizationId,
} from '../sessionKey.js';

describe('buildAgentSessionKey (H70)', () => {
  it('monta tenant:user:session e isola mesmo sessionId entre usuários/tenants', () => {
    expect(buildAgentSessionKey('org-a', 'user-a', 'shared')).toBe('org-a:user-a:shared');
    expect(buildAgentSessionKey('org-a', 'user-b', 'shared')).not.toBe(
      buildAgentSessionKey('org-a', 'user-a', 'shared'),
    );
    expect(buildAgentSessionKey('org-b', 'user-a', 'shared')).not.toBe(
      buildAgentSessionKey('org-a', 'user-a', 'shared'),
    );
  });

  it('job sem usuário usa namespace system e espaços são normalizados', () => {
    expect(buildAgentSessionKey(' org-a ', undefined, ' shared ')).toBe('org-a:system:shared');
    expect(buildAgentSessionKey('org-a', '  ', 'shared')).toBe('org-a:system:shared');
  });

  it('sem tenant ou sem sessionId falha fechado', () => {
    expect(() => buildAgentSessionKey(undefined, 'user-a', 'shared')).toThrow('Tenant obrigatório');
    expect(() => buildAgentSessionKey('org-a', 'user-a', '  ')).toThrow('sessionId obrigatório');
  });
});

describe('resolveAgentOrganizationId (H70)', () => {
  it('contexto autenticado vence e divergência é rejeitada', () => {
    expect(resolveAgentOrganizationId('org-a', 'org-a')).toBe('org-a');
    expect(resolveAgentOrganizationId(undefined, 'org-a')).toBe('org-a');
    expect(resolveAgentOrganizationId('org-a', undefined)).toBe('org-a');
    expect(resolveAgentOrganizationId(undefined, undefined)).toBeUndefined();
    expect(() => resolveAgentOrganizationId('org-b', 'org-a')).toThrow(
      'organizationId divergente do tenant autenticado',
    );
  });
});

describe('buildScopedAgentSessionKey (H70)', () => {
  it('com tenant delega para tenant:user:session', () => {
    expect(buildScopedAgentSessionKey('org-a', 'user-a', 'shared')).toBe('org-a:user-a:shared');
    expect(buildScopedAgentSessionKey('org-a', undefined, 'shared')).toBe('org-a:system:shared');
  });

  it('sem tenant usa system:user:session só para registro de falha pré-gate', () => {
    expect(buildScopedAgentSessionKey(undefined, 'user-a', 'shared')).toBe('system:user-a:shared');
    expect(buildScopedAgentSessionKey(null, undefined, ' shared ')).toBe('system:system:shared');
    expect(() => buildScopedAgentSessionKey(undefined, 'user-a', '  ')).toThrow(
      'sessionId obrigatório',
    );
  });
});
