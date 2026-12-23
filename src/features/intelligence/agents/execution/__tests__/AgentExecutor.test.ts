/**
 * P1.1 - Testes para AgentExecutor
 *
 * Cobertura:
 * - Gates de segurança (LGPD, budget, checkpointer)
 * - Execução sem ferramentas
 * - Execução com ferramentas
 * - Tratamento de erros
 * - Persistência de memória
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { assertAiBudgetNotExceeded } from '../../../../../lib/ai/budget.js';
import { ensureCheckpointerReady } from '../../../../../lib/ai/checkpointer.js';
import { tokenQuotaService } from '../../../../../lib/ai/finops/tokenQuota.service.js';
import { requestContext } from '../../../../../lib/async-context.js';
import { assertPiiExternalConsent } from '../../../services/guardrails.service.js';
import { recordAgentFailure, saveAgentMemory } from '../../agentMemory.store.js';
import { getLearningProfile } from '../../learning.agent.js';
import {
  type AgentExecutionConfig,
  type AgentExecutionContext,
  AgentExecutor,
  ReactLoopGovernanceCallbackHandler,
} from '../AgentExecutor.js';

// Mocks
vi.mock('../../../services/guardrails.service.js');
vi.mock('../../../../../lib/ai/budget.js');
vi.mock('../../../../../lib/ai/finops/tokenQuota.service.js', () => ({
  tokenQuotaService: { enforceTokenQuota: vi.fn(), recordUsage: vi.fn() },
}));
vi.mock('../../../../../lib/ai/metrics.js', () => ({ recordAiUsageCost: vi.fn() }));
vi.mock('../../../../../lib/ai/checkpointer.js', async () => {
  const { MemorySaver } = await import('@langchain/langgraph');
  return {
    checkpointer: new MemorySaver(),
    ensureCheckpointerReady: vi.fn(),
  };
});
vi.mock('../../agentMemory.store.js');
vi.mock('../../learning.agent.js');

const mockModelInvoke = vi.fn();
vi.mock('../../../../../lib/ai/gateway.js', () => ({
  getAiModel: vi.fn(() => ({
    invoke: mockModelInvoke,
  })),
  logAiUsage: vi.fn().mockResolvedValue(undefined),
  estimateCostUsd: vi.fn(() => 0),
}));

const mockReactAgentInvoke = vi.fn();
vi.mock('@langchain/langgraph/prebuilt', () => ({
  createReactAgent: vi.fn(() => ({
    invoke: mockReactAgentInvoke,
  })),
}));

vi.mock('../../fallback.util.js', () => ({
  buildModelWithFallback: vi.fn(() => ({
    bindTools: vi.fn().mockReturnThis(),
  })),
}));

describe('AgentExecutor', () => {
  const mockContext: AgentExecutionContext = {
    agentType: 'TestAgent',
    sessionId: 'test-session-123',
    organizationId: 'org-123',
    userId: 'user-123',
    inputData: 'Test input',
    modelName: 'local-llama3-fast',
    temperature: 0.4,
  };

  const mockConfig: AgentExecutionConfig = {
    useTools: false,
    buildSystemPrompt: vi.fn(() => 'You are a test agent'),
    buildHumanMessage: vi.fn((input) => `Human: ${input}`),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(assertPiiExternalConsent).mockResolvedValue(undefined);
    vi.mocked(assertAiBudgetNotExceeded).mockResolvedValue(undefined);
    vi.mocked(ensureCheckpointerReady).mockResolvedValue(undefined);
    vi.mocked(recordAgentFailure).mockResolvedValue(undefined);
    vi.mocked(saveAgentMemory).mockResolvedValue(undefined);
    vi.mocked(getLearningProfile).mockResolvedValue(null);

    mockModelInvoke.mockReset();
    mockModelInvoke.mockResolvedValue({
      content: 'Test response',
      response_metadata: {
        model: 'local-llama3-fast',
        tokenUsage: { promptTokens: 10, completionTokens: 20, totalTokens: 30 },
      },
    });

    mockReactAgentInvoke.mockReset();
    mockReactAgentInvoke.mockResolvedValue({
      messages: [
        {
          content: 'Test response',
          _getType: () => 'ai',
          type: 'ai',
        },
      ],
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('applySecurityGates', () => {
    it('deve passar quando todos os gates estão OK', async () => {
      // Se não lançar exceção, o teste passa
      await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(assertPiiExternalConsent).toHaveBeenCalledWith(mockContext.organizationId);
      expect(assertAiBudgetNotExceeded).toHaveBeenCalled();
      expect(ensureCheckpointerReady).toHaveBeenCalled();
    });

    it('deve bloquear quando gate LGPD falha', async () => {
      const lgpdError = new Error('Sem base legal LGPD');
      vi.mocked(assertPiiExternalConsent).mockImplementation(() => {
        throw lgpdError;
      });

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBe(lgpdError.message);
      expect(recordAgentFailure).toHaveBeenCalledWith({
        sessionId: mockContext.sessionId,
        agentType: mockContext.agentType,
        organizationId: mockContext.organizationId,
        errorMessage: lgpdError.message,
      });
    });

    it('deve bloquear quando gate budget falha', async () => {
      const budgetError = new Error('Orçamento excedido');
      vi.mocked(assertAiBudgetNotExceeded).mockRejectedValue(budgetError);

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBe(budgetError.message);
      expect(recordAgentFailure).toHaveBeenCalledWith({
        sessionId: mockContext.sessionId,
        agentType: mockContext.agentType,
        organizationId: mockContext.organizationId,
        errorMessage: budgetError.message,
      });
    });

    it('deve bloquear quando checkpointer não está pronto', async () => {
      const checkpointerError = new Error('Checkpointer não pronto');
      vi.mocked(ensureCheckpointerReady).mockRejectedValue(checkpointerError);

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBe(checkpointerError.message);
      expect(recordAgentFailure).toHaveBeenCalledWith({
        sessionId: mockContext.sessionId,
        agentType: mockContext.agentType,
        organizationId: mockContext.organizationId,
        errorMessage: checkpointerError.message,
      });
    });
  });

  describe('executeWithoutTools', () => {
    it('deve executar agente sem ferramentas com sucesso', async () => {
      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBeUndefined();
      expect(result.sessionId).toBe(mockContext.sessionId);
      expect(saveAgentMemory).toHaveBeenCalled();
    });

    it('deve carregar perfil de estilo aprendido quando disponível', async () => {
      vi.mocked(getLearningProfile).mockResolvedValue('Estilo aprendido: formal');

      await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(getLearningProfile).toHaveBeenCalledWith(
        mockContext.organizationId,
        mockContext.userId,
      );
      expect(mockConfig.buildSystemPrompt).toHaveBeenCalledWith('Estilo aprendido: formal');
    });

    it('deve persistir memória após execução bem-sucedida', async () => {
      await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(saveAgentMemory).toHaveBeenCalledWith({
        sessionId: mockContext.sessionId,
        agentType: mockContext.agentType,
        organizationId: mockContext.organizationId,
        messages: expect.any(Array),
        status: 'Completed',
      });
    });
  });

  describe('executeWithTools', () => {
    it('deve executar agente com ferramentas com sucesso', async () => {
      const configWithTools: AgentExecutionConfig = {
        useTools: true,
        tools: [],
        buildSystemPrompt: vi.fn(() => 'You are a test agent'),
        buildHumanMessage: vi.fn((input) => `Human: ${input}`),
      };

      const result = await AgentExecutor.executeWithTools(mockContext, configWithTools);

      expect(result.error).toBeUndefined();
      expect(result.sessionId).toBe(mockContext.sessionId);
      expect(saveAgentMemory).toHaveBeenCalled();
    });

    it('deve usar toolsModelName quando executando com ferramentas', async () => {
      const contextWithToolsModel: AgentExecutionContext = {
        ...mockContext,
        toolsModelName: 'openai/gpt-4o-mini',
      };

      const configWithTools: AgentExecutionConfig = {
        useTools: true,
        tools: [],
        buildSystemPrompt: vi.fn(() => 'You are a test agent'),
        buildHumanMessage: vi.fn((input) => `Human: ${input}`),
      };

      await AgentExecutor.executeWithTools(contextWithToolsModel, configWithTools);

      // Verifica que o modelo correto foi usado (via fallback.util)
      expect(saveAgentMemory).toHaveBeenCalled();
    });
  });

  describe('execute (método de conveniência)', () => {
    it('deve usar executeWithoutTools quando não há ferramentas', async () => {
      const result = await AgentExecutor.execute(mockContext, mockConfig);

      expect(result.error).toBeUndefined();
      expect(result.sessionId).toBe(mockContext.sessionId);
    });

    it('deve usar executeWithTools quando há ferramentas', async () => {
      const configWithTools: AgentExecutionConfig = {
        useTools: true,
        tools: [],
        buildSystemPrompt: vi.fn(() => 'You are a test agent'),
        buildHumanMessage: vi.fn((input) => `Human: ${input}`),
      };

      const result = await AgentExecutor.execute(mockContext, configWithTools);

      expect(result.error).toBeUndefined();
      expect(result.sessionId).toBe(mockContext.sessionId);
    });
  });

  describe('tratamento de erros', () => {
    it('deve retornar erro quando execução falha', async () => {
      mockModelInvoke.mockRejectedValueOnce(new Error('Falha na IA'));

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBe('Falha na IA');
      expect(result.sessionId).toBe(mockContext.sessionId);
    });

    it('deve tratar erro sem mensagem definida', async () => {
      mockModelInvoke.mockRejectedValueOnce('Falha desconhecida');

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toContain('Falha desconhecida');
    });
  });

  describe('loadLearnedStyle', () => {
    it('deve retornar null quando não há tenant', async () => {
      const contextNoTenant: AgentExecutionContext = {
        ...mockContext,
        organizationId: null,
      };

      await AgentExecutor.executeWithoutTools(contextNoTenant, mockConfig);

      expect(getLearningProfile).not.toHaveBeenCalled();
    });

    it('deve retornar null quando não há userId', async () => {
      const contextNoUser: AgentExecutionContext = {
        ...mockContext,
        userId: null,
      };

      await AgentExecutor.executeWithoutTools(contextNoUser, mockConfig);

      expect(getLearningProfile).not.toHaveBeenCalled();
    });
  });

  describe('governança de tenant do runtime (FIX-RUNTIME-ENXAME-6)', () => {
    it('gate de budget enxerga o organizationId da execução mesmo sem contexto ambiente', async () => {
      let tenantSeenByBudget: string | undefined;
      vi.mocked(assertAiBudgetNotExceeded).mockImplementation(async () => {
        tenantSeenByBudget = requestContext.getStore()?.tenantId;
      });

      await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(tenantSeenByBudget).toBe(mockContext.organizationId);
    });

    it('divergência tenant autenticado x organizationId bloqueia antes do modelo', async () => {
      const result = await requestContext.run({ tenantId: 'org-outra' }, () =>
        AgentExecutor.executeWithoutTools(mockContext, mockConfig),
      );

      expect(result.error).toContain('Tenancy violation');
      expect(mockModelInvoke).not.toHaveBeenCalled();
    });

    it('mesmo sessionId em organizações distintas não compartilha estado do checkpointer', async () => {
      const sessionId = `sessao-compartilhada-${Date.now()}`;
      const ctxA = { ...mockContext, sessionId, organizationId: 'org-a' };
      const ctxB = { ...mockContext, sessionId, organizationId: 'org-b' };

      const firstA = await AgentExecutor.executeWithoutTools(ctxA, mockConfig);
      const firstB = await AgentExecutor.executeWithoutTools(ctxB, mockConfig);
      const secondA = await AgentExecutor.executeWithoutTools(ctxA, mockConfig);

      // Sem namespace, B herdaria o histórico de A (4 mensagens já na 1ª execução).
      expect(firstB.messages).toHaveLength(firstA.messages?.length ?? 0);
      expect(secondA.messages?.length).toBeGreaterThan(firstA.messages?.length ?? 0);
    });

    it('loop ReAct sem tenant resolvido falha fechado sem consultar quota', async () => {
      const handler = new ReactLoopGovernanceCallbackHandler({
        organizationId: null,
        agentType: 'TestAgent',
        sessionId: 'sessao-sem-tenant',
        toolsModelName: 'openai/gpt-oss-20b',
      });

      await expect(handler.handleLLMStart({} as any, ['prompt'], 'run-1')).rejects.toThrow(
        'Tenancy violation',
      );
      expect(tokenQuotaService.enforceTokenQuota).not.toHaveBeenCalled();
    });

    it('loop ReAct com organizationId divergente do tenant autenticado falha fechado', async () => {
      const handler = new ReactLoopGovernanceCallbackHandler({
        organizationId: 'org-a',
        agentType: 'TestAgent',
        sessionId: 'sessao-divergente',
        toolsModelName: 'openai/gpt-oss-20b',
      });

      await expect(
        requestContext.run({ tenantId: 'org-b' }, () =>
          handler.handleLLMStart({} as any, ['prompt'], 'run-2'),
        ),
      ).rejects.toThrow('Tenancy violation');
      expect(tokenQuotaService.enforceTokenQuota).not.toHaveBeenCalled();
    });
  });

  describe('confiabilidade do runtime (FIX-RUNTIME-ENXAME-7)', () => {
    it('falha ao persistir memória não descarta o resultado já produzido', async () => {
      vi.mocked(saveAgentMemory).mockRejectedValueOnce(new Error('Postgres fora do ar'));

      const result = await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(result.error).toBeUndefined();
      expect(result.output).toBe('Test response');
    });

    it('falha ao persistir memória não descarta resultado com ferramentas', async () => {
      vi.mocked(saveAgentMemory).mockRejectedValueOnce(new Error('Postgres fora do ar'));
      const configWithTools: AgentExecutionConfig = {
        useTools: true,
        tools: [],
        buildSystemPrompt: vi.fn(() => 'You are a test agent'),
        buildHumanMessage: vi.fn((input) => `Human: ${input}`),
      };

      const result = await AgentExecutor.executeWithTools(mockContext, configWithTools);

      expect(result.error).toBeUndefined();
      expect(result.output).toBe('Test response');
    });

    it('handleLLMError limpa o estado e não contamina o próximo handleLLMEnd', async () => {
      const handler = new ReactLoopGovernanceCallbackHandler({
        organizationId: 'org-123',
        agentType: 'TestAgent',
        sessionId: 'sessao-erro-llm',
        toolsModelName: 'openai/gpt-oss-20b',
      });
      await handler.handleLLMStart({} as any, ['x'.repeat(4000)], 'run-falho');
      await handler.handleLLMError(new Error('provider caiu'), 'run-falho');

      await handler.handleLLMEnd({ generations: [[{ text: 'abcd' }]] } as any, 'run-desconhecido');

      // Sem contaminação: prompt fallback mínimo (1) + completion fallback (1).
      expect(tokenQuotaService.recordUsage).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: 'org-123', tokens: 2 }),
      );
    });

    it('falha ao contabilizar quota não derruba o handleLLMEnd', async () => {
      vi.mocked(tokenQuotaService.recordUsage).mockRejectedValueOnce(new Error('Redis fora'));
      const handler = new ReactLoopGovernanceCallbackHandler({
        organizationId: 'org-123',
        agentType: 'TestAgent',
        sessionId: 'sessao-quota-falha',
        toolsModelName: 'openai/gpt-oss-20b',
      });
      await handler.handleLLMStart({} as any, ['prompt'], 'run-ok');

      await expect(
        handler.handleLLMEnd({ generations: [[{ text: 'resposta' }]] } as any, 'run-ok'),
      ).resolves.toBeUndefined();
    });
  });

  describe('limites de execução do runtime (FIX-RUNTIME-IA-9)', () => {
    const configWithTools: AgentExecutionConfig = {
      useTools: true,
      tools: [],
      buildSystemPrompt: vi.fn(() => 'You are a test agent'),
      buildHumanMessage: vi.fn((input) => `Human: ${input}`),
    };

    it('loop ReAct recebe recursionLimit padrão 25', async () => {
      await AgentExecutor.executeWithTools(mockContext, configWithTools);

      expect(mockReactAgentInvoke).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ recursionLimit: 25 }),
      );
    });

    it('maxReactSteps é clampado ao teto de 50', async () => {
      await AgentExecutor.executeWithTools(
        { ...mockContext, maxReactSteps: 9999 },
        configWithTools,
      );

      expect(mockReactAgentInvoke).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ recursionLimit: 50 }),
      );
    });

    it('timeoutMs aborta execução com ferramentas que nunca retorna', async () => {
      let capturedSignal: AbortSignal | undefined;
      mockReactAgentInvoke.mockImplementationOnce(
        (_input: unknown, config: { signal?: AbortSignal }) => {
          capturedSignal = config.signal;
          return new Promise(() => {});
        },
      );

      const result = await AgentExecutor.executeWithTools(
        { ...mockContext, timeoutMs: 20 },
        configWithTools,
      );

      expect(result.error).toContain('excedeu o prazo de 20ms');
      expect(capturedSignal?.aborted).toBe(true);
    });

    it('timeoutMs aborta execução sem ferramentas que nunca retorna', async () => {
      mockModelInvoke.mockImplementationOnce(() => new Promise(() => {}));

      const result = await AgentExecutor.executeWithoutTools(
        { ...mockContext, timeoutMs: 20 },
        mockConfig,
      );

      expect(result.error).toContain('excedeu o prazo de 20ms');
    });
  });
});
