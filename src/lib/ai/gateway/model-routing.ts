/**
 * Roteamento de nomes lógicos de modelo → nome real que cada provedor espera. Isolado do resto
 * do gateway para que trocar de provedor (ou o modelo que um provedor resolve por baixo) nunca
 * exija tocar em regra de negócio: quem chama `getAiModel('local-llama3', ...)` continua
 * funcionando igual, só este arquivo muda.
 */

// Nome lógico mantido por compatibilidade com os serviços existentes. Renomeado de "gemini-pro"
// (IA-001): esse nome sugeria o Gemini real do Google, mas o alias sempre resolveu, por padrão,
// para um modelo Ollama local via litellm-config.yaml — nunca para o Gemini de verdade.
export const LOCAL_MODEL = 'local-llama3';

// O app usa nomes lógicos para não acoplar cada ferramenta a um provedor específico.
// O LiteLLM/Ollama resolve esses nomes conforme litellm-config.yaml / modelo instalado.
const MODEL_ALIASES: Record<string, string> = {
  'qwen-2.5-coder': 'qwen-coder',
  'deepseek-coder-v2': 'deepseek-coder',
};

const GROQ_MODEL_ALIASES: Record<string, string> = {
  'local-llama3': 'openai/gpt-oss-120b',
  'local-llama3-fast': 'openai/gpt-oss-20b',
  'gpt-4o': 'openai/gpt-oss-120b',
  'gpt-4o-mini': 'openai/gpt-oss-20b',
  'claude-sonnet': 'openai/gpt-oss-120b',
};

// OpenRouter só aceita ids no formato `fornecedor/modelo`. Os aliases lógicos (`local-llama3` etc.)
// espelham GROQ_MODEL_ALIASES: o mesmo gpt-oss que o Groq serve, também hospedado no OpenRouter —
// barato, com bom suporte a JSON estruturado e já presente em pricing.ts.
export const DEFAULT_OPENROUTER_MODEL = 'openai/gpt-oss-120b';

const OPENROUTER_MODEL_ALIASES: Record<string, string> = {
  'local-llama3': DEFAULT_OPENROUTER_MODEL,
  'local-llama3-fast': 'openai/gpt-oss-20b',
  'gpt-4o': DEFAULT_OPENROUTER_MODEL,
  'gpt-4o-mini': 'openai/gpt-oss-20b',
  'claude-sonnet': DEFAULT_OPENROUTER_MODEL,
};

// Aliases de código têm modelo próprio no OpenRouter e não são afetados por OPENROUTER_MODEL.
const OPENROUTER_CODER_ALIASES: Record<string, string> = {
  'qwen-coder': 'qwen/qwen-2.5-coder-32b-instruct',
  'deepseek-coder': 'deepseek/deepseek-coder',
};

/** Resolve o nome lógico pedido pelo chamador para o nome canônico usado internamente
 * (independente de provedor) — ex.: `qwen-2.5-coder` → `qwen-coder`. */
export function resolveModelName(modelName: string): string {
  return MODEL_ALIASES[modelName] || modelName;
}

/** Resolve o nome canônico para o nome específico que a API do Groq espera. */
export function resolveGroqModelName(resolvedModel: string): string {
  return GROQ_MODEL_ALIASES[resolvedModel] || resolvedModel;
}

/**
 * Resolve o nome canônico para um id válido no OpenRouter (`fornecedor/modelo`).
 *
 * - `openrouter/...` (pedido explícito, ex.: `openrouter/auto`) e aliases de código seguem o
 *   mapeamento fixo de sempre.
 * - `OPENROUTER_MODEL` (env), se definido, substitui o modelo usado para os aliases lógicos
 *   (`local-llama3`, `local-llama3-fast`, ...) e para nomes sem fornecedor.
 * - Ids já no formato `fornecedor/modelo` passam direto, exceto `groq/...` (id só do Groq).
 * - Qualquer outro nome (sem `/`, ou `groq/...`) cai no padrão, para nunca mandar ao OpenRouter
 *   um id que ele recusaria.
 */
export function resolveOpenRouterModelName(resolvedModel: string): string {
  if (resolvedModel.startsWith('openrouter/')) return resolvedModel;
  const coder = OPENROUTER_CODER_ALIASES[resolvedModel];
  if (coder) return coder;

  const override = process.env.OPENROUTER_MODEL?.trim();
  const alias = OPENROUTER_MODEL_ALIASES[resolvedModel];
  if (alias) return override || alias;

  if (resolvedModel.includes('/') && !resolvedModel.startsWith('groq/')) return resolvedModel;
  return override || DEFAULT_OPENROUTER_MODEL;
}

// Workers AI (Cloudflare) usa ids `@cf/...`/`@hf/...`. Padrão: Llama 3.3 70B fp8-fast — modelo de
// texto da Workers AI com JSON Mode e function calling documentados e disponível no endpoint
// compatível com OpenAI (`/ai/v1/chat/completions`). Os gpt-oss da Workers AI (`@cf/openai/...`)
// ficam de fora: a doc os lista só para a Responses API, não para Chat Completions.
export const DEFAULT_CLOUDFLARE_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const CLOUDFLARE_FAST_MODEL = '@cf/meta/llama-3.1-8b-instruct';

const CLOUDFLARE_MODEL_ALIASES: Record<string, string> = {
  'local-llama3': DEFAULT_CLOUDFLARE_MODEL,
  'local-llama3-fast': CLOUDFLARE_FAST_MODEL,
  'gpt-4o': DEFAULT_CLOUDFLARE_MODEL,
  'gpt-4o-mini': CLOUDFLARE_FAST_MODEL,
  'claude-sonnet': DEFAULT_CLOUDFLARE_MODEL,
};

/**
 * Resolve o nome canônico para um id válido na Workers AI da Cloudflare.
 *
 * - Ids nativos (`@cf/...`, `@hf/...`) passam direto.
 * - `CLOUDFLARE_AI_MODEL` (env), se definido, substitui o modelo de qualquer outro nome.
 * - Aliases lógicos (`local-llama3`, `local-llama3-fast`, ...) têm mapeamento próprio; qualquer
 *   outro nome (ids `fornecedor/modelo` do Groq/OpenRouter, aliases de código, `openrouter/...`)
 *   cai no padrão, para nunca mandar à Cloudflare um id que ela recusaria.
 */
export function resolveCloudflareModelName(resolvedModel: string): string {
  if (resolvedModel.startsWith('@cf/') || resolvedModel.startsWith('@hf/')) return resolvedModel;
  const override = process.env.CLOUDFLARE_AI_MODEL?.trim();
  if (override) return override;
  return CLOUDFLARE_MODEL_ALIASES[resolvedModel] || DEFAULT_CLOUDFLARE_MODEL;
}
