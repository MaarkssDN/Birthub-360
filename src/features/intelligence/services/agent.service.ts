import { AIMessage, HumanMessage, SystemMessage } from '@langchain/core/messages';
import { getAiModel, logAiUsage } from '../../../lib/ai/gateway.js';
import { getTenantId, getUserId } from '../../../lib/async-context.js';
import { logger } from '../../../lib/logger.js';
import { loadAgentMemory, saveAgentMemory } from '../agents/agentMemory.store.js';
import { buildAgentSessionKey, resolveAgentOrganizationId } from '../agents/sessionKey.js';

export interface AgentMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export abstract class AgentService {
  protected abstract agentType: string;

  // organizationId é opcional no construtor porque nem toda subclasse roda dentro de uma
  // requisição HTTP (ex: SDROutboundDraftAgent é instanciado a partir de um worker do BullMQ,
  // onde getTenantId() — que depende do AsyncLocalStorage populado por authenticateToken — não
  // tem valor). Quem sabe o tenant no momento da criação (o worker) deve passá-lo explicitamente;
  // quem roda dentro de uma requisição pode omitir e cair no fallback do contexto.
  constructor(
    protected sessionId: string,
    private organizationId?: string,
    private userId?: string,
  ) {}

  private resolveOrganizationId(): string | undefined {
    return resolveAgentOrganizationId(this.organizationId, getTenantId());
  }

  // AgentMemory nunca usa o sessionId cru: chave tenant:usuário:session. Usuário vem do
  // contexto autenticado (ou do construtor, para worker que o conhece); job sem usuário
  // cai no namespace `system` do tenant. Sem tenant, falha fechada.
  private scopedSessionId(): string {
    return buildAgentSessionKey(
      this.resolveOrganizationId(),
      getUserId() ?? this.userId,
      this.sessionId,
    );
  }

  protected async loadMemory(): Promise<AgentMessage[]> {
    const memory = await loadAgentMemory({
      sessionId: this.scopedSessionId(),
      agentType: this.agentType,
      organizationId: this.resolveOrganizationId(),
    });

    if (!memory) return [];
    return memory.messages as unknown as AgentMessage[];
  }

  // AI-003 (onda 31): antes, cada turno criava uma linha NOVA (create puro, nunca update) — a
  // sessão inteira ficava com uma linha por turno, todas com o histórico acumulado até aquele
  // ponto (redundante: loadMemory() só lê a mais recente, então as anteriores só ocupavam espaço
  // pra sempre) e sem nenhuma constraint que impedisse duas chamadas concorrentes de criarem duas
  // linhas simultaneamente. Upsert em cima de (sessionId, agentType, organizationId) resolve os
  // dois problemas: uma linha por sessão, sempre a mais recente, atualizada atomicamente.
  protected async saveMemory(messages: AgentMessage[]): Promise<void> {
    await saveAgentMemory({
      sessionId: this.scopedSessionId(),
      agentType: this.agentType,
      organizationId: this.resolveOrganizationId(),
      messages,
      status: 'Completed',
    });
  }

  protected async callLLM(
    messages: AgentMessage[],
    options?: { signal?: AbortSignal; deadlineMs?: number },
  ): Promise<string> {
    logger.info(
      { agentType: this.agentType, messageCount: messages.length },
      'Calling LLM via LiteLLM...',
    );

    const model = getAiModel('local-llama3', 0.7, this.agentType, options);
    const startTime = Date.now();

    try {
      const langChainMessages = messages.map((message) => {
        if (message.role === 'system') return new SystemMessage(message.content);
        if (message.role === 'assistant') return new AIMessage(message.content);
        return new HumanMessage(message.content);
      });
      const result = await model.invoke(langChainMessages);
      await logAiUsage({
        model: result.response_metadata.model,
        usage: result.response_metadata.tokenUsage,
        latencyMs: Date.now() - startTime,
      });
      return result.content;
    } catch (error: any) {
      logger.error({ err: error, agentType: this.agentType }, 'LLM call failed');
      throw new Error(`Falha ao gerar mensagem pelo agente ${this.agentType}`, { cause: error });
    }
  }

  public async processMessage(
    content: string,
    options?: { signal?: AbortSignal; deadlineMs?: number },
  ): Promise<string> {
    const history = await this.loadMemory();

    const priorConversation = history.filter((message) => message.role !== 'system').slice(-20);
    const boundedHistory: AgentMessage[] = [
      { role: 'system', content: this.getSystemPrompt() },
      ...priorConversation,
      { role: 'user', content },
    ];

    const responseContent = await this.callLLM(boundedHistory, options);
    boundedHistory.push({ role: 'assistant', content: responseContent });

    // System é fresco por turno e nunca persiste no histórico salvo.
    await this.saveMemory(boundedHistory.filter((message) => message.role !== 'system'));
    return responseContent;
  }

  protected abstract getSystemPrompt(): string;
}
