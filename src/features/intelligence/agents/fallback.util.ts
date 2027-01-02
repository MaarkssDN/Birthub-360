import type { BindToolsInput } from '@langchain/core/language_models/chat_models';
import { ChatOpenAI } from '@langchain/openai';

const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
const GROQ_FALLBACK_MODEL = 'openai/gpt-oss-20b';
const OPENAI_FALLBACK_MODEL = 'gpt-4o-mini';

/** Chave só com espaços é chave ausente — não pode passar no filtro de disponibilidade. */
function envKey(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

/**
 * Modelos nativos da OpenAI (gpt-*, o1/o3/o4-*) não existem no Groq: mandá-los ao
 * Groq como primário garantia uma falha (e retries) antes do fallback, e o fallback
 * ainda trocava o modelo pedido por gpt-4o-mini em silêncio. `openai/gpt-oss-*` é
 * modelo hospedado no Groq, não na OpenAI — o prefixo com barra decide.
 */
function isNativeOpenAiModel(modelName: string): boolean {
  return /^(gpt-|o[134]-)/.test(modelName);
}

function groqCandidate(modelName: string): ChatOpenAI {
  return new ChatOpenAI({
    modelName,
    temperature: 0,
    apiKey: envKey('GROQ_API_KEY') || 'missing-key',
    maxRetries: 3,
    timeout: 30_000,
    configuration: { baseURL: GROQ_BASE_URL },
  });
}

function openAiCandidate(modelName: string): ChatOpenAI {
  return new ChatOpenAI({
    modelName,
    temperature: 0,
    apiKey: envKey('OPENAI_API_KEY') || 'missing-key',
    maxRetries: 3,
    timeout: 30_000,
  });
}

function buildCandidates(modelName: string): ChatOpenAI[] {
  const candidates = isNativeOpenAiModel(modelName)
    ? [openAiCandidate(modelName), groqCandidate(GROQ_FALLBACK_MODEL)]
    : [groqCandidate(modelName), openAiCandidate(OPENAI_FALLBACK_MODEL)];

  // Provedor local (Ollama) por último, só quando explicitamente configurado via
  // OLLAMA_BASE_URL — sem a env, comportamento idêntico ao anterior. Sem isso, os
  // especialistas do enxame não alcançavam o gateway local e falhavam sem chave
  // externa mesmo com modelo local no ar. Timeout maior: inferência em CPU é lenta.
  // URL inválida/não-http é ignorada: montar candidato com baseURL quebrada só
  // adiciona uma falha garantida ao fim da cadeia de fallback.
  const ollamaBaseUrl = envKey('OLLAMA_BASE_URL')?.replace(/\/$/, '');
  if (ollamaBaseUrl && /^https?:\/\//.test(ollamaBaseUrl)) {
    candidates.push(
      new ChatOpenAI({
        modelName: envKey('OLLAMA_MODEL') || 'local-llama3',
        temperature: 0,
        apiKey: 'ollama-local',
        maxRetries: 1,
        timeout: 180_000,
        configuration: { baseURL: `${ollamaBaseUrl}/v1` },
      }),
    );
  }

  return candidates;
}

/**
 * Monta o modelo primário (Groq) com fallback para OpenAI, pulando qualquer provedor sem API key
 * configurada. Quando `tools` é informado, cada candidato (primário e fallbacks) recebe bindTools
 * antes do fallback ser montado — sem isso, um fallback assumindo o lugar do primário no meio de
 * uma execução perderia acesso às ferramentas do agente.
 */
export function buildModelWithFallback(modelName: string, tools?: BindToolsInput[]) {
  const normalizedModelName = modelName?.trim();
  if (!normalizedModelName) {
    throw new Error('buildModelWithFallback: modelName vazio — nenhum modelo a executar.');
  }
  const candidates = buildCandidates(normalizedModelName);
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
