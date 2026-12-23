import { AIMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import { getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { getTenantId, getUserId } from '../../../lib/async-context.js';
import {
  loadAgentMemory,
  recordAgentFailure,
  saveAgentMemory,
} from '../agents/agentMemory.store.js';
import { buildAgentSessionKey, resolveAgentOrganizationId } from '../agents/sessionKey.js';
import { redactAndTrackPiiLeak } from './guardrails.service.js';

export interface GatewayCallConfig {
  /** ID da sessão para recuperar/salvar memória. Se omitido, a chamada será stateless. */
  sessionId?: string;
  /** Papel ou tipo do agente chamador. Usado para métricas e escopo de memória. */
  agentType?: string;
  /** ID da organização/tenant para job sem contexto. Divergência do tenant autenticado é rejeitada. */
  organizationId?: string;
  /** Modelo de linguagem. Default: local-llama3 */
  modelName?: string;
  /** Temperatura. Default: 0.7 */
  temperature?: number;
  /** Prompt de sistema inicial. */
  systemPrompt?: string;
  /** Mensagens da interação atual. */
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  /** ID do prompt armazenado no banco, para telemetria. */
  promptId?: string;
  /** Abort do chamador (desconexão/job cancelado) entregue ao provider. */
  signal?: AbortSignal;
  deadlineMs?: number;
}

/**
 * P5: Gateway de Inteligência (IntelligenceGateway)
 *
 * Este serviço atua como um wrapper genérico e centralizado para todas as chamadas aos modelos de IA,
 * garantindo a aplicação uniforme das diretrizes P5:
 *
 * 1. Normalização de Chamadas: abstrai a chamada ao getAiModel, compondo o histórico (se stateless) ou
 *    recuperando-o via AgentMemory.
 * 2. Log e Telemetria: Garante o registro padronizado de uso de tokens, custos e latência via logAiUsage (AILog).
 * 3. Governança e Risco (Guardrails): Mascara automaticamente PII da saída gerada e registra vazamentos contidos
 *    no AIGuardrailEvent via redactAndTrackPiiLeak.
 * 4. Memória: Reutiliza o `AgentMemory` store para carregar e salvar estado conversacional de forma atômica
 *    e segura (se um sessionId for fornecido).
 */
/** Janela deslizante do histórico conversacional (mesmo teto de agent.service/AgentExecutor). */
export const GATEWAY_HISTORY_WINDOW = 20;

function windowHistory<T extends { role: string }>(messages: T[]): T[] {
  return messages.filter((m) => m.role !== 'system').slice(-GATEWAY_HISTORY_WINDOW);
}

export class IntelligenceGateway {
  async invoke(config: GatewayCallConfig): Promise<string> {
    const {
      sessionId,
      agentType = 'default-agent',
      modelName = 'local-llama3',
      temperature = 0.7,
      systemPrompt,
      messages,
      promptId,
    } = config;

    const organizationId = resolveAgentOrganizationId(config.organizationId, getTenantId());
    // AgentMemory nunca usa o sessionId cru: chave tenant:usuário:session, com usuário
    // sempre do contexto autenticado (nunca do config/corpo). Sessão sem tenant falha
    // fechada antes de ler memória ou chamar o modelo.
    const scopedSessionId = sessionId
      ? buildAgentSessionKey(organizationId, getUserId(), sessionId)
      : undefined;

    // 1. Memória: Recupera contexto de AgentMemory (se sessionId foi informado)
    let history: Array<{ role: string; content: string }> = [];
    if (scopedSessionId) {
      const memory = await loadAgentMemory({
        sessionId: scopedSessionId,
        agentType,
        organizationId,
      });
      if (memory?.messages) {
        history = memory.messages as Array<{ role: string; content: string }>;
      }
    }

    // System é sempre fresco por chamada e nunca persiste no histórico; a conversa
    // (histórico + novas) vai ao modelo limitada à janela deslizante.
    const effectiveSystem = systemPrompt ?? messages.find((m) => m.role === 'system')?.content;
    const conversation = windowHistory([...history, ...messages]);
    const allMessages = effectiveSystem
      ? [{ role: 'system', content: effectiveSystem }, ...conversation]
      : conversation;

    const langChainMessages = allMessages.map((m) => {
      if (m.role === 'system') return new SystemMessage(m.content);
      if (m.role === 'assistant') return new AIMessage(m.content);
      return new HumanMessage(m.content);
    });

    // 2. Chamada ao Gateway de Provedores (litellm, openai, groq)
    const model = getAiModel(modelName, temperature, agentType, {
      signal: config.signal,
      deadlineMs: config.deadlineMs,
    });
    const startTime = Date.now();
    let result: Awaited<ReturnType<typeof model.invoke>>;
    try {
      result = await model.invoke(langChainMessages);
    } catch (error: any) {
      if (config.signal?.aborted) throw error;
      // Registra falha estruturada na memória do agente para auditoria de falhas e fallback
      if (scopedSessionId) {
        await recordAgentFailure({
          sessionId: scopedSessionId,
          agentType,
          organizationId,
          errorMessage: error instanceof Error ? error.message : String(error),
        });
      }
      throw error;
    }

    // 3. Telemetria: Registro de tokens e custos via AILog
    await logAiUsage({
      model: result.response_metadata.model,
      usage: result.response_metadata.tokenUsage,
      latencyMs: Date.now() - startTime,
      promptId,
      // O tenant do AILog vem de `requestContext` (RLS), não do input — ver src/lib/ai/usage-log.ts.
      agentRole: agentType,
    });

    // 4. Governança: Sanitização de PII e registro no AIGuardrailEvent
    const redactedContent = await redactAndTrackPiiLeak(result.content, agentType);

    // 5. Atualização da Memória
    if (scopedSessionId) {
      await saveAgentMemory({
        sessionId: scopedSessionId,
        agentType,
        organizationId,
        messages: windowHistory([...conversation, { role: 'assistant', content: redactedContent }]),
        status: 'Completed',
      });
    }

    return redactedContent;
  }
}

export const intelligenceGateway = new IntelligenceGateway();
