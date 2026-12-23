import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * AI-007 (parte 3): até esta correção, o próprio Supervisor do enxame (não os especialistas que ele
 * roteia) enviava `mission` — texto livre que chega cru do corpo de POST /swarm/mission, digitado
 * por um operador humano, e pode conter PII de um titular real — direto a um provedor de IA externo
 * via `supervisorNode`/`finishNode` (getSupervisorLlm/getAiModel), sem NENHUMA checagem de base
 * legal LGPD. Os especialistas individuais (sdrNode/bdrNode/...) já tinham a própria checagem (via
 * BaseAgent ou verificação inline), mas o roteamento do Supervisor em si ficava de fora.
 *
 * Estes testes prova que `executeMission`/`executeMissionStream` bloqueiam ANTES de sequer preparar
 * o checkpointer Postgres ou invocar o grafo — nenhuma chamada de rede/banco acontece quando a
 * organização não tem base legal registrada.
 */
const mockEnv: Record<string, unknown> = { AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: undefined };
vi.mock('../../../../config/env.js', () => ({ env: mockEnv }));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const { requestContext } = await import('../../../../lib/async-context.js');
const { SwarmOrchestrator, buildSwarmThreadId } = await import('../supervisor.agent');
const { PiiConsentRequiredError } = await import('../../services/guardrails.service');
const checkpointerModule = await import('../../../../lib/ai/checkpointer.js');

afterEach(() => {
  mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
  vi.restoreAllMocks();
});

describe('SwarmOrchestrator — trava de consentimento LGPD', () => {
  it('executeMission rejeita sem base legal registrada, sem preparar o checkpointer', async () => {
    const ensureSpy = vi.spyOn(checkpointerModule, 'ensureCheckpointerReady');
    const orchestrator = new SwarmOrchestrator();

    await expect(
      requestContext.run({ tenantId: 'org-sem-consentimento', userId: 'user-1' }, () =>
        orchestrator.executeMission('Qualifique o lead da Transportadora ABC.'),
      ),
    ).rejects.toThrow(new PiiConsentRequiredError('org-sem-consentimento').message);

    expect(ensureSpy).not.toHaveBeenCalled();
  });

  it('executeMissionStream rejeita sem base legal registrada, sem emitir nenhum evento', async () => {
    const ensureSpy = vi.spyOn(checkpointerModule, 'ensureCheckpointerReady');
    const orchestrator = new SwarmOrchestrator();
    const onChunk = vi.fn();

    await expect(
      requestContext.run({ tenantId: 'org-sem-consentimento', userId: 'user-1' }, () =>
        orchestrator.executeMissionStream(
          'Qualifique o lead da Transportadora ABC.',
          'session-x',
          onChunk,
        ),
      ),
    ).rejects.toThrow(new PiiConsentRequiredError('org-sem-consentimento').message);

    expect(ensureSpy).not.toHaveBeenCalled();
    expect(onChunk).not.toHaveBeenCalled();
  });
});

describe('buildSwarmThreadId — isolamento intra-tenant', () => {
  it('mesmo sessionId de usuários diferentes do mesmo tenant gera checkpoints diferentes', () => {
    const a = buildSwarmThreadId('org-1', 'user-a', 'copilot-crm-123');
    const b = buildSwarmThreadId('org-1', 'user-b', 'copilot-crm-123');
    expect(a).not.toBe(b);
    expect(a).toBe('org-1:user-a:copilot-crm-123');
  });

  it('mesmo usuário e sessionId mantém o checkpoint (continuidade da conversa)', () => {
    expect(buildSwarmThreadId('org-1', 'user-a', 's1')).toBe(
      buildSwarmThreadId('org-1', 'user-a', 's1'),
    );
  });
});

describe('buildSwarmThreadId — fallback fail-closed', () => {
  it('rejeita tenant ou usuário ausente/vazio em vez de checkpoint compartilhado', () => {
    expect(() => buildSwarmThreadId(undefined, 'user-a', 's1')).toThrow(/tenant/i);
    expect(() => buildSwarmThreadId('org-1', undefined, 's1')).toThrow(/usuário|user/i);
    expect(() => buildSwarmThreadId(' ', 'user-a', 's1')).toThrow(/tenant/i);
    expect(() => buildSwarmThreadId('org-1', ' ', 's1')).toThrow(/usuário|user/i);
  });
});
