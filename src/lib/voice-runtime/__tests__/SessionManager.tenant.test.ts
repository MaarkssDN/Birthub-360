import { describe, expect, it } from 'vitest';
import { SessionManager } from '../SessionManager.js';
import type { AgentRuntimeConfig } from '../types.js';

/**
 * Continuação do resíduo de isolamento (FIX-AUTORIZACAO-3-20261215):
 * `createSession` recebia o tenant real mas gravava
 * `organizationId: 'org_default'` — placeholder compartilhado entre
 * organizações — e aceitava tenant vazio.
 */
const config = { providerLlm: 'test', model: 'test-model' } as AgentRuntimeConfig;

describe('SessionManager.createSession — tenant real, fail-closed', () => {
  it('organizationId é o tenant da sessão, nunca org_default', () => {
    const manager = new SessionManager();
    const session = manager.createSession('agent-1', 'caller-1', config, 'org-a');
    expect(session.tenantId).toBe('org-a');
    expect(session.organizationId).toBe('org-a');
  });

  it('tenant vazio é rejeitado sem criar sessão', () => {
    const manager = new SessionManager();
    expect(() => manager.createSession('agent-1', 'caller-1', config, '')).toThrow(
      'tenantId é obrigatório',
    );
    expect(() => manager.createSession('agent-1', 'caller-1', config, '   ')).toThrow(
      'tenantId é obrigatório',
    );
  });
});
