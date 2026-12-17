import {
  EMBEDDING_DIMENSIONS,
  getEmbeddingIdentity,
  type EmbeddingIdentity,
} from '../embedding-identity.js';

export interface VectorSearchQueryInput {
  tenantId: string;
  embedding: readonly number[];
  topK?: number;
  minSimilarity?: number;
  hnswEfSearch?: number;
  identity?: EmbeddingIdentity;
}

export interface VectorSearchHit {
  documentId: string;
  chunkId: string;
  tenantId: string;
  content: string;
  chunkIndex: number;
  documentVersion: number;
  contentHash: string;
  similarity: number;
}

export interface VectorDbExecutorPort {
  queryPartitionedHnsw(params: {
    sql: string;
    values: readonly unknown[];
    hnswEfSearch: number;
  }): Promise<VectorSearchHit[]>;
}

/**
 * Query sobre a fonte real do RAG (Document/DocumentChunk), não sobre a tabela legada
 * knowledge_embeddings sem migration/ingestão. Tenant, dimensão, gate e proveniência do
 * espaço vetorial são obrigatórios; executor deve rodar dentro do contexto RLS do tenant.
 */
export function buildHnswTenantVectorQuery(input: VectorSearchQueryInput): {
  sql: string;
  values: [string, string, number, number, string, string, string, string, string, string];
  hnswEfSearch: number;
} {
  const tenantId = input.tenantId?.trim();
  if (!tenantId) {
    throw new Error(
      'tenantId é obrigatório na busca semântica do PgVector (isolamento multi-tenant).',
    );
  }
  if (
    !Array.isArray(input.embedding) ||
    input.embedding.length !== EMBEDDING_DIMENSIONS ||
    !input.embedding.every(Number.isFinite)
  ) {
    throw new Error(`embedding deve ter exatamente ${EMBEDDING_DIMENSIONS} dimensões finitas.`);
  }

  const identity = input.identity ?? getEmbeddingIdentity();
  const vectorLiteral = `[${input.embedding.join(',')}]`;
  const topK = Math.min(Math.max(1, Math.trunc(input.topK ?? 5)), 50);
  const minSimilarity = Math.min(Math.max(-1, input.minSimilarity ?? 0.65), 1);
  const hnswEfSearch = Math.min(Math.max(10, Math.trunc(input.hnswEfSearch ?? 40)), 400);

  const sql = [
    'SELECT d."id" AS "documentId", c."id" AS "chunkId",',
    '       d."organizationId" AS "tenantId", c."content", c."chunkIndex",',
    '       d."version" AS "documentVersion",',
    `       COALESCE(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'contentHash', md5(c."content")) AS "contentHash",`,
    '       (1 - (c."vector" <=> $2::vector)) AS similarity',
    'FROM "DocumentChunk" c',
    'JOIN "Document" d ON d."id" = c."documentId"',
    'WHERE d."organizationId" = $1',
    '  AND c."vector" IS NOT NULL',
    `  AND d."metadata"->'embedding'->>'provider' = $5`,
    `  AND d."metadata"->'embedding'->>'model' = $6`,
    `  AND d."metadata"->'embedding'->>'dimensions' = $7`,
    `  AND d."metadata"->'embedding'->>'version' = $8`,
    `  AND d."metadata"->'embedding'->>'chunkingVersion' = $9`,
    `  AND COALESCE(d."metadata"->'embedding'->>'revision', '') = $10`,
    '  AND (1 - (c."vector" <=> $2::vector)) >= $3',
    'ORDER BY c."vector" <=> $2::vector ASC',
    'LIMIT $4',
  ].join('\n');

  return {
    sql,
    values: [
      tenantId,
      vectorLiteral,
      minSimilarity,
      topK,
      identity.provider,
      identity.model,
      String(identity.dimensions),
      identity.version,
      identity.chunkingVersion,
      identity.revision,
    ],
    hnswEfSearch,
  };
}

export class TenantPartitionedVectorService {
  constructor(private readonly db: VectorDbExecutorPort) {}

  async searchSimilarDocuments(input: VectorSearchQueryInput): Promise<VectorSearchHit[]> {
    const query = buildHnswTenantVectorQuery(input);
    const minSimilarity = query.values[2];
    const hits = await this.db.queryPartitionedHnsw(query);
    return hits.filter(
      (hit) =>
        hit.tenantId === input.tenantId.trim() &&
        Number.isFinite(hit.similarity) &&
        hit.similarity >= minSimilarity,
    );
  }
}
