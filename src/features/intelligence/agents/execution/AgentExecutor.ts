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

export interface SerializedMessage {
  role: string;
  content: string;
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
  /** Prazo máximo da execução (ms). Sem valor, sem deadline imposto pelo executor. */
  timeoutMs?: number;
  /** Teto de passos do loop ReAct (clamp 1..50, padrão 25 — mesmo do supervisor). */
  maxReactSteps?: number;
}

export const DEFAULT_REACT_RECURSION_LIMIT = 25;
export const MAX_REACT_RECURSION_LIMIT = 50;

function resolveRecursionLimit(maxReactSteps?: number): number {
  if (!maxReactSteps || !Number.isFinite(maxReactSteps)) return DEFAULT_REACT_RECURSION_LIMIT;
  return Math.min(MAX_REACT_RECURSION_LIMIT, Math.max(1, Math.floor(maxReactSteps)));
}

/**
 * Executa com deadline opcional: aborta via AbortSignal (cancelamento real no
 * provider/grafo) e garante retorno mesmo se o downstream ignorar o sinal.
 */
async function invokeWithDeadline<T>(
  context: AgentExecutionContext,
  run: (signal: AbortSignal | undefined) => Promise<T>,
): Promise<T> {
  const timeoutMs = context.timeoutMs;
  if (!timeoutMs || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return run(undefined);
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(controller.signal),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(
            new Error(
              `Agente ${context.agentType} excedeu o prazo de ${timeoutMs}ms e foi abortado.`,
            ),
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export interface AgentExecutionConfig {
  useTools?: boolean;
  tools?: StructuredToolInterface[];
  buildSystemPrompt: (learnedStyle: string | null) => string;
  buildHumanMessage: (input: string) => string;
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
      sessionId,
      agentType,
      organizationId,
      errorMessage: message,
    });
    // Mantém o tipo (403): a recusa por falta de base legal não pode virar Error genérico.
    if (error instanceof PiiConsentRequiredError) throw error;
    throw new Error(message);
  }

  // Gate 2: Budget - orçamento mensal de IA (global + por organização)
  // A checagem por organização lê o tenant do requestContext: sem propagar o
  // organizationId da execução, jobs/callers sem contexto ambiente pulavam o teto
  // por organização. Divergência entre tenant autenticado e o organizationId do
  // chamador é tenancy violation (fail-closed), nunca troca silenciosa de tenant.
  try {
    const activeTenantId = requestContext.getStore()?.tenantId;
    if (organizationId && activeTenantId && activeTenantId !== organizationId) {
      throw new Error(
        `Tenancy violation: organizationId da execução (${organizationId}) diverge do tenant autenticado (${activeTenantId}).`,
      );
    }
    if (organizationId && activeTenantId !== organizationId) {
      await requestContext.run(
        { ...(requestContext.getStore() ?? {}), tenantId: organizationId },
        async () => {
          await assertAiBudgetNotExceeded();
        },
      );
    } else {
      await assertAiBudgetNotExceeded();
    }
  } catch (error: any) {
    const message = (error as Error).message;
    logger.warn(
      { err: error, sessionId, agentType, organizationId },
      `Agente ${agentType} bloqueado: orçamento de IA excedido.`,
    );
    await recordAgentFailure({
      sessionId,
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
      sessionId,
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
      // Fail-closed: sem tenant resolvido não há quota nem teto por organização
      // aplicáveis — a iteração não roda sem atribuição de custo.
      if (!effectiveOrgId) {
        throw new Error(
          `Tenancy violation: loop ReAct do agente ${this.options.agentType} sem organizationId resolvido; quota/orçamento por organização não aplicáveis.`,
        );
      }
      await tokenQuotaService.enforceTokenQuota({
        organizationId: effectiveOrgId,
        requestedModel: this.options.toolsModelName,
        estimatedTokens: estimatedPromptTokens,
      });
      await assertAiBudgetNotExceeded();
    };

    try {
      const activeTenantId = requestContext.getStore()?.tenantId;
      if (effectiveOrgId && activeTenantId && activeTenantId !== effectiveOrgId) {
        throw new Error(
          `Tenancy violation: organizationId do loop ReAct (${effectiveOrgId}) diverge do tenant autenticado (${activeTenantId}).`,
        );
      }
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

  override async handleLLMError(_error: unknown, runId?: string): Promise<void> {
    // Sem esta limpeza, cada run que falha vaza uma entrada em runStartState e o
    // lastRunState contamina a atribuição de tokens/latência do próximo handleLLMEnd.
    if (runId) {
      const state = this.runStartState.get(runId);
      this.runStartState.delete(runId);
      if (state && this.lastRunState === state) {
        this.lastRunState = null;
      }
    }
  }

  override async handleLLMEnd(output: LLMResult, runId?: string): Promise<void> {
    // Com runId, só o estado daquele run vale: cair no lastRunState atribuiria
    // tokens/latência de outra iteração (concorrente ou já encerrada) a esta.
    const startState = runId ? this.runStartState.get(runId) : (this.lastRunState ?? undefined);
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

    if (totalTokens > 0 && recordQuotaUsage && effectiveOrgId) {
      await Promise.resolve(
        recordQuotaUsage({
          organizationId: effectiveOrgId,
          model: resolvedModel,
          tokens: totalTokens,
        }),
      ).catch((err: unknown) => {
        // Contabilização de quota perdida em silêncio subestima o consumo do tenant
        // e afrouxa o teto na prática: registra para reconciliação, sem derrubar o loop.
        logger.warn(
          {
            err,
            sessionId: this.options.sessionId,
            agentType: this.options.agentType,
            organizationId: effectiveOrgId,
            model: resolvedModel,
            tokens: totalTokens,
          },
          'Falha ao contabilizar uso de tokens na quota da organização.',
        );
      });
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
 * Persiste a memória da execução sem descartar o resultado: a chamada de IA já
 * foi feita (e paga); falha ao gravar memória é registrada, mas o output volta
 * ao chamador em vez de virar erro de execução.
 */
async function persistAgentMemoryBestEffort(params: {
  sessionId: string;
  agentType: string;
  organizationId?: string | null;
  messages: SerializedMessage[];
}): Promise<void> {
  try {
    await saveAgentMemory({ ...params, status: 'Completed' });
  } catch (err) {
    logger.warn(
      { err, sessionId: params.sessionId, agentType: params.agentType },
      'Falha ao persistir memória do agente; resultado da execução preservado.',
    );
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
      // Aplicar gates de segurança
      await applySecurityGates(context);

      // Carregar perfil de estilo aprendido
      const learnedStyle = await loadLearnedStyle(context);

      // Construir grafo LangGraph com checkpointer PostgresSaver
      const graph = new StateGraph(MessagesAnnotation)
        .addNode('process', async (state) => {
          const model = getAiModel(modelName, temperature, `${agentType.toLowerCase()}-agent`);
          const startTime = Date.now();

          const systemPrompt = new SystemMessage(buildSystemPrompt(learnedStyle));
          const response = await model.invoke([systemPrompt, ...state.messages]);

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
      // Namespace do tenant no thread_id: sessionId igual em organizações distintas
      // não pode compartilhar estado do checkpointer (mesmo padrão do supervisor).
      // organizationId é garantido aqui pelo gate LGPD fail-closed.
      const graphConfig = {
        configurable: { thread_id: `${context.organizationId}:${sessionId}` },
      };

      const finalState = await invokeWithDeadline(context, (signal) =>
        compiled.invoke(
          { messages: [new HumanMessage(buildHumanMessage(inputData))] },
          { ...graphConfig, signal },
        ),
      );

      const messages = finalState.messages as BaseMessage[];
      const lastMessage = messages[messages.length - 1];

      const serializedMessages = messages.map(
        (m: BaseMessage): SerializedMessage => ({
          role: m.type,
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        }),
      );

      await persistAgentMemoryBestEffort({
        sessionId,
        agentType,
        organizationId: context.organizationId,
        messages: serializedMessages,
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
      // Aplicar gates de segurança
      await applySecurityGates(context);

      // Carregar perfil de estilo aprendido
      const learnedStyle = await loadLearnedStyle(context);

      const { buildModelWithFallback } = await import('../fallback.util.js');
      const { createReactAgent } = await import('@langchain/langgraph/prebuilt');

      const model = buildModelWithFallback(toolsModelName, tools);
      const agent = createReactAgent({ llm: model, tools: tools as any });

      const governanceCallback = new ReactLoopGovernanceCallbackHandler({
        organizationId: context.organizationId,
        agentType,
        sessionId,
        toolsModelName,
      });

      const result = await invokeWithDeadline(context, (signal) =>
        agent.invoke(
          {
            messages: [
              new SystemMessage(buildSystemPrompt(learnedStyle)),
              new HumanMessage(buildHumanMessage(inputData)),
            ],
          },
          {
            callbacks: [governanceCallback],
            // Teto explícito de passos: loop ReAct sem limite declarado depende do
            // default da lib e pode queimar quota até o budget mensal barrar.
            recursionLimit: resolveRecursionLimit(context.maxReactSteps),
            signal,
          },
        ),
      );

      const messages = result.messages as BaseMessage[];
      const lastMessage = messages[messages.length - 1];

      const serializedMessages = messages.map(
        (m): SerializedMessage => ({
          role: m._getType(),
          content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
        }),
      );

      await persistAgentMemoryBestEffort({
        sessionId,
        agentType,
        organizationId: context.organizationId,
        messages: serializedMessages,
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
