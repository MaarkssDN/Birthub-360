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

const { requestContext, TenantContextMissingError } = await import(
  '../../../../lib/async-context.js'
);
const { SwarmOrchestrator } = await import('../supervisor.agent');
const { PiiConsentRequiredError } = await import('../../services/guardrails.service');
const checkpointerModule = await import('../../../../lib/ai/checkpointer.js');
const { logger } = await import('../../../../lib/logger.js');

afterEach(() => {
  mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
  vi.restoreAllMocks();
});

describe('SwarmOrchestrator — trava de consentimento LGPD', () => {
  it('executeMission rejeita sem base legal registrada, sem preparar o checkpointer', async () => {
    const ensureSpy = vi.spyOn(checkpointerModule, 'ensureCheckpointerReady');
    const orchestrator = new SwarmOrchestrator();

    await expect(
      requestContext.run({ tenantId: 'org-sem-consentimento' }, () =>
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
      requestContext.run({ tenantId: 'org-sem-consentimento' }, () =>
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

  it('sem tenant no contexto, rejeita antes do checkpointer mesmo com consentimento *', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    const ensureSpy = vi.spyOn(checkpointerModule, 'ensureCheckpointerReady');
    const orchestrator = new SwarmOrchestrator();
    const onChunk = vi.fn();

    await expect(orchestrator.executeMission('Missão sem tenant.')).rejects.toBeInstanceOf(
      TenantContextMissingError,
    );
    await expect(
      orchestrator.executeMissionStream('Missão sem tenant.', 'session-x', onChunk),
    ).rejects.toBeInstanceOf(TenantContextMissingError);

    expect(ensureSpy).not.toHaveBeenCalled();
    expect(onChunk).not.toHaveBeenCalled();
    // Recusa observável sem vazar id de organização (ressalva R2 do G4).
    expect(logger.warn).toHaveBeenCalledWith(
      { event: 'swarm_tenant_refused', reason: 'missing' },
      'Swarm mission refused',
    );
    expect(JSON.stringify(vi.mocked(logger.warn).mock.calls)).not.toContain('org-');
  });

  it('kill switch por org recusa missão/stream antes do checkpointer', async () => {
    mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = '*';
    const previous = process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
    process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = 'org-desligada';
    const ensureSpy = vi.spyOn(checkpointerModule, 'ensureCheckpointerReady');
    const orchestrator = new SwarmOrchestrator();
    const onChunk = vi.fn();
    try {
      await expect(
        requestContext.run({ tenantId: 'org-desligada' }, () =>
          orchestrator.executeMission('Missão desligada.'),
        ),
      ).rejects.toThrow('Swarm runtime disabled for this organization');
      await expect(
        requestContext.run({ tenantId: 'org-desligada' }, () =>
          orchestrator.executeMissionStream('Missão desligada.', 'session-x', onChunk),
        ),
      ).rejects.toThrow('Swarm runtime disabled for this organization');
    } finally {
      if (previous === undefined) delete process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS;
      else process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS = previous;
    }
    expect(ensureSpy).not.toHaveBeenCalled();
    expect(onChunk).not.toHaveBeenCalled();
  });
});
