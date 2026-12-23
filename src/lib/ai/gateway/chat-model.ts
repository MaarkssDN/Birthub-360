/**
 * Orquestrador do gateway de chat: aplica a política de orçamento (../budget.ts), percorre a
 * cadeia de fallback entre adapters de provedor (providers/*.provider.ts) e, só depois de ter uma
 * resposta, dispara custo (../metrics.ts) e trace (telemetry.ts). Nenhuma lógica de
 * provedor/retry/circuit-breaker mora aqui — só composição. Trocar a ordem de fallback, adicionar
 * um provedor novo, ou trocar a política de orçamento nunca deve exigir tocar nos outros módulos.
 *
 * Estado real do tool calling (confronto H70 18/12/2026, pilha e main): nenhum chamador de
 * produção registra tools (`registerAiTool`) nem passa `toolContext` — só testes. Os dezenas de
 * chamadores de `getAiModel` usam chat puro; os caminhos vivos de tools são LangChain
 * (intelligence) e voz (ToolEngine). Ligar aqui é feature nova: exige dono do canal decidindo
 * quais tools, allowlist/permissões por tenant e registro no bootstrap. Até lá, `toolContext`
 * sem tool disponível avisa explicitamente em vez de fingir tool calling ligado. O abort do
 * chamador (`options.signal`) cancela o fetch do provider em curso (combinado ao
 * timeout/deadline), impede fallback/rodada nova e chega à tool — falta o dono do canal
 * passar o signal real da requisição.
 */
import type { BaseMessage } from '@langchain/core/messages';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { requestContext } from '../../async-context.js';
import { logger } from '../../logger.js';
import { assertAiBudgetNotExceeded } from '../budget.js';
import { tokenQuotaService } from '../finops/tokenQuota.service.js';
import { detectPII, detectToxicity } from '../guardrails/index.js';
import { recordAiUsageCost } from '../metrics.js';
import {
  aiToolRegistry,
  ToolInputValidationError,
  ToolUnavailableError,
} from '../tools/executor.js';
import { toolRegistry, ToolPermissionError } from '../tools/registry.js';
import { aiToolRegistry } from '../tools/executor.js';
import { toolRegistry } from '../tools/registry.js';
import {
  type DynamicRoutingOptions,
  recordLatency,
  selectDynamicRouting,
} from './dynamic-routing.js';
import { resolveFallbackTimeoutMs, resolveInvocationDeadline } from './http-client.js';
import { resolveModelName } from './model-routing.js';
import { toChatCompletionMessages } from './parsing.js';
import { estimateCostUsd } from './pricing.js';
import { cloudflareProvider } from './providers/cloudflare.provider.js';
import { groqProvider } from './providers/groq.provider.js';
import { litellmProvider } from './providers/litellm.provider.js';
import { openaiProvider } from './providers/openai.provider.js';
import { openrouterProvider } from './providers/openrouter.provider.js';
import type { ProviderAdapter } from './providers/types.js';
import { vllmProvider } from './providers/vllm.provider.js';
import { sanitizeProviderMessage } from './redaction.js';
import { traceAiGeneration } from './telemetry.js';
import type {
  AiChatModel,
  AiChatModelOptions,
  AiInvokeResult,
  ChatCompletionMessage,
  ChatCompletionResponse,
  ChatCompletionToolDefinition,
} from './types.js';

// Ordem de fallback: vLLM primeiro (se hospedado no cluster), Groq (rápido, open source),
// OpenAI como terceira opção, OpenRouter e Cloudflare Workers AI como reservas externas,
// LiteLLM/Ollama por último (ver comentário em providers/litellm.provider.ts sobre por que ele
// nunca deve ser a primeira tentativa).
const PROVIDER_CHAIN: readonly ProviderAdapter[] = [
  vllmProvider,
  groqProvider,
  openaiProvider,
  openrouterProvider,
  cloudflareProvider,
  litellmProvider,
];

export const MAX_TOOL_ROUNDS = 10;
const DEFAULT_MAX_TOOL_ROUNDS = 5;

interface InvocationDeadline {
  deadlineMs: number;
  deadlineAt: number;
}

export class GatewayDeadlineExceededError extends AppError {
  constructor(deadlineMs: number) {
    super(
      deadlineMs > 0
        ? `Deadline global do gateway de IA excedido (${deadlineMs}ms).`
        : 'Deadline global do gateway de IA excedido antes de iniciar nova chamada.',
      504,
    );
    this.name = 'GatewayDeadlineExceededError';
  }
}

function remainingMs(deadline: InvocationDeadline): number {
  return deadline.deadlineAt - Date.now();
}

function assertWithinDeadline(deadline: InvocationDeadline): number {
  const remaining = remainingMs(deadline);
  if (remaining <= 0) throw new GatewayDeadlineExceededError(deadline.deadlineMs);
  return remaining;
}

function isDeadlineExceeded(deadline: InvocationDeadline, error?: unknown): boolean {
  return error instanceof GatewayDeadlineExceededError || remainingMs(deadline) <= 0;
}

async function awaitWithinDeadline<T>(
  promise: Promise<T>,
  deadline: InvocationDeadline,
  signal?: AbortSignal,
): Promise<T> {
  signal?.throwIfAborted();
  const remaining = assertWithinDeadline(deadline);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new GatewayDeadlineExceededError(deadline.deadlineMs)),
          remaining,
        );
        if (signal) {
          onAbort = () => reject(signal.reason);
          signal.addEventListener('abort', onAbort, { once: true });
        }
      }),
    ]);
  } catch (error) {
    // Abort do chamador vence deadline/fallback: rejeita como abort, sem virar 504.
    signal?.throwIfAborted();
    if (isDeadlineExceeded(deadline, error)) {
      throw new GatewayDeadlineExceededError(deadline.deadlineMs);
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener('abort', onAbort);
  }
}

/** Combina abort do chamador com o do toolContext; undefined se nenhum dos dois. */
function combineSignals(caller?: AbortSignal, toolContext?: AbortSignal): AbortSignal | undefined {
  const signals = [caller, toolContext].filter((s): s is AbortSignal => Boolean(s));
  if (signals.length === 0) return undefined;
  if (signals.length === 1) return signals[0];
  return AbortSignal.any(signals);
}

function resolveMaxToolRounds(requested?: number): number {
  if (!requested || !Number.isFinite(requested) || requested <= 0) {
    return DEFAULT_MAX_TOOL_ROUNDS;
  }
  return Math.min(MAX_TOOL_ROUNDS, Math.max(1, Math.floor(requested)));
}

// Ausência de configuração é estado do tenant/ambiente, não indisponibilidade de servidor: 409
// (mesmo critério já adotado para OAuth/webhooks sem configuração). Provedores configurados que
// falham em runtime continuam 503.
function buildExhaustedProvidersError(errorsByProvider: Map<string, unknown>): AppError {
  const configuredNames: Record<string, string> = {
    vllm: 'vLLM',
    groq: 'Groq',
    openai: 'OpenAI',
    openrouter: 'OpenRouter',
    cloudflare: 'Cloudflare Workers AI',
    litellm: 'Ollama/LiteLLM',
  };
  const configured = PROVIDER_CHAIN.filter((provider) => provider.isConfigured())
    .map((provider) => configuredNames[provider.name])
    .join(', ');

  if (!configured) {
    return new AppError(
      'Nenhum motor de IA configurado. Defina GROQ_API_KEY (gratuito, console.groq.com) ou OPENAI_API_KEY no .env.',
      409,
    );
  }

  const vllmMessage = sanitizeProviderMessage(describeError(errorsByProvider.get('vllm')));
  const groqMessage = sanitizeProviderMessage(describeError(errorsByProvider.get('groq')));
  const openaiMessage = sanitizeProviderMessage(describeError(errorsByProvider.get('openai')));
  const openrouterMessage = sanitizeProviderMessage(
    describeError(errorsByProvider.get('openrouter')),
  );
  const cloudflareMessage = sanitizeProviderMessage(
    describeError(errorsByProvider.get('cloudflare')),
  );
  const litellmMessage = sanitizeProviderMessage(describeError(errorsByProvider.get('litellm')));
  return new AppError(
    `Os motores de IA estão indisponíveis (${configured}). vLLM: ${vllmMessage}. Groq: ${groqMessage}. OpenAI: ${openaiMessage}. OpenRouter: ${openrouterMessage}. Cloudflare Workers AI: ${cloudflareMessage}. LiteLLM: ${litellmMessage}`,
    503,
  );
}

function describeError(error: unknown): unknown {
  return error instanceof Error ? error.message : error;
}

/**
 * Percorre a cadeia de fallback na ordem definida, pulando provedores não configurados, e retorna
 * a primeira resposta bem-sucedida com o nome do provedor que a produziu. Lança um erro agregado
 * (uma linha por provedor tentado) se todos falharem.
 *
 * Esta função é usada como fallback quando o routing dinâmico não está disponível ou falha.
 */
async function callWithFallback(
  resolvedModel: string,
  requestMessages: ChatCompletionMessage[],
  temperature: number,
  agentContext: string,
  deadline: InvocationDeadline,
  errorsByProvider = new Map<string, unknown>(),
  tools?: ChatCompletionToolDefinition[],
  signal?: AbortSignal,
): Promise<{ response: ChatCompletionResponse; providerUsed: string }> {
  const fallbackTimeoutMs = resolveFallbackTimeoutMs();

  const chain = resolvedModel.startsWith('openrouter/')
    ? [openrouterProvider, litellmProvider]
    : PROVIDER_CHAIN;
  for (const provider of chain) {
    if (!provider.isConfigured() || errorsByProvider.has(provider.name)) continue;
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      signal?.throwIfAborted();
      try {
        const timeoutMs = Math.min(fallbackTimeoutMs, assertWithinDeadline(deadline));
        const response = await awaitWithinDeadline(
          provider.chatCompletion({
            messages: requestMessages,
            temperature,
            agentContext,
            resolvedModel,
            timeoutMs,
            signal,
            tools,
            toolChoice: tools && tools.length > 0 ? 'auto' : undefined,
          }),
          deadline,
          signal,
        );
        signal?.throwIfAborted();
        assertWithinDeadline(deadline);
        return { response, providerUsed: provider.name };
      } catch (error: any) {
        // Abort do chamador não cai para o próximo provider nem espera rate-limit.
        signal?.throwIfAborted();
        if (isDeadlineExceeded(deadline, error)) {
          throw new GatewayDeadlineExceededError(deadline.deadlineMs);
        }
        const errMsg = String(error?.message || error);
        const isRateLimit = errMsg.includes('429') || errMsg.toLowerCase().includes('rate limit');
        if (isRateLimit && attempts < 3) {
          const match = errMsg.match(/try again in ([\d.]+)s/i);
          const waitMs = match ? Math.ceil(parseFloat(match[1]) * 1000) + 1500 : attempts * 5000;
          await awaitWithinDeadline(
            new Promise((resolve) => setTimeout(resolve, waitMs)),
            deadline,
            signal,
          );
          continue;
        }
        errorsByProvider.set(provider.name, error);
        break;
      }
    }
  }

  throw buildExhaustedProvidersError(errorsByProvider);
}

/**
 * Executa chamada usando routing dinâmico (baseado em custo, latência, disponibilidade e tier).
 * Se o routing dinâmico falhar, fallback para a cadeia estática tradicional.
 */
async function callWithDynamicRouting(
  resolvedModel: string,
  requestMessages: ChatCompletionMessage[],
  temperature: number,
  agentContext: string,
  deadline: InvocationDeadline,
  tenantTier?: string,
  tools?: ChatCompletionToolDefinition[],
  signal?: AbortSignal,
): Promise<{ response: ChatCompletionResponse; providerUsed: string }> {
  const fallbackTimeoutMs = resolveFallbackTimeoutMs();
  const startTime = Date.now();
  const errorsByProvider = new Map<string, unknown>();

  // Tenta routing dinâmico primeiro
  try {
    const routingOptions: DynamicRoutingOptions = {
      tenantTier: tenantTier as any,
      requestedModel: resolvedModel,
      availableProviders: PROVIDER_CHAIN,
    };

    const routingResult = await awaitWithinDeadline(
      selectDynamicRouting(routingOptions),
      deadline,
      signal,
    );

    // Tenta chamar o provider selecionado
    let attempts = 0;
    while (attempts < 3) {
      attempts++;
      signal?.throwIfAborted();
      try {
        const timeoutMs = Math.min(fallbackTimeoutMs, assertWithinDeadline(deadline));
        const response = await awaitWithinDeadline(
          routingResult.selectedProvider.chatCompletion({
            messages: requestMessages,
            temperature,
            agentContext,
            resolvedModel,
            timeoutMs,
            signal,
            tools,
            toolChoice: tools && tools.length > 0 ? 'auto' : undefined,
          }),
          deadline,
          signal,
        );
        signal?.throwIfAborted();
        assertWithinDeadline(deadline);

        // Registra latência para aprendizado do routing dinâmico
        const latencyMs = Date.now() - startTime;
        recordLatency(routingResult.selectedProvider.name, resolvedModel, latencyMs);

        return { response, providerUsed: routingResult.selectedProvider.name };
      } catch (error: any) {
        signal?.throwIfAborted();
        if (isDeadlineExceeded(deadline, error)) {
          throw new GatewayDeadlineExceededError(deadline.deadlineMs);
        }
        const errMsg = String(error?.message || error);
        const isRateLimit = errMsg.includes('429') || errMsg.toLowerCase().includes('rate limit');
        if (isRateLimit && attempts < 3) {
          const match = errMsg.match(/try again in ([\d.]+)s/i);
          const waitMs = match ? Math.ceil(parseFloat(match[1]) * 1000) + 1500 : attempts * 5000;
          await awaitWithinDeadline(
            new Promise((resolve) => setTimeout(resolve, waitMs)),
            deadline,
            signal,
          );
          continue;
        }
        errorsByProvider.set(routingResult.selectedProvider.name, error);
        break;
      }
    }
  } catch (routingError: any) {
    // Abort não é falha de routing: não cai para a cadeia estática.
    signal?.throwIfAborted();
    if (isDeadlineExceeded(deadline, routingError)) {
      throw new GatewayDeadlineExceededError(deadline.deadlineMs);
    }
    logger.warn(
      { err: routingError, model: resolvedModel },
      '[DynamicRouting] Falha no routing dinâmico, usando fallback estático',
    );
  }

  // Fallback para cadeia estática se routing dinâmico falhar
  logger.info({ model: resolvedModel }, '[DynamicRouting] Usando cadeia de fallback estática');
  return callWithFallback(
    resolvedModel,
    requestMessages,
    temperature,
    agentContext,
    deadline,
    errorsByProvider,
    tools,
    signal,
  );
}

/** Teto duro de rodadas de tool calling por invocação (custo/loop do modelo). */
export const MAX_TOOL_ROUNDS = 10;

function parseToolArguments(rawArgs: string): Record<string, unknown> {
  if (!rawArgs?.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    throw new Error('Argumentos da tool não são JSON válido.');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Argumentos da tool devem ser um objeto JSON.');
  }
  return parsed as Record<string, unknown>;
}

/**
 * Retorna um "chat model" mínimo compatível com o padrão `.invoke([HumanMessage])` do LangChain.
 * Ver providers/*.provider.ts para o comportamento específico de cada motor.
 */
export const getAiModel = (
  modelName: string = 'local-llama3',
  temperature: number = 0.7,
  agentContext: string = 'system',
  options?: AiChatModelOptions,
): AiChatModel => {
  const resolvedModel = resolveModelName(modelName);

  return {
    async invoke(messages: BaseMessage[]): Promise<AiInvokeResult> {
      options?.signal?.throwIfAborted();
      const invokeStartedAt = Date.now();
      const resolved = resolveInvocationDeadline(
        options?.deadlineMs,
        options?.deadlineAt,
        invokeStartedAt,
      );
      // Orçamento da rota já estourou antes desta chamada (ex.: reparo JSON sequencial):
      // não iniciar provider novo com deadline reiniciado.
      if (!resolved) throw new GatewayDeadlineExceededError(0);
      const deadline: InvocationDeadline = resolved;

      // AI-011: verificado antes de qualquer tentativa de rede — se o orçamento mensal já foi
      // excedido, a chamada nem chega a ser tentada em nenhum provedor.
      await awaitWithinDeadline(assertAiBudgetNotExceeded(), deadline, options?.signal);

      // FINOPS-001: governança de quota de tokens por tenant (Onda 15)
      let effectiveModel = resolvedModel;
      const tenantId = requestContext.getStore()?.tenantId ?? options?.toolContext?.tenantId;
      if (tenantId) {
        const quotaDecision = await awaitWithinDeadline(
          tokenQuotaService.enforceTokenQuota({
            organizationId: tenantId,
            requestedModel: resolvedModel,
          }),
          deadline,
          options?.signal,
        );
        if (quotaDecision.effectiveModel && quotaDecision.effectiveModel !== resolvedModel) {
          effectiveModel = resolveModelName(quotaDecision.effectiveModel);
        }
      }

      const conversationMessages: ChatCompletionMessage[] = [...toChatCompletionMessages(messages)];

      // Resolve tenant tier para routing dinâmico
      let tenantTier: string | undefined;
      if (tenantId) {
        try {
          const tierResult = await awaitWithinDeadline(
            tokenQuotaService.resolveOrganizationTier(tenantId),
            deadline,
            options?.signal,
          );
          tenantTier = tierResult.tier;
        } catch (error) {
          options?.signal?.throwIfAborted();
          if (isDeadlineExceeded(deadline, error)) {
            throw new GatewayDeadlineExceededError(deadline.deadlineMs);
          }
          // Se falhar ao resolver tier, continua sem tier (usa pesos padrão)
        }
      }

      const toolContext = options?.toolContext;
      // Tenant do contexto autenticado prevalece: toolContext divergente é violação
      // de tenancy, nunca uma forma de operar em outro tenant.
      const contextTenantId = requestContext.getStore()?.tenantId;
      if (toolContext && contextTenantId && toolContext.tenantId !== contextTenantId) {
        throw new Error('toolContext.tenantId diverge do tenant autenticado.');
      }
      // Nunca anunciar tool que execute() recusaria: tools com metadados passam pelo
      // filtro de disponibilidade do aiToolRegistry; as demais seguem o engine.
      let tools: ChatCompletionToolDefinition[] | undefined;
      if (toolContext) {
        const availableMeta = new Set(
          (await aiToolRegistry.listToolsForModel(toolContext)).map((tool) => tool.name),
        );
        tools = toolRegistry
          .getAvailableTools(toolContext)
          .filter(
            (tool) => !aiToolRegistry.getDefinition(tool.name) || availableMeta.has(tool.name),
          )
          .map((tool) => ({
            type: 'function' as const,
      const availableTools = toolContext ? toolRegistry.getAvailableTools(toolContext) : [];
      if (toolContext && availableTools.length === 0) {
        // Sem tenant/args no log: só o contexto do agente, para o dono do canal perceber
        // que pediu tool calling sem nenhuma tool registrada/autorizada.
        logger.warn(
          { agentContext },
          '[Gateway] toolContext informado mas nenhuma tool disponível — seguindo sem tool calling',
      const tools: ChatCompletionToolDefinition[] | undefined = toolContext
        ? availableTools.map((tool) => ({
            type: 'function',
            function: {
              name: tool.name,
              description: tool.description,
              parameters: tool.parameters,
            },
          }));
      }

      const requestedRounds = options?.maxToolRounds ?? 5;
      const maxToolRounds = Number.isFinite(requestedRounds)
        ? Math.min(MAX_TOOL_ROUNDS, Math.max(1, Math.floor(requestedRounds)))
        : 5;
      const maxToolRounds = resolveMaxToolRounds(options?.maxToolRounds);
      const sessionId = options?.sessionId ?? `gateway-${agentContext}-${invokeStartedAt}`;

      let response!: ChatCompletionResponse;
      let providerUsed = '';
      let totalPromptTokens = 0;
      let totalCompletionTokens = 0;
      let totalTokens = 0;

      for (let round = 1; round <= maxToolRounds; round++) {
        options?.signal?.throwIfAborted();
        assertWithinDeadline(deadline);
        const step = await callWithDynamicRouting(
          effectiveModel,
          conversationMessages,
          temperature,
          agentContext,
          deadline,
          tenantTier,
          tools && tools.length > 0 ? tools : undefined,
          options?.signal,
        );
        options?.signal?.throwIfAborted();
        response = step.response;
        providerUsed = step.providerUsed;

        totalPromptTokens += response.usage?.prompt_tokens ?? 0;
        totalCompletionTokens += response.usage?.completion_tokens ?? 0;
        totalTokens += response.usage?.total_tokens ?? 0;

        const choiceMessage = response.choices?.[0]?.message;
        const toolCalls = choiceMessage?.tool_calls;

        if (!toolCalls || toolCalls.length === 0 || !toolContext) {
          break;
        }

        if (round >= maxToolRounds) {
          throw new Error(`Limite de rodadas de tool calling (${maxToolRounds}) excedido.`);
        }

        conversationMessages.push({
          role: 'assistant',
          content: choiceMessage?.content ?? null,
          tool_calls: toolCalls,
        });

        for (const toolCall of toolCalls) {
          // Execução sempre pelo aiToolRegistry: aplica argsSchema (zod) e
          // isAvailable fail-closed antes do engine (que revalida permissão).
          // Erro de validação/disponibilidade/execução volta ao modelo como
          // mensagem tool recuperável; negação de permissão propaga (fail-closed).
          let content: string;
          try {
            const parsedArgs = parseToolArguments(toolCall.function.arguments);
            const result = await aiToolRegistry.execute(
              sessionId,
              toolCall.function.name,
              parsedArgs,
              toolContext,
            );
            content = typeof result === 'string' ? result : (JSON.stringify(result) ?? 'null');
          } catch (error) {
            if (error instanceof ToolPermissionError) throw error;
            const detail =
              error instanceof ToolInputValidationError || error instanceof ToolUnavailableError
                ? error.message
                : `Tool '${toolCall.function.name}' falhou (${error instanceof Error ? error.name : 'erro desconhecido'}).`;
            content = JSON.stringify({ error: detail });
          }
          options?.signal?.throwIfAborted();
          const parsedArgs = parseToolArguments(toolCall.function.arguments);
          const result = await awaitWithinDeadline(
            aiToolRegistry.execute(
              // Deadline já vira timeoutMs do engine (signal dispara no prazo);
              // aqui fia o abort do chamador/desconexão até a tool cooperativa.
              { ...toolContext, signal: combineSignals(options?.signal, toolContext.signal) },
              assertWithinDeadline(deadline),
            ),
            deadline,
            options?.signal,
          );
          conversationMessages.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            name: toolCall.function.name,
            content,
          });
        }
      }

      options?.signal?.throwIfAborted();
      assertWithinDeadline(deadline);
      const usage = {
        prompt_tokens: totalPromptTokens,
        completion_tokens: totalCompletionTokens,
        total_tokens: totalTokens,
      };
      const content = response.choices?.[0]?.message?.content?.trim() ?? '';

      // Guardrails: verificar PII e toxicidade antes de retornar
      const piiCheck = detectPII(content);
      if (piiCheck.blocked) {
        // Log tentativa bloqueada em AILog
        const { logAiUsage } = await import('../usage-log.js');
        await logAiUsage({
          // tenantId resolved internally
          model: response.model || resolvedModel,
          usage: {
            promptTokens: usage?.prompt_tokens ?? 0,
            completionTokens: usage?.completion_tokens ?? 0,
            totalTokens: usage?.total_tokens ?? 0,
          },
          latencyMs: 0,
          agentRole: agentContext,
        });

        throw new Error(`Resposta bloqueada por conter PII: ${piiCheck.matches.join(', ')}`);
      }

      const toxicityCheck = detectToxicity(content);
      if (toxicityCheck.toxic) {
        // Log tentativa bloqueada em AILog
        const { logAiUsage } = await import('../usage-log.js');
        await logAiUsage({
          // tenantId resolved internally
          model: response.model || resolvedModel,
          usage: {
            promptTokens: usage?.prompt_tokens ?? 0,
            completionTokens: usage?.completion_tokens ?? 0,
            totalTokens: usage?.total_tokens ?? 0,
          },
          latencyMs: 0,
          agentRole: agentContext,
        });

        throw new Error(
          `Resposta bloqueada por conter linguagem tóxica: ${toxicityCheck.matches.join(', ')}`,
        );
      }

      // Métrica de custo (ai_usage_cost_usd_total): registrada aqui, não em logAiUsage(), porque
      // aqui já temos o provedor real que atendeu a chamada (providerUsed) — logAiUsage() só
      // recebe model/usage, sem saber se veio de Groq/OpenAI/LiteLLM. Dispara sempre que a
      // chamada teve sucesso, independentemente de o chamador decidir persistir o AILog.
      recordAiUsageCost(
        providerUsed,
        requestContext.getStore()?.tenantId,
        estimateCostUsd(response.model || effectiveModel, {
          totalTokens: usage?.total_tokens ?? 0,
          promptTokens: usage?.prompt_tokens ?? 0,
          completionTokens: usage?.completion_tokens ?? 0,
        }),
      );

      if (usage?.total_tokens) {
        tokenQuotaService
          .recordUsage({
            organizationId: requestContext.getStore()?.tenantId,
            model: response.model || effectiveModel,
            tokens: usage.total_tokens,
          })
          .catch(() => {});
      }

      traceAiGeneration({
        provider: providerUsed,
        model: response.model || resolvedModel,
        agentContext,
        temperature,
        input: conversationMessages,
        output: content,
        usage,
        startedAt: invokeStartedAt,
      });

      return {
        content,
        response_metadata: {
          model: response.model || resolvedModel,
          tokenUsage: {
            totalTokens: usage?.total_tokens ?? 0,
            promptTokens: usage?.prompt_tokens ?? 0,
            completionTokens: usage?.completion_tokens ?? 0,
          },
        },
      };
    },
  };
};
