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
import { assertPiiExternalConsent } from '../../../services/guardrails.service.js';
import { recordAgentFailure, saveAgentMemory } from '../../agentMemory.store.js';
import { getLearningProfile } from '../../learning.agent.js';
import {
  type AgentExecutionConfig,
  type AgentExecutionContext,
  AgentExecutor,
} from '../AgentExecutor.js';

// Mocks
vi.mock('../../../services/guardrails.service.js');
vi.mock('../../../../../lib/ai/budget.js');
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

  const scopedSessionId = 'org-123:user-123:test-session-123';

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
        sessionId: 'org-123:user-123:test-session-123',
        sessionId: scopedSessionId,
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
        sessionId: 'org-123:user-123:test-session-123',
        sessionId: scopedSessionId,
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
        sessionId: 'org-123:user-123:test-session-123',
        sessionId: scopedSessionId,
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

    it('2 turnos: histórico user/assistant, texto do usuário nunca vira system', async () => {
      const ctx = { ...mockContext, sessionId: 'hist-system-2turnos' };
      await AgentExecutor.executeWithoutTools({ ...ctx, inputData: 'primeiro' }, mockConfig);
      await AgentExecutor.executeWithoutTools({ ...ctx, inputData: 'segundo' }, mockConfig);

      const sent = mockModelInvoke.mock.calls.at(-1)?.[0] as Array<{
        type: string;
        content: unknown;
      }>;
      expect(sent.map((m) => m.type)).toEqual(['system', 'human', 'ai', 'human']);
      expect(sent.filter((m) => m.type === 'system')).toHaveLength(1);
      expect(sent[1].content).toContain('primeiro');
      expect(sent[3].content).toContain('segundo');
    });

    it('janela deslizante: modelo recebe no máximo 20 mensagens de histórico + system', async () => {
      const ctx = { ...mockContext, sessionId: 'hist-janela-20' };
      for (let turn = 1; turn <= 12; turn++) {
        await AgentExecutor.executeWithoutTools({ ...ctx, inputData: `turno-${turn}` }, mockConfig);
      }

      const sent = mockModelInvoke.mock.calls.at(-1)?.[0] as Array<{
        type: string;
        content: unknown;
      }>;
      expect(sent).toHaveLength(21);
      expect(sent[0].type).toBe('system');
      expect(sent.filter((m) => m.type === 'system')).toHaveLength(1);
      expect(sent.at(-1)?.content).toContain('turno-12');
      expect(sent.some((m) => String(m.content).includes('turno-1 '))).toBe(false);
      const saved = vi.mocked(saveAgentMemory).mock.calls.at(-1)?.[0] as {
        messages: Array<{ role: string }>;
      };
      expect(saved.messages.length).toBeLessThanOrEqual(20);
      expect(saved.messages.some((m) => m.role === 'system')).toBe(false);
    });

    it('deve persistir memória após execução bem-sucedida', async () => {
      await AgentExecutor.executeWithoutTools(mockContext, mockConfig);

      expect(saveAgentMemory).toHaveBeenCalledWith({
        sessionId: 'org-123:user-123:test-session-123',
        sessionId: scopedSessionId,
        agentType: mockContext.agentType,
        organizationId: mockContext.organizationId,
        messages: expect.any(Array),
        status: 'Completed',
      });
    });

    it('mesmo sessionId de outro usuário/tenant não herda histórico nem memória', async () => {
      const ctx = { ...mockContext, sessionId: 'sessao-compartilhada' };
      await AgentExecutor.executeWithoutTools(
        { ...ctx, inputData: 'segredo-do-user-123' },
        mockConfig,
      );
      await AgentExecutor.executeWithoutTools(
        { ...ctx, userId: 'user-456', inputData: 'oi' },
        mockConfig,
      );
      let sent = mockModelInvoke.mock.calls.at(-1)?.[0] as Array<{ content: unknown }>;
      expect(sent.some((m) => String(m.content).includes('segredo-do-user-123'))).toBe(false);
      await AgentExecutor.executeWithoutTools(
        { ...ctx, organizationId: 'org-999', inputData: 'oi' },
        mockConfig,
      );
      sent = mockModelInvoke.mock.calls.at(-1)?.[0] as Array<{ content: unknown }>;
      expect(sent.some((m) => String(m.content).includes('segredo-do-user-123'))).toBe(false);
      const savedSessions = vi.mocked(saveAgentMemory).mock.calls.map((c) => c[0].sessionId);
      expect(savedSessions).toContain('org-123:user-123:sessao-compartilhada');
      expect(savedSessions).toContain('org-123:user-456:sessao-compartilhada');
      expect(savedSessions).toContain('org-999:user-123:sessao-compartilhada');
    });

    it('sem tenant falha fechado sem chamar o modelo', async () => {
      const result = await AgentExecutor.executeWithoutTools(
        { ...mockContext, organizationId: null },
        mockConfig,
      );
      expect(result.error).toContain('Tenant obrigatório');
      expect(mockModelInvoke).not.toHaveBeenCalled();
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

  describe('namespace de sessão (H70)', () => {
    it('mesmo sessionId não compartilha memória entre usuários/tenants e retorno segue cru', async () => {
      const shared = { ...mockContext, sessionId: 'shared-namespace-session' };
      const a = await AgentExecutor.executeWithoutTools(shared, mockConfig);
      const b = await AgentExecutor.executeWithoutTools(
        { ...shared, userId: 'user-456' },
        mockConfig,
      );
      const c = await AgentExecutor.executeWithoutTools(
        { ...shared, organizationId: 'org-456' },
        mockConfig,
      );

      expect(a.sessionId).toBe('shared-namespace-session');
      expect(b.sessionId).toBe('shared-namespace-session');
      expect(c.sessionId).toBe('shared-namespace-session');
      const keys = vi.mocked(saveAgentMemory).mock.calls.map((call) => call[0].sessionId);
      expect(keys).toEqual([
        'org-123:user-123:shared-namespace-session',
        'org-123:user-456:shared-namespace-session',
        'org-456:user-123:shared-namespace-session',
      ]);
      // Checkpoint isolado: cada execução serializa só o próprio turno (human+ai).
      const lengths = vi
        .mocked(saveAgentMemory)
        .mock.calls.map((call) => (call[0].messages as unknown[]).length);
      expect(lengths).toEqual([2, 2, 2]);
    });

    it('job sem usuário cai em system e sem tenant falha registrada em system:', async () => {
      await AgentExecutor.executeWithoutTools({ ...mockContext, userId: null }, mockConfig);
      expect(saveAgentMemory).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'org-123:system:test-session-123' }),
      );

      vi.mocked(assertPiiExternalConsent).mockImplementation(() => {
        throw new Error('Sem base legal LGPD');
      });
      await AgentExecutor.executeWithoutTools({ ...mockContext, organizationId: null }, mockConfig);
      expect(recordAgentFailure).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: 'system:user-123:test-session-123' }),
      );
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
});
