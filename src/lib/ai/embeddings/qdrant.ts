/**
 * Cliente Qdrant secundário para embeddings.
 *
 * Fonte primária do RAG continua sendo pgvector. Aqui, tenant é obrigatório em toda operação,
 * a dimensão é a mesma da coluna vector(768), IDs são UUID determinísticos por
 * tenant/documento/chunk e busca sempre filtra tenant + aplica gate de relevância.
 */
import { createHash } from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import { EMBEDDING_DIMENSIONS } from '../embedding-identity.js';

// Coleção nova: a legada foi criada com 1536 dimensões e não é comparável ao espaço atual.
const COLLECTION_NAME = 'document_embeddings_v2_768';
const DEFAULT_SCORE_THRESHOLD = 0.65;

let qdrantClient: QdrantClient | null = null;

/** Qdrant é secundário/opt-in: sem URL configurada, nenhum ponto foi gravado por este caminho. */
export function isQdrantConfigured(): boolean {
  return Boolean(process.env.QDRANT_URL?.trim());
}

function getClient(): QdrantClient {
  if (!qdrantClient) {
    qdrantClient = new QdrantClient({
      url: process.env.QDRANT_URL || 'http://localhost:6333',
      ...(process.env.QDRANT_API_KEY ? { apiKey: process.env.QDRANT_API_KEY } : {}),
    });
  }
  return qdrantClient;
}

export interface EmbeddingMetadata {
  tenantId: string;
  documentId: string;
  documentType?: string;
  title?: string;
  chunkIndex?: number;
  embeddingProvider?: string;
  embeddingModel?: string;
  embeddingVersion?: string;
  [key: string]: unknown;
}

export interface SearchOptions {
  limit?: number;
  scoreThreshold?: number;
  filter?: {
    tenantId: string;
    documentType?: string;
  };
}

function requireTenantId(tenantId: string): string {
  const normalized = tenantId?.trim();
  if (!normalized) throw new Error('tenantId é obrigatório para qualquer operação no Qdrant.');
  return normalized;
}

function requireDocumentId(documentId: string): string {
  const normalized = documentId?.trim();
  if (!normalized) throw new Error('documentId é obrigatório para embeddings no Qdrant.');
  return normalized;
}

function validateVector(vector: number[]): void {
  if (
    !Array.isArray(vector) ||
    vector.length !== EMBEDDING_DIMENSIONS ||
    !vector.every(Number.isFinite)
  ) {
    throw new Error(
      `Vetor Qdrant inválido: esperado ${EMBEDDING_DIMENSIONS} dimensões finitas.`,
    );
  }
}

/** UUID determinístico (formato aceito pelo Qdrant), sem colisão por chunk ausente. */
export function qdrantPointId(tenantId: string, documentId: string, chunkIndex: number): string {
  if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
    throw new Error('chunkIndex inteiro >= 0 é obrigatório para upsert no Qdrant.');
  }
  const hex = createHash('sha256')
    .update(`${requireTenantId(tenantId)}\0${requireDocumentId(documentId)}\0${chunkIndex}`)
    .digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export async function initializeQdrantCollection(): Promise<void> {
  const client = getClient();
  const collections = await client.getCollections();
  const exists = collections.collections.some((c) => c.name === COLLECTION_NAME);
  if (exists) return;

  await client.createCollection(COLLECTION_NAME, {
    vectors: {
      size: EMBEDDING_DIMENSIONS,
      distance: 'Cosine',
    },
    optimizers_config: {
      default_segment_number: 2,
    },
    replication_factor: 1,
  });
}

export async function upsertEmbedding(
  tenantId: string,
  documentId: string,
  vector: number[],
  metadata: EmbeddingMetadata,
): Promise<string> {
  const tenant = requireTenantId(tenantId);
  const document = requireDocumentId(documentId);
  if (metadata.tenantId !== tenant || metadata.documentId !== document) {
    throw new Error('Metadados do embedding divergem do tenant/documento do upsert.');
  }
  validateVector(vector);
  const pointId = qdrantPointId(tenant, document, metadata.chunkIndex as number);

  await getClient().upsert(COLLECTION_NAME, {
    points: [
      {
        id: pointId,
        vector: [...vector],
        payload: {
          ...metadata,
          tenantId: tenant,
          documentId: document,
        },
      },
    ],
  });
  return pointId;
}

export async function searchEmbeddings(
  tenantId: string,
  queryVector: number[],
  options: SearchOptions = {},
): Promise<Array<{ id: string; score: number; payload: EmbeddingMetadata }>> {
  const tenant = requireTenantId(tenantId);
  if (options.filter?.tenantId && options.filter.tenantId !== tenant) {
    throw new Error('Filtro Qdrant diverge do tenant solicitado.');
  }
  validateVector(queryVector);

  const limit = Math.min(Math.max(Math.trunc(options.limit ?? 10) || 10, 1), 25);
  const requestedThreshold = options.scoreThreshold ?? DEFAULT_SCORE_THRESHOLD;
  const scoreThreshold = Number.isFinite(requestedThreshold)
    ? Math.min(1, Math.max(-1, requestedThreshold))
    : DEFAULT_SCORE_THRESHOLD;

  const response = await getClient().query(COLLECTION_NAME, {
    query: [...queryVector],
    limit,
    score_threshold: scoreThreshold,
    filter: {
      must: [
        { key: 'tenantId', match: { value: tenant } },
        ...(options.filter?.documentType
          ? [{ key: 'documentType', match: { value: options.filter.documentType } }]
          : []),
      ],
    },
    with_payload: true,
  });

  const points = 'points' in response ? response.points : response;
  return (points as any[])
    .filter((result) => result?.payload?.tenantId === tenant)
    .map((result) => ({
      id: String(result.id),
      score: typeof result.score === 'number' ? result.score : 0,
      payload: result.payload as EmbeddingMetadata,
    }));
}

export async function deleteDocumentEmbeddings(
  tenantId: string,
  documentId: string,
): Promise<void> {
  const tenant = requireTenantId(tenantId);
  const document = requireDocumentId(documentId);
  await getClient().delete(COLLECTION_NAME, {
    filter: {
      must: [
        { key: 'tenantId', match: { value: tenant } },
        { key: 'documentId', match: { value: document } },
      ],
    },
  });
}

export async function deleteTenantEmbeddings(tenantId: string): Promise<void> {
  const tenant = requireTenantId(tenantId);
  await getClient().delete(COLLECTION_NAME, {
    filter: {
      must: [{ key: 'tenantId', match: { value: tenant } }],
    },
  });
}
