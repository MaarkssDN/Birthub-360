/**
 * Identidade do espaço vetorial RAG.
 *
 * Dimensão igual NÃO significa vetores comparáveis: modelo/provedor diferentes ocupam espaços
 * diferentes. Toda escrita vetorial grava esta identidade e a busca semântica só compara chunks
 * cuja identidade é exatamente a ativa — trocar modelo sem reembedar degrada para palavra-chave,
 * nunca mistura espaços silenciosamente.
 */
export const EMBEDDING_DIMENSIONS = 768;
export const EMBEDDING_IDENTITY_VERSION = 'rag-embedding-v2';
export const CHUNKING_VERSION = 'chunking-v1';

export type EmbeddingProvider = 'local' | 'tei' | 'gateway';

export interface EmbeddingIdentity {
  provider: EmbeddingProvider;
  model: string;
  dimensions: typeof EMBEDDING_DIMENSIONS;
  version: typeof EMBEDDING_IDENTITY_VERSION;
  chunkingVersion: typeof CHUNKING_VERSION;
  revision: string;
}

const DEFAULT_LOCAL_MODEL = 'Xenova/multilingual-e5-base';

function requiredModel(value: string | undefined, envName: string): string {
  const model = value?.trim();
  if (!model) {
    throw new Error(
      `${envName} é obrigatório para o provedor de embeddings configurado; sem modelo explícito o RAG não gera nem compara vetores.`,
    );
  }
  return model;
}

export function getEmbeddingIdentity(env: NodeJS.ProcessEnv = process.env): EmbeddingIdentity {
  const provider = (env.EMBEDDINGS_PROVIDER || 'local').trim().toLowerCase();
  if (provider !== 'local' && provider !== 'gateway') {
    throw new Error(
      `EMBEDDINGS_PROVIDER inválido: "${provider}". Use "local" ou "gateway" (fail-closed, sem fallback implícito).`,
    );
  }

  if (provider === 'gateway') {
    return {
      provider,
      // Sem default: o antigo text-embedding-3-small devolve 1536 dimensões e só falhava
      // depois da chamada paga. Modelo gateway precisa ser escolhido e validado pelo operador.
      model: requiredModel(env.LITELLM_EMBEDDING_MODEL, 'LITELLM_EMBEDDING_MODEL'),
      dimensions: EMBEDDING_DIMENSIONS,
      version: EMBEDDING_IDENTITY_VERSION,
      chunkingVersion: CHUNKING_VERSION,
      revision: env.LITELLM_EMBEDDING_REVISION?.trim() || '',
    };
  }

  if (env.TEI_BASE_URL?.trim()) {
    return {
      provider: 'tei',
      model: requiredModel(env.TEI_EMBEDDING_MODEL, 'TEI_EMBEDDING_MODEL'),
      dimensions: EMBEDDING_DIMENSIONS,
      version: EMBEDDING_IDENTITY_VERSION,
      chunkingVersion: CHUNKING_VERSION,
      revision: env.TEI_EMBEDDING_REVISION?.trim() || '',
    };
  }

  return {
    provider: 'local',
    model: env.LOCAL_EMBEDDING_MODEL?.trim() || DEFAULT_LOCAL_MODEL,
    dimensions: EMBEDDING_DIMENSIONS,
    version: EMBEDDING_IDENTITY_VERSION,
    chunkingVersion: CHUNKING_VERSION,
    revision: env.LOCAL_EMBEDDING_REVISION?.trim() || '',
  };
}

export function embeddingIdentityFromMetadata(metadata: unknown): Partial<EmbeddingIdentity> | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const embedding = (metadata as Record<string, unknown>).embedding;
  if (!embedding || typeof embedding !== 'object') return null;
  return embedding as Partial<EmbeddingIdentity>;
}

export function hasCurrentEmbeddingIdentity(
  metadata: unknown,
  identity: EmbeddingIdentity = getEmbeddingIdentity(),
): boolean {
  const stored = embeddingIdentityFromMetadata(metadata);
  return Boolean(
    stored &&
      stored.provider === identity.provider &&
      stored.model === identity.model &&
      Number(stored.dimensions) === identity.dimensions &&
      stored.version === identity.version &&
      stored.chunkingVersion === identity.chunkingVersion &&
      (stored.revision || '') === identity.revision,
  );
}
