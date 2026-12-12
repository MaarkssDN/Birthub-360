/**
 * Tipos compartilhados do gateway de IA (ITEM-09). Nenhuma lógica aqui — só as formas de dados
 * que atravessam roteamento de provedor, retry/circuit-breaker, parsing e telemetria. Mantido
 * separado para que qualquer módulo (provider adapter, parsing, telemetry) dependa só do
 * contrato, nunca da implementação de outro módulo irmão.
 */
import type { BaseMessage } from '@langchain/core/messages';
import type { ToolExecutionContext } from '../tools/registry.js';
import type { PromptId } from './prompt-registry.js';

export type ChatCompletionRole = 'system' | 'user' | 'assistant' | 'tool';

export interface ChatCompletionToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatCompletionToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatCompletionMessage {
  role: ChatCompletionRole;
  content: string | null;
  tool_calls?: ChatCompletionToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface AiChatModelOptions {
  toolContext?: ToolExecutionContext;
  sessionId?: string;
  maxToolRounds?: number;
}

export interface AiTokenUsage {
  totalTokens: number;
  promptTokens: number;
  completionTokens: number;
}

export interface AiInvokeResult {
  content: string;
  response_metadata: { tokenUsage: AiTokenUsage; model: string };
}

export interface AiChatModel {
  invoke(messages: BaseMessage[]): Promise<AiInvokeResult>;
}

/** Resposta normalizada no formato Chat Completions (OpenAI-compatible) — contrato comum entre
 * Groq, OpenAI e LiteLLM/Ollama, os três adapters deste gateway. */
export interface ChatCompletionResponse {
  model?: string;
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: ChatCompletionToolCall[];
    };
  }>;
  usage?: {
    total_tokens?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

export interface AiStreamChunk {
  delta: string;
}

export interface AiStreamResult {
  model: string;
  usage: AiTokenUsage;
}

export interface AiUsageLogInput {
  model: string;
  usage: AiTokenUsage;
  latencyMs: number;
  // Aceita qualquer string (compat com os ~16 pontos de chamada existentes fora da camada de
  // gateway) mas oferece autocompletar/checagem para os valores já catalogados em
  // ./prompt-registry.ts — ver o comentário desse arquivo para o motivo de não migrar todos os
  // call sites para o tipo estrito `PromptId` nesta correção.
  promptId?: PromptId | (string & {});
  /** Papel do enxame autônomo (SDR/BDR/CLOSER/CRM/OPS) quando conhecido (Onda 44 / ACH-13-03). */
  agentRole?: string;
  organizationId?: string | null;
  userId?: string | null;
  providerUsed?: string;
  costInUsd?: number;
  /** Resultado da chamada (item 17). Ausente = 'success' (contrato dos chamadores atuais,
   *  que só registram após concluir). Falhas devem passar 'error' + errorCode categorizado. */
  status?: 'success' | 'error';
  /** Categoria sanitizada do erro (ex.: 'provider_error', 'guardrail_pii'). Nunca mensagem
   *  livre, prompt ou PII — o writer rejeita qualquer valor fora do padrão seguro. */
  errorCode?: string;
}

/** Nome lógico de cada adapter de provedor — usado como chave do circuit breaker, rótulo de
 * métrica/telemetria e na mensagem de erro agregada quando todos os provedores falham. */
export type ProviderName =
  | 'groq'
  | 'openai'
  | 'litellm'
  | 'vllm'
  | 'openrouter'
  | 'cloudflare'
  | 'embedding';
