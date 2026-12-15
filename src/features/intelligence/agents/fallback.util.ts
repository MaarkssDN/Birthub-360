import type { BindToolsInput } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI } from '@langchain/openai';
import { logAiUsage } from '../../../lib/ai/usage-log.js';

/**
 * Fecha a lacuna AILog=0 do enxame: especialistas invocam o modelo direto
 * (fora do gateway), então nenhum AILog era gravado e a observabilidade
 * ficava cega. Callback registra uso real de cada chamada bem-sucedida;
 * logAiUsage nunca derruba a resposta (telemetria best-effort).
 */
export function buildUsageLogCallback(modelName: string, agentRole?: string) {
  let startedAt = 0;
  return {
    handleLLMStart: () => {
      startedAt = Date.now();
    },
    handleLLMEnd: (output: any) => {
      const genUsage = output?.generations?.[0]?.[0]?.message?.usage_metadata;
      const usage =
        output?.llmOutput?.tokenUsage ??
        output?.llmOutput?.usage ??
        (genUsage
          ? {
              promptTokens: genUsage.input_tokens,
              completionTokens: genUsage.output_tokens,
              totalTokens: genUsage.total_tokens,
            }
          : undefined);
      const total = usage?.totalTokens ?? usage?.total_tokens ?? 0;
      // Sem uso reportado pelo provedor, não grava linha zerada (dado falso na observabilidade).
      if (!total) return;
      void logAiUsage({
        model: modelName,
        usage: {
          promptTokens: usage?.promptTokens ?? usage?.prompt_tokens ?? 0,
          completionTokens: usage?.completionTokens ?? usage?.completion_tokens ?? 0,
          totalTokens: total,
        },
        latencyMs: startedAt ? Date.now() - startedAt : 0,
        promptId: 'swarm-specialist',
        agentRole,
      });
    },
  };
}

function buildCandidates(modelName: string, agentRole?: string): ChatOpenAI[] {
  // Nome do modelo ao lado de cada candidato: ChatOpenAI não expõe `modelName`
  // público nos tipos atuais (TS2339 derrubava o typecheck/build do CI).
  const candidates: Array<{ llm: ChatOpenAI; model: string }> = [
    {
      model: modelName,
      llm: new ChatOpenAI({
        modelName,
        temperature: 0,
        apiKey: process.env.GROQ_API_KEY || 'missing-key',
        maxRetries: 3,
        timeout: 30_000,
        configuration: { baseURL: 'https://api.groq.com/openai/v1' },
      }),
    },
    {
      model: 'gpt-4o-mini',
      llm: new ChatOpenAI({
        modelName: 'gpt-4o-mini',
        temperature: 0,
        apiKey: process.env.OPENAI_API_KEY || 'missing-key',
        maxRetries: 3,
        timeout: 30_000,
      }),
    },
  ];

  // Provedor local (Ollama) por último, só quando explicitamente configurado via
  // OLLAMA_BASE_URL — sem a env, comportamento idêntico ao anterior. Sem isso, os
  // especialistas do enxame não alcançavam o gateway local e falhavam sem chave
  // externa mesmo com modelo local no ar. Timeout maior: inferência em CPU é lenta.
  const ollamaBaseUrl = process.env.OLLAMA_BASE_URL?.replace(/\/$/, '');
  if (ollamaBaseUrl) {
    const ollamaModel = process.env.OLLAMA_MODEL || 'local-llama3';
    candidates.push({
      model: ollamaModel,
      llm: new ChatOpenAI({
        modelName: ollamaModel,
        temperature: 0,
        apiKey: 'ollama-local',
        maxRetries: 1,
        timeout: 180_000,
        configuration: { baseURL: `${ollamaBaseUrl}/v1` },
      }),
    });
  }

  return candidates.map(({ llm, model }) => {
    llm.callbacks = [buildUsageLogCallback(model, agentRole) as any];
    return llm;
  });
}

/**
 * Monta o modelo primário (Groq) com fallback para OpenAI, pulando qualquer provedor sem API key
 * configurada. Quando `tools` é informado, cada candidato (primário e fallbacks) recebe bindTools
 * antes do fallback ser montado — sem isso, um fallback assumindo o lugar do primário no meio de
 * uma execução perderia acesso às ferramentas do agente.
 */
export function buildModelWithFallback(
  modelName: string,
  tools?: BindToolsInput[],
  agentRole?: string,
) {
  const candidates = buildCandidates(modelName, agentRole);
  const available = candidates.filter((llm) => llm.apiKey !== 'missing-key');

  // Fail-fast: sem nenhuma chave configurada, o candidato "cru" chamaria Groq/OpenAI com
  // apiKey='missing-key' e só falharia várias camadas depois, dentro do LangChain, com um 401
  // genérico. Mesmo padrão de erro explícito já usado em groq.provider.ts — o chamador (run()/
  // runWithTools() em base.agent.ts) já converte esta exceção num `{ error: message }` honesto.
  if (available.length === 0) {
    throw new Error(
      'Nenhum provedor de IA configurado (GROQ_API_KEY, OPENAI_API_KEY e OLLAMA_BASE_URL ausentes) — não é possível executar o agente.',
    );
  }

  const bind = (llm: ChatOpenAI) => (tools ? llm.bindTools(tools) : llm);

  const [primary, ...fallbacks] = available;
  const primaryBound = bind(primary);

  if (fallbacks.length === 0) return primaryBound;

  return primaryBound.withFallbacks({ fallbacks: fallbacks.map(bind) });
}

// Mantido para não obrigar troca simultânea de todos os call sites — delega para
// buildModelWithFallback, que agora cobre os dois casos (com e sem tools) num único lugar.
export function buildModelWithFallbackAndTools(modelName: string, tools: BindToolsInput[]) {
  return buildModelWithFallback(modelName, tools);
}
