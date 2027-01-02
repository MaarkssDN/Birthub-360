/**
 * Geração de embeddings com identidade de espaço vetorial explícita.
 *
 * Provedor desconhecido, modelo gateway ausente e tenant divergente do contexto ativo são
 * fail-closed: nenhum fallback silencioso troca o espaço vetorial ou grava/busca em outro tenant.
 */
import { getTenantId } from '../../async-context.js';
import {
  EMBEDDING_DIMENSIONS,
  getEmbeddingIdentity,
} from '../embedding-identity.js';
import {
  type EmbeddingMetadata,
  initializeQdrantCollection,
  searchEmbeddings,
  upsertEmbedding,
} from '../embeddings/qdrant.js';
import { callProvider } from './circuit-breaker.js';
import { normalizeApiBaseUrl, resolveEmbeddingTimeoutMs } from './http-client.js';
import { readProviderError } from './redaction.js';

const MAX_EMBEDDING_INPUT_CHARS = 100_000;

function shouldUseQdrant(): boolean {
  return Boolean(process.env.QDRANT_URL && process.env.QDRANT_URL !== 'local');
}

function assertTenantMatchesContext(tenantId: string | undefined): void {
  if (tenantId === undefined) return;
  const normalized = tenantId.trim();
  if (!normalized || getTenantId() !== normalized) {
    throw new Error(
      'Embedding com tenant exige contexto ativo idêntico ao tenantId solicitado (fail-closed).',
    );
  }
}

export const generateEmbedding = async (
  text: string,
  kind: 'query' | 'passage' = 'passage',
  options?: {
    tenantId?: string;
    documentId?: string;
    metadata?: Omit<EmbeddingMetadata, 'tenantId' | 'documentId'>;
  },
): Promise<number[]> => {
  assertTenantMatchesContext(options?.tenantId);
  if (options?.documentId !== undefined && !options.documentId.trim()) {
    throw new Error('documentId do embedding não pode ser vazio.');
  }

  const identity = getEmbeddingIdentity();
  let embedding: number[];

  if (identity.provider !== 'gateway') {
    const { embedLocal } = await import('../local-embeddings.js');
    embedding = await embedLocal(text, kind);
  } else {
    const normalizedText = text.trim();
    if (!normalizedText) throw new Error('O texto do embedding não pode ser vazio.');
    if (normalizedText.length > MAX_EMBEDDING_INPUT_CHARS) {
      throw new Error(`O texto do embedding excede ${MAX_EMBEDDING_INPUT_CHARS} caracteres.`);
    }

    const litellmUrl = normalizeApiBaseUrl(process.env.LITELLM_URL || 'http://localhost:4000');
    const litellmKey = process.env.LITELLM_KEY || 'sk-litellm';
    // Prefixo query/passage só para modelos e5; aplicá-lo a outro modelo mudaria o texto
    // embedado sem necessidade e quebraria comparabilidade com o corpus desse modelo.
    const input = /e5/i.test(identity.model)
      ? `${kind}: ${normalizedText}`
      : normalizedText;

    embedding = await callProvider('embedding', async () => {
      const response = await fetch(`${litellmUrl}/v1/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${litellmKey}`,
        },
        body: JSON.stringify({ model: identity.model, input }),
        signal: AbortSignal.timeout(resolveEmbeddingTimeoutMs()),
      });

      if (!response.ok) {
        throw new Error(
          `Falha ao gerar embedding (HTTP ${response.status}): ${await readProviderError(response)}`,
        );
      }

      const data = (await response.json()) as { data?: Array<{ embedding?: unknown }> };
      const embeddingResult = data.data?.[0]?.embedding;
      if (
        !Array.isArray(embeddingResult) ||
        embeddingResult.length === 0 ||
        !embeddingResult.every(Number.isFinite)
      ) {
        throw new Error('O provedor retornou um embedding inválido.');
      }
      if (embeddingResult.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(
          `O provedor gateway devolveu ${embeddingResult.length} dimensões, mas a coluna espera ${EMBEDDING_DIMENSIONS}.`,
        );
      }
      return [...embeddingResult] as number[];
    });
  }

  if (shouldUseQdrant() && options?.tenantId && options?.documentId) {
    // Qdrant é fonte secundária: falha aqui não inventa sucesso nem derruba o vetor pgvector,
    // mas fica observável. Tenant/documento já foram validados contra o contexto acima.
    try {
      await initializeQdrantCollection();
      await upsertEmbedding(options.tenantId, options.documentId, embedding, {
        ...options.metadata,
        tenantId: options.tenantId,
        documentId: options.documentId,
        embeddingProvider: identity.provider,
        embeddingModel: identity.model,
        embeddingVersion: identity.version,
      });
    } catch (error) {
      console.error('Erro ao armazenar embedding no Qdrant (continuando sem Qdrant):', error);
    }
  }

  return embedding;
};

export const searchSemanticEmbeddings = async (
  tenantId: string,
  queryVector: number[],
  options?: {
    limit?: number;
    scoreThreshold?: number;
    documentType?: string;
  },
): Promise<Array<{ id: string; score: number; payload: EmbeddingMetadata }>> => {
  assertTenantMatchesContext(tenantId);
  if (!shouldUseQdrant()) {
    throw new Error('Qdrant não está configurado. Defina QDRANT_URL no .env');
  }

  await initializeQdrantCollection();
  return searchEmbeddings(tenantId, queryVector, {
    limit: options?.limit,
    scoreThreshold: options?.scoreThreshold,
    filter: options?.documentType
      ? { tenantId, documentType: options.documentType }
      : { tenantId },
  });
};
