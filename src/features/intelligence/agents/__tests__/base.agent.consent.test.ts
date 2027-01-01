import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

/**
 * AI-007 (parte 2, onda 33): até esta correção, BDR/Closer/CRM (os 3 agentes que estendem
 * `BaseAgent`) enviavam o texto livre da missão — digitado por um operador humano no
 * `SwarmDashboard.tsx` ou construído a partir de dados do Lead pelo scheduler 24/7
 * (`swarmScheduler.service.ts`) — a Groq/OpenAI sem NENHUMA checagem de base legal, ao contrário
 * de SDR/Ops/`AIService.qualifyLead` (já corrigidos, ver `docs/AI-SWARM-GOVERNANCE-AUDIT.md`).
 * Diferente do Ops Agent (que só aplica a trava quando um `leadId` real está em jogo, já que sem
 * ele nunca busca um Contact real), BDR/Closer/CRM não têm nenhum sinal estrutural equivalente —
 * o texto livre pode conter PII de um titular real ou não, sem forma confiável de saber — por isso
 * o gate aqui é incondicional (fail-closed), igual ao resto do enxame quando uma organização não
 * está na allowlist.
 *
 * BDR representa o caminho `runWithTools` (compartilhado com Closer); CRM representa o caminho
 * `run` (StateGraph de turno único, herdado sem override por CRMAgent).
 *
 * Fixture/isolamento (Nina 03, lock nina03-lgpd-consent-fixture): os mocks abaixo são de módulo
 * (hoisted, parciais via importOriginal), não spy tardio no namespace — `AgentExecutor` importa
 * os bindings nomeados `recordAgentFailure`, `getAiModel` e o `buildModelWithFallback` é
 * destructured de import dinâmico, então `vi.spyOn` depois do import pode não interceptar a
 * chamada interna e a asserção virar vacua. Sem o mock, a recusa aguardava a escrita real de
 * auditoria (`recordAgentFailure` → `prisma.agentMemory.upsert`) dentro do relógio do teste e os
 * imports dinâmicos frios de `fallback.util`/`gateway` também caíam dentro do timeout de 15s —
 * os dois primeiros testes estouravam (23,388s/18,519s locais) e os seguintes passavam quentes.
 * Aqui a auditoria continua assertada (chamada com sessão/agente/org), só não escreve em banco
 * real neste teste unitário; guard, timeout de 15s e recusa 403 permanecem intactos.
 */
const mockEnv: Record<string, unknown> = { AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: undefined };
vi.mock('../../../../config/env.js', () => ({ env: mockEnv }));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const mocks = vi.hoisted(() => ({
  recordAgentFailure: vi.fn(async () => undefined),
  buildModelWithFallback: vi.fn(() => {
    throw new Error('buildModelWithFallback não deveria ser montado sem base legal LGPD');
  }),
  getAiModel: vi.fn(() => {
    throw new Error('getAiModel não deveria ser montado sem base legal LGPD');
  }),
}));

vi.mock('../agentMemory.store.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../agentMemory.store.js')>();
  return { ...actual, recordAgentFailure: mocks.recordAgentFailure };
});

vi.mock('../fallback.util.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../fallback.util.js')>();
  return { ...actual, buildModelWithFallback: mocks.buildModelWithFallback };
});

vi.mock('../../../../lib/ai/gateway.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../lib/ai/gateway.js')>();
  return { ...actual, getAiModel: mocks.getAiModel };
});

const { requestContext } = await import('../../../../lib/async-context.js');
const { BDRAgent } = await import('../bdr.agent');
const { CRMAgent } = await import('../crm.agent');
const { PiiConsentRequiredError } = await import('../../services/guardrails.service');

// Aquecimento fora do relógio por teste: BDRAgent.run importa dinamicamente 6 módulos de tools
// antes de chegar ao gate; sem isto, o custo frio dessa cadeia cai dentro do timeout de 15s do
// primeiro teste. É setup, não afrouxa o timeout nem o guard.
beforeAll(async () => {
  await Promise.all([
    import('../../tools/marketResearchTool.js'),
    import('../../tools/playbookTool.js'),
    import('../../tools/crmTools.js'),
    import('../../tools/battlecardTool.js'),
    import('../../tools/advancedCommercialTools.js'),
    import('../../tools/capabilityToolRegistry.js'),
  ]);
}, 60_000);

afterEach(() => {
  mockEnv.AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS = undefined;
  vi.clearAllMocks();
});

describe('BaseAgent — trava de consentimento LGPD (BDR/Closer/CRM)', () => {
  it('BDRAgent.run (caminho runWithTools) bloqueia sem base legal registrada, sem montar nenhum modelo de IA', async () => {
    const agent = new BDRAgent();

    const error = await requestContext
      .run({ tenantId: 'org-sem-consentimento' }, () =>
        agent.run('Dados do lead/empresa para prospecção outbound.'),
      )
      .then(
        () => null,
        (e: unknown) => e,
      );

    // Recusa por falta de base legal propaga (403) em vez de virar 200 com { error }.
    expect(error).toBeInstanceOf(PiiConsentRequiredError);
    expect((error as PiiConsentRequiredError).statusCode).toBe(403);
    expect((error as Error).message).toBe(
      new PiiConsentRequiredError('org-sem-consentimento').message,
    );
    expect(mocks.buildModelWithFallback).not.toHaveBeenCalled();
    expect(mocks.recordAgentFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        agentType: 'BDR',
        organizationId: 'org-sem-consentimento',
        errorMessage: expect.stringContaining('org-sem-consentimento'),
      }),
    );
  }, 15_000);

  it('CRMAgent.run (caminho run/StateGraph) bloqueia sem base legal registrada, sem montar nenhum modelo de IA', async () => {
    const agent = new CRMAgent();

    await expect(
      requestContext.run({ tenantId: 'org-sem-consentimento' }, () =>
        agent.run('Estado atual do deal para diagnóstico.'),
      ),
    ).rejects.toMatchObject({
      name: 'PiiConsentRequiredError',
      statusCode: 403,
      message: expect.stringContaining('org-sem-consentimento'),
    });
    expect(mocks.getAiModel).not.toHaveBeenCalled();
    expect(mocks.recordAgentFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        agentType: 'CRM',
        organizationId: 'org-sem-consentimento',
        errorMessage: expect.stringContaining('org-sem-consentimento'),
      }),
    );
  }, 15_000);

  it('sem organizationId no contexto (fora de requisição autenticada), também bloqueia', async () => {
    const agent = new BDRAgent();

    await expect(
      agent.run('Dados do lead/empresa para prospecção outbound.'),
    ).rejects.toBeInstanceOf(PiiConsentRequiredError);
    expect(mocks.buildModelWithFallback).not.toHaveBeenCalled();
    expect(mocks.recordAgentFailure).toHaveBeenCalledWith(
      expect.objectContaining({ agentType: 'BDR' }),
    );
  });

  it('a trava grava a falha em AgentMemory (status Failed), para o mesmo padrão de auditoria já usado por SDR/Ops', async () => {
    const agent = new CRMAgent();

    await expect(
      requestContext.run({ tenantId: 'org-sem-consentimento' }, () =>
        agent.run('Estado atual do deal para diagnóstico.', 'session-consent-audit'),
      ),
    ).rejects.toBeInstanceOf(PiiConsentRequiredError);

    expect(mocks.recordAgentFailure).toHaveBeenCalledWith({
      sessionId: 'session-consent-audit',
      agentType: 'CRM',
      organizationId: 'org-sem-consentimento',
      errorMessage: expect.stringContaining('org-sem-consentimento'),
    });
  }, 15_000);
});
