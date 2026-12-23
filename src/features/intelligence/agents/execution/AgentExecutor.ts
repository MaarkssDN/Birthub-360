/**
 * P1.1 - AgentExecutor Unificado
 *
 * Facade unificado para execução de agentes de IA.
 * Centraliza: LGPD gate, budget check, checkpointer, fallback, memory, logging.
 * Remove duplicação entre BaseAgent.run() e BaseAgent.runWithTools().
 *
 * Responsável por:
 * - Aplicar todos os gates de segurança (LGPD, budget, etc.)
 * - Configurar checkpointer (PostgresSaver por padrão)
 * - Gerenciar fallback de providers
 * - Persistir memória de execução
 * - Registrar falhas e telemetria
 *
 * Design:
 * - Single source of truth para execução de agentes
 * - Gates aplicados uniformemente em todos os caminhos
 * - Extensível para novos gates futuros
 * - Compatível com BaseAgent existente (migration path)
 */

import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { Serialized } from '@langchain/core/load/serializable';
import { AIMessage, type BaseMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import type { LLMResult } from '@langchain/core/outputs';
import type { StructuredToolInterface } from '@langchain/core/tools';
import { MessagesAnnotation, StateGraph } from '@langchain/langgraph';
import { assertAiBudgetNotExceeded } from '../../../../lib/ai/budget.js';
import { checkpointer, ensureCheckpointerReady } from '../../../../lib/ai/checkpointer.js';
import { tokenQuotaService } from '../../../../lib/ai/finops/tokenQuota.service.js';
import { estimateCostUsd, getAiModel, logAiUsage } from '../../../../lib/ai/gateway.js';
import { recordAiUsageCost } from '../../../../lib/ai/metrics.js';
import { requestContext } from '../../../../lib/async-context.js';
import { logger } from '../../../../lib/logger.js';
import { PiiConsentRequiredError } from '../../../../shared/services/aiPiiConsent.service.js';
import { assertPiiExternalConsent } from '../../services/guardrails.service.js';
import { recordAgentFailure, saveAgentMemory } from '../agentMemory.store.js';
import { getLearningProfile } from '../learning.agent.js';
import {
  AGENT_EXECUTION_DEADLINE_MS,
  AGENT_RECURSION_LIMIT,
  wrapToolsWithTimeout,
} from './toolTimeout.js';
import { buildScopedAgentSessionKey } from '../sessionKey.js';

export interface SerializedMessage {
  role: string;
  content: string;
}

/** Janela deslizante do histórico conversacional (mesmo teto de agent.service.ts): só as
 *  últimas 20 mensagens user/assistant vão ao modelo e à memória serializada. O system
 *  prompt é sempre fresco, injetado na chamada — nunca persiste no histórico nem é
 *  herdado de turno anterior (AUDIT-COPILOTO-20261215). */
export const AGENT_HISTORY_WINDOW = 20;

function windowHistory<T extends { type: string }>(messages: T[]): T[] {
  return messages.filter((m) => m.type !== 'system').slice(-AGENT_HISTORY_WINDOW);
}

export interface AgentExecutionContext {
  agentType: string;
  sessionId: string;
  organizationId?: string | null;
  userId?: string | null;
  inputData: string;
  modelName?: string;
  temperature?: number;
  toolsModelName?: string;
}

export interface AgentExecutionConfig {
  useTools?: boolean;
  tools?: StructuredToolInterface[];
  buildSystemPrompt: (learnedStyle: string | null) => string;
  buildHumanMessage: (input: string) => string;
}

/**
 * Chave interna de checkpoint/memória: tenant + usuário autenticado + sessionId do cliente.
 * O sessionId cru nunca é chave: outro usuário (ou tenant) que reutilize/adivinhe o mesmo
 * valor não herda histórico nem sobrescreve a memória alheia. Sem tenant falha fechado;
 * sem usuário (job interno/scheduler) cai no namespace 'system', inalcançável via HTTP
 * porque o userId vem sempre da sessão autenticada.
 */
export function buildAgentSessionKey(
  organizationId: string | null | undefined,
  userId: string | null | undefined,
  sessionId: string,
): string {
  const tenant = organizationId?.trim();
  if (!tenant) throw new Error('Tenant obrigatório para executar agente.');
  const user = userId?.trim() || 'system';
  const session = sessionId?.trim();
  if (!session) throw new Error('sessionId obrigatório para executar agente.');
  return `${tenant}:${user}:${session}`;
}

export interface AgentExecutionResult {
  sessionId: string;
  output?: string;
  error?: string;
  messages?: SerializedMessage[];
}

/**
 * Gates de segurança aplicados antes da execução de qualquer agente.
 * Todos os gates devem ser fail-closed (bloqueiam se não passarem).
 */
async function applySecurityGates(context: AgentExecutionContext): Promise<void> {
  const { agentType, sessionId, organizationId } = context;
  // Falha de gate é registrada na chave namespaceada (tenant:user:session), nunca no
  // sessionId cru — mesma fonte única de Ops/SDR/supervisor (sessionKey.ts).
  const scopedSessionId = buildScopedAgentSessionKey(organizationId, context.userId, sessionId);

  // Gate 1: LGPD - consentimento para enviar PII a provedores externos
  try {
    assertPiiExternalConsent(organizationId);
  } catch (error: any) {
    const message = (error as Error).message;
    logger.warn(
      { err: error, sessionId, agentType, organizationId },
      `Agente ${agentType} bloqueado: sem base legal LGPD registrada para enviar dado pessoal a provedor de IA externo.`,
    );
    await recordAgentFailure({
      sessionId: scopedSessionId,
      agentType,
      organizationId,
      errorMessage: message,
    });
    // Mantém o tipo (403): a recusa por falta de base legal não pode virar Error genérico.
    if (error instanceof PiiConsentRequiredError) throw error;
    throw new Error(message);
  }

  // Gate 2: Budget - orçamento mensal de IA (global + por organização)
  try {
    await assertAiBudgetNotExceeded();
  } catch (error: any) {
    const message = (error as Error).message;
    logger.warn(
      { err: error, sessionId, agentType, organizationId },
      `Agente ${agentType} bloqueado: orçamento de IA excedido.`,
    );
    await recordAgentFailure({
      sessionId: scopedSessionId,
      agentType,
      organizationId,
      errorMessage: message,
    });
    throw new Error(message);
  }

  // Gate 3: Checkpointer - garante que tabelas do LangGraph existem
  try {
    await ensureCheckpointerReady();
  } catch (error: any) {
    const message = (error as Error).message;
    logger.error(
      { err: error, sessionId, agentType, organizationId },
      `Agente ${agentType} bloqueado: checkpointer LangGraph não está pronto.`,
    );
    await recordAgentFailure({
      sessionId: scopedSessionId,
      agentType,
      organizationId,
      errorMessage: message,
    });
    throw new Error(message);
  }
}

/**
 * Callback handler de governança FinOps/Quota/Telemetria para cada iteração de LLM no loop ReAct.
 *
 * DEBT-0012: como `executeWithTools` executa o loop ReAct via `createReactAgent` + `buildModelWithFallback`
 * (fora de `getAiModel().invoke()`), cada chamada individual ao LLM dentro do loop deve validar
 * quota de tokens e orçamento antes da inferência (`handleLLMStart` / `handleChatModelStart`) e
 * contabilizar uso incremental, custo e `AILog` ao término de cada geração (`handleLLMEnd`).
 */
export class ReactLoopGovernanceCallbackHandler extends BaseCallbackHandler {
  name = 'ReactLoopGovernanceCallbackHandler';

  private readonly runStartState = new Map<
    string,
    { startedAt: number; estimatedPromptTokens: number }
  >();
  private lastRunState: { startedAt: number; estimatedPromptTokens: number } | null = null;

  constructor(
    private readonly options: {
      organizationId?: string | null;
      agentType: string;
      sessionId: string;
      toolsModelName: string;
    },
  ) {
    super({ raiseError: true, _awaitHandler: true });
    this.raiseError = true;
    this.awaitHandlers = true;
  }

  private resolveOrganizationId(): string | null {
    return this.options.organizationId ?? requestContext.getStore()?.tenantId ?? null;
  }

  override async handleChatModelStart(
    llm: Serialized,
    messages: BaseMessage[][],
    runId: string,
  ): Promise<void> {
    const prompts = messages.map((group) =>
      group
        .map((m) => (typeof m?.content === 'string' ? m.content : JSON.stringify(m?.content ?? '')))
        .join('\n'),
    );
    await this.handleLLMStart(llm, prompts, runId);
  }

  override async handleLLMStart(
    _llm: Serialized,
    prompts: string[],
    runId?: string,
  ): Promise<void> {
    const promptText = Array.isArray(prompts) ? prompts.join('\n') : String(prompts ?? '');
    const estimatedPromptTokens = Math.max(1, Math.ceil(promptText.length / 4));
    const state = { startedAt: Date.now(), estimatedPromptTokens };
    if (runId) {
      this.runStartState.set(runId, state);
    }
    this.lastRunState = state;

    const effectiveOrgId = this.resolveOrganizationId();

    const enforceIterationGates = async (): Promise<void> => {
      if (effectiveOrgId) {
        await tokenQuotaService.enforceTokenQuota({
          organizationId: effectiveOrgId,
          requestedModel: this.options.toolsModelName,
          estimatedTokens: estimatedPromptTokens,
        });
      }
      await assertAiBudgetNotExceeded();
    };

    try {
      const activeTenantId = requestContext.getStore()?.tenantId;
      if (effectiveOrgId && activeTenantId !== effectiveOrgId) {
        await requestContext.run(
          { ...(requestContext.getStore() ?? {}), tenantId: effectiveOrgId },
          enforceIterationGates,
        );
      } else {
        await enforceIterationGates();
      }
    } catch (error: any) {
      const message =
        error instanceof Error
          ? error.message
          : `Quota ou orçamento de IA excedido no Agente ${this.options.agentType}.`;
      logger.warn(
        {
          err: error,
          sessionId: this.options.sessionId,
          agentType: this.options.agentType,
          organizationId: effectiveOrgId,
        },
        `Agente ${this.options.agentType} abortado durante loop ReAct: quota ou orçamento de IA excedido.`,
      );
      await recordAgentFailure({
        sessionId: this.options.sessionId,
        agentType: this.options.agentType,
        organizationId: effectiveOrgId,
        errorMessage: message,
      });
      throw error;
    }
  }

  override async handleLLMEnd(output: LLMResult, runId?: string): Promise<void> {
    const startState = (runId ? this.runStartState.get(runId) : undefined) ?? this.lastRunState;
    if (runId) {
      this.runStartState.delete(runId);
    }
    const latencyMs = startState ? Math.max(0, Date.now() - startState.startedAt) : 0;
    const fallbackPromptTokens = startState?.estimatedPromptTokens ?? 1;

    const firstGen = output?.generations?.[0]?.[0] as
      | {
          text?: string;
          generationInfo?: Record<string, any>;
          message?: {
            content?: unknown;
            usage_metadata?: {
              input_tokens?: number;
              output_tokens?: number;
              total_tokens?: number;
            };
            response_metadata?: Record<string, any>;
          };
        }
      | undefined;

    const llmTokenUsage =
      output?.llmOutput?.tokenUsage ??
      output?.llmOutput?.estimatedTokenUsage ??
      output?.llmOutput?.usage ??
      firstGen?.message?.response_metadata?.tokenUsage ??
      firstGen?.message?.response_metadata?.usage ??
      firstGen?.generationInfo?.tokenUsage ??
      firstGen?.generationInfo?.usage;

    const usageMeta = firstGen?.message?.usage_metadata;

    const rawPromptTokens =
      llmTokenUsage?.promptTokens ?? llmTokenUsage?.prompt_tokens ?? usageMeta?.input_tokens;

    const rawCompletionTokens =
      llmTokenUsage?.completionTokens ??
      llmTokenUsage?.completion_tokens ??
      usageMeta?.output_tokens;

    const rawTotalTokens =
      llmTokenUsage?.totalTokens ?? llmTokenUsage?.total_tokens ?? usageMeta?.total_tokens;

    const completionText =
      typeof firstGen?.text === 'string' && firstGen.text.length > 0
        ? firstGen.text
        : typeof firstGen?.message?.content === 'string'
          ? firstGen.message.content
          : JSON.stringify(firstGen?.message?.content ?? '');
    const fallbackCompletionTokens = Math.max(1, Math.ceil(completionText.length / 4));

    const promptTokens =
      typeof rawPromptTokens === 'number' && Number.isFinite(rawPromptTokens)
        ? rawPromptTokens
        : fallbackPromptTokens;
    const completionTokens =
      typeof rawCompletionTokens === 'number' && Number.isFinite(rawCompletionTokens)
        ? rawCompletionTokens
        : fallbackCompletionTokens;
    const totalTokens =
      typeof rawTotalTokens === 'number' && Number.isFinite(rawTotalTokens) && rawTotalTokens > 0
        ? rawTotalTokens
        : promptTokens + completionTokens;

    const resolvedModel =
      (output?.llmOutput?.modelName as string | undefined) ??
      (output?.llmOutput?.model as string | undefined) ??
      (firstGen?.message?.response_metadata?.model_name as string | undefined) ??
      (firstGen?.message?.response_metadata?.model as string | undefined) ??
      this.options.toolsModelName;

    const effectiveOrgId = this.resolveOrganizationId();
    const usage = {
      promptTokens,
      completionTokens,
      totalTokens,
    };

    const costInUsd = estimateCostUsd(resolvedModel, usage);
    const providerUsed =
      resolvedModel.startsWith('gpt-') && !this.options.toolsModelName.startsWith('gpt-')
        ? 'openai'
        : 'groq';

    recordAiUsageCost(providerUsed, effectiveOrgId, costInUsd);

    const recordQuotaUsage =
      typeof tokenQuotaService.recordUsage === 'function'
        ? tokenQuotaService.recordUsage.bind(tokenQuotaService)
        : typeof (tokenQuotaService as any).recordTokenUsage === 'function'
          ? (tokenQuotaService as any).recordTokenUsage.bind(tokenQuotaService)
          : null;

    if (totalTokens > 0 && recordQuotaUsage) {
      await Promise.resolve(
        recordQuotaUsage({
          organizationId: effectiveOrgId,
          model: resolvedModel,
          tokens: totalTokens,
        }),
      ).catch(() => {});
    }

    const persistUsageLog = async (): Promise<void> => {
      await logAiUsage({
        model: resolvedModel,
        usage,
        costInUsd,
        latencyMs,
        agentRole: this.options.agentType,
      });
    };

    const activeTenantId = requestContext.getStore()?.tenantId;
    if (effectiveOrgId && activeTenantId !== effectiveOrgId) {
      await requestContext.run(
        { ...(requestContext.getStore() ?? {}), tenantId: effectiveOrgId },
        persistUsageLog,
      );
    } else {
      await persistUsageLog();
    }
  }
}

/**
 * Executor unificado de agentes.
 * Substitui a lógica duplicada de BaseAgent.run() e BaseAgent.runWithTools().
 */
export class AgentExecutor {
  /**
   * Executa um agente sem ferramentas (turno único do StateGraph).
   * Usa o gateway de IA centralizado (getAiModel).
   */
  static async executeWithoutTools(
    context: AgentExecutionContext,
    config: AgentExecutionConfig,
  ): Promise<AgentExecutionResult> {
    const {
      agentType,
      sessionId,
      inputData,
      modelName = 'local-llama3-fast',
      temperature = 0.4,
    } = context;
    const { buildSystemPrompt, buildHumanMessage } = config;

    try {
      const scopedSessionId = buildAgentSessionKey(
        context.organizationId,
        context.userId,
        sessionId,
      );
      // Aplicar gates de segurança
      await applySecurityGates({ ...context, sessionId: scopedSessionId });

      // Carregar perfil de estilo aprendido
      const learnedStyle = await loadLearnedStyle(context);

      // Construir grafo LangGraph com checkpointer PostgresSaver
      const graph = new StateGraph(MessagesAnnotation)
        .addNode('process', async (state) => {
          const model = getAiModel(modelName, temperature, `${agentType.toLowerCase()}-agent`);
          const startTime = Date.now();

          const systemPrompt = new SystemMessage(buildSystemPrompt(learnedStyle));
          const response = await model.invoke([systemPrompt, ...windowHistory(state.messages)]);

          await logAiUsage({
            model: response.response_metadata.model,
            usage: response.response_metadata.tokenUsage,
            latencyMs: Date.now() - startTime,
            agentRole: agentType,
          });

          return { messages: [new AIMessage(response.content)] };
        })
        .addEdge('__start__', 'process')
        .addEdge('process', '__end__');

      const compiled = graph.compile({ checkpointer });
      const graphConfig = { configurable: { thread_id: scopedSessionId } };
      // thread_id namespaceado por tenant+usuário+agente: o checkpointer é compartilhado
      // por todas as organizações/usuários — sessionId cru reaproveitaria checkpoint alheio.
      const scopedSessionId = buildScopedAgentSessionKey(
        context.organizationId,
        context.userId,
        sessionId,
      );
      const graphConfig = { configurable: { thread_id: `${scopedSessionId}:${agentType}` } };

      const finalState = await compiled.invoke(
        { messages: [new HumanMessage(buildHumanMessage(inputData))] },
        graphConfig,
      );

      const messages = finalState.messages as BaseMessage[];
      const lastMessage = messages[messages.length - 1];

      const serializedMessages = windowHistory(messages).map(
        (m: BaseMessage): SerializedMessage => ({
          role: m.type,
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        }),
      );

      // Persistir memória
      await saveAgentMemory({
        sessionId: scopedSessionId,
        agentType,
        organizationId: context.organizationId,
        messages: serializedMessages,
        status: 'Completed',
      });

      return {
        output: lastMessage.content as string,
        sessionId,
        messages: serializedMessages,
      };
    } catch (error: any) {
      // Falta de consentimento LGPD é recusa (403), não resultado do agente: propaga ao chamador.
      if (error instanceof PiiConsentRequiredError) throw error;
      logger.error({ err: error, sessionId, agentType }, 'Agent execution failed (without tools)');
      const message =
        error instanceof Error ? error.message : `Falha desconhecida no Agente ${agentType}.`;
      return { error: message, sessionId };
    }
  }

  /**
   * Executa um agente com ferramentas (ReAct loop).
   * Usa buildModelWithFallback com bindTools.
   */
  static async executeWithTools(
    context: AgentExecutionContext,
    config: AgentExecutionConfig,
  ): Promise<AgentExecutionResult> {
    const { agentType, sessionId, inputData, toolsModelName = 'openai/gpt-oss-20b' } = context;
    const { buildSystemPrompt, buildHumanMessage, tools = [] } = config;

    try {
      const scopedSessionId = buildAgentSessionKey(
        context.organizationId,
        context.userId,
        sessionId,
      );
      // Aplicar gates de segurança
      await applySecurityGates({ ...context, sessionId: scopedSessionId });

      // Carregar perfil de estilo aprendido
      const learnedStyle = await loadLearnedStyle(context);

      const { buildModelWithFallback } = await import('../fallback.util.js');
      const { createReactAgent } = await import('@langchain/langgraph/prebuilt');

      // Timeout por tool + teto de passos + deadline global: o loop ReAct não
      // pode rodar sem bound de tempo/custo (resíduo P1 da AUDIT-TOOLS).
      const boundedTools = wrapToolsWithTimeout(tools);
      const model = buildModelWithFallback(toolsModelName, boundedTools);
      const agent = createReactAgent({ llm: model, tools: boundedTools as any });

      const scopedSessionId = buildScopedAgentSessionKey(
        context.organizationId,
        context.userId,
        sessionId,
      );
      const governanceCallback = new ReactLoopGovernanceCallbackHandler({
        organizationId: context.organizationId,
        agentType,
        // Callback registra falha na chave namespaceada, igual aos gates/memória.
        sessionId: scopedSessionId,
        toolsModelName,
      });

      const result = await agent.invoke(
        {
          messages: [
            new SystemMessage(buildSystemPrompt(learnedStyle)),
            new HumanMessage(buildHumanMessage(inputData)),
          ],
        },
        {
          callbacks: [governanceCallback],
          recursionLimit: AGENT_RECURSION_LIMIT,
          signal: AbortSignal.timeout(AGENT_EXECUTION_DEADLINE_MS),
        },
      );

      const messages = result.messages as BaseMessage[];
      const lastMessage = messages[messages.length - 1];

      const serializedMessages = windowHistory(messages).map(
        (m): SerializedMessage => ({
          role: m._getType(),
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        }),
      );

      // Persistir memória
      await saveAgentMemory({
        sessionId: scopedSessionId,
        agentType,
        organizationId: context.organizationId,
        messages: serializedMessages,
        status: 'Completed',
      });

      return {
        output: lastMessage.content as string,
        sessionId,
        messages: serializedMessages,
      };
    } catch (error: any) {
      // Falta de consentimento LGPD é recusa (403), não resultado do agente: propaga ao chamador.
      if (error instanceof PiiConsentRequiredError) throw error;
      logger.error({ err: error, sessionId, agentType }, 'Agent execution failed (with tools)');
      const message =
        error instanceof Error ? error.message : `Falha desconhecida no Agente ${agentType}.`;
      return { error: message, sessionId };
    }
  }

  /**
   * Método de conveniência que decide automaticamente entre executeWithoutTools e executeWithTools.
   */
  static async execute(
    context: AgentExecutionContext,
    config: AgentExecutionConfig,
  ): Promise<AgentExecutionResult> {
    if (config.useTools && config.tools && config.tools.length > 0) {
      return AgentExecutor.executeWithTools(context, config);
    }
    return AgentExecutor.executeWithoutTools(context, config);
  }
}

/**
 * Carrega o perfil de estilo aprendido para o agente.
 * Se não houver tenant/user conhecido, retorna null.
 */
async function loadLearnedStyle(context: AgentExecutionContext): Promise<string | null> {
  const { organizationId, userId } = context;
  if (!organizationId || !userId) return null;
  return getLearningProfile(organizationId, userId);
}
