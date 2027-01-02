import { env } from '../../config/env.js';
import { getTenantId, TenantContextMissingError } from '../../lib/async-context.js';
import { getEmbeddingIdentity } from '../../lib/ai/embedding-identity.js';
import { generateEmbedding } from '../../lib/ai/gateway.js';
import { logger } from '../../lib/logger.js';
import { withRlsContext } from '../../lib/prisma.js';
import { toVectorLiteral } from './ingestion.service.js';
import type { SearchHit, SearchResponse } from './knowledge.types.js';
import { rerankerService } from './services/reranker.service.js';
import { hasVectorSupport } from './vector-support.js';

export type { SearchHit, SearchResponse } from './knowledge.types.js';

/** Constante de suavização do Reciprocal Rank Fusion. 60 é o valor do paper original (Cormack et al.). */
const RRF_K = 60;

/** Quantos candidatos cada estratégia traz antes da fusão. Maior que o `limit` final de propósito. */
const MIN_CANDIDATES_PER_STRATEGY = 20;

/** Fallback se um mock/config parcial não trouxer o gate (o schema de env sempre define o valor). */
const DEFAULT_MIN_SEMANTIC_SIMILARITY = 0.65;

function minSemanticSimilarity(): number {
  const configured = env.KNOWLEDGE_MIN_SEMANTIC_SIMILARITY;
  return Number.isFinite(configured) ? configured : DEFAULT_MIN_SEMANTIC_SIMILARITY;
}

/** Escapa curingas do ILIKE para a query do usuário ser texto literal, não padrão. */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

interface RawRow {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  content: string;
  chunkIndex: number;
  documentVersion?: number;
  contentHash?: string;
  startOffset?: number | null;
  endOffset?: number | null;
  similarity?: number;
}



export class SearchService {
  /**
   * Busca híbrida na Base de Conhecimento do tenant.
   *
   * Combina similaridade vetorial (pgvector, cosseno) com casamento textual do Postgres e funde
   * os dois rankings por RRF. As duas metades se cobrem: o vetorial acha "como reduzir sinistro"
   * num texto que fala de "roubo de carga", e o textual acha código de produto e CNPJ, que o
   * embedding costuma errar.
   *
   * Importante: as queries abaixo são cruas, e a extensão de RLS do Prisma só intercepta operações
   * de model — por isso rodam via `withRlsContext` (seta app.current_tenant_id na transação) E
   * também filtram `organizationId` explicitamente no WHERE. As duas camadas são redundantes de
   * propósito: sem a primeira, a RLS com FORCE simplesmente devolve zero linhas sempre (silencioso,
   * sem erro) mesmo com o WHERE certo; sem a segunda, um bug futuro no contexto de tenant vazaria
   * documentos entre organizações.
   */
  async hybridSearch(organizationId: string, query: string, limit = 8): Promise<SearchResponse> {
    // Fail-closed de tenant: o argumento precisa coincidir com o contexto RLS ativo. Sem
    // contexto (job/tool fora de requestContext.run) ou com contexto de outra organização,
    // nenhuma query roda — retrieval nunca depende só do filtro explícito nem de bypass.
    const tenantId = organizationId?.trim();
    if (!tenantId || getTenantId() !== tenantId) {
      throw new TenantContextMissingError(
        'Busca na Base de Conhecimento exige contexto de tenant ativo e idêntico ao organizationId solicitado.',
      );
    }

    const trimmed = query.trim();
    if (!trimmed) {
      return { hits: [], semanticAvailable: true, keywordAvailable: true, query: trimmed };
    }
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 8, 1), 25);

    const candidates = Math.min(50, Math.max(MIN_CANDIDATES_PER_STRATEGY, safeLimit * 2));
    const [semanticRows, keywordRows] = await Promise.all([
      this.semanticSearch(tenantId, trimmed, candidates),
      this.keywordSearch(tenantId, trimmed, candidates),
    ]);

    const semanticAvailable = semanticRows !== null;
    const keywordAvailable = keywordRows !== null;

    if (!semanticAvailable && !keywordAvailable) {
      throw new Error(
        'Base de Conhecimento temporariamente indisponível: falha nas buscas semântica e textual.',
      );
    }

    const fused = this.fuse(semanticRows ?? [], keywordRows ?? []);
    const reordered = await this.applyReranking(trimmed, fused);

    return {
      hits: reordered.slice(0, safeLimit),
      semanticAvailable,
      keywordAvailable,
      query: trimmed,
    };
  }

  /**
   * DEC-11 (dossiê CPI, opção A): reordena os top-N candidatos já fundidos pelo RRF via
   * `rerankerService` (ver `./services/reranker.service.ts` para a justificativa LLM vs.
   * cross-encoder e o fallback fail-safe interno). Só a janela de `KNOWLEDGE_RERANK_CANDIDATES`
   * primeiros candidatos paga o custo de IA — o restante (além dessa janela) mantém a ordem do
   * RRF sem chamada adicional, porque `hybridSearch` normalmente já corta bem antes disso
   * (`limit` default 8 < janela padrão 20).
   *
   * Se o reranking estiver desligado (`KNOWLEDGE_RERANK_ENABLED=false`, o padrão) ou a chamada
   * falhar, `rerankerService.rerank` já devolve a janela na ordem original do RRF — este método
   * nunca lança, então uma falha de reranking nunca derruba a busca inteira.
   */
  private async applyReranking(query: string, fused: SearchHit[]): Promise<SearchHit[]> {
    if (fused.length === 0) return fused;

    const window = fused.slice(0, env.KNOWLEDGE_RERANK_CANDIDATES);
    const remainder = fused.slice(env.KNOWLEDGE_RERANK_CANDIDATES);
    const reranked = await rerankerService.rerank(query, window, window.length);
    return [...reranked, ...remainder];
  }

  /**
   * Busca vetorial. Retorna `null` (e não `[]`) quando o provedor de embeddings falha, para que o
   * chamador consiga distinguir "não achei nada" de "a busca semântica está fora do ar".
   */
  private async semanticSearch(organizationId: string, query: string, candidates: number): Promise<RawRow[] | null> {
    // Banco sem pgvector: nem gera o embedding, que custa uma chamada paga para nada.
    if (!(await hasVectorSupport())) return null;

    let embedding: number[];
    try {
      // 'query' e não 'passage': o modelo e5 distingue os dois papéis e a recuperação piora
      // sensivelmente se a consulta for embedada como se fosse um documento.
      embedding = await generateEmbedding(query, 'query');
    } catch (err: any) {
      logger.warn({ err }, 'Busca semântica indisponível; usando apenas palavra-chave');
      return null;
    }

    try {
      // `<=>` é a distância de cosseno do pgvector (0 = idêntico, 2 = oposto), então a
      // similaridade é `1 - distância`. Gate de relevância: vizinho abaixo do mínimo não
      // entra no RRF/contexto só por ser o mais próximo disponível.
      const minSimilarity = minSemanticSimilarity();
      const identity = getEmbeddingIdentity();
      const probes = Math.min(100, Math.max(1, Math.trunc(env.KNOWLEDGE_IVFFLAT_PROBES) || 10));
      const rows = await withRlsContext(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ivfflat.probes = ${probes}`);
        return tx.$queryRaw<RawRow[]>`
                SELECT
                    c."id"         AS "chunkId",
                    c."documentId" AS "documentId",
                    d."title"      AS "documentTitle",
                    c."content"    AS "content",
                    c."chunkIndex" AS "chunkIndex",
                    d."version" AS "documentVersion",
                COALESCE((d."metadata"->>'truncated')::boolean, false) AS "documentTruncated",
                NULLIF(d."metadata"->>'originalChunkCount', '')::int AS "originalChunkCount",
                    COALESCE(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'contentHash', md5(c."content")) AS "contentHash",
                    NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'startOffset', '')::int AS "startOffset",
                    NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'endOffset', '')::int AS "endOffset",
                    1 - (c."vector" <=> ${toVectorLiteral(embedding)}::vector) AS "similarity"
                FROM "DocumentChunk" c
                JOIN "Document" d ON d."id" = c."documentId"
                WHERE d."organizationId" = ${organizationId}
                  AND c."vector" IS NOT NULL
                  AND d."metadata"->'embedding'->>'provider' = ${identity.provider}
                  AND d."metadata"->'embedding'->>'model' = ${identity.model}
                  AND d."metadata"->'embedding'->>'dimensions' = ${String(identity.dimensions)}
                  AND d."metadata"->'embedding'->>'version' = ${identity.version}
                  AND d."metadata"->'embedding'->>'chunkingVersion' = ${identity.chunkingVersion}
                  AND COALESCE(d."metadata"->'embedding'->>'revision', '') = ${identity.revision}
                  AND 1 - (c."vector" <=> ${toVectorLiteral(embedding)}::vector) >= ${minSimilarity}
                ORDER BY c."vector" <=> ${toVectorLiteral(embedding)}::vector
                LIMIT ${candidates}
            `;
      });
      // Defesa em profundidade (e contrato testável sem Postgres): nunca confiar só no SQL.
      return rows.filter(
        (row) => row.similarity != null && Number.isFinite(row.similarity) && row.similarity >= minSimilarity,
      );
    } catch (err: any) {
      logger.error({ err }, 'Falha na consulta vetorial da Base de Conhecimento');
      return null;
    }
  }

  /**
   * Busca textual via full-text search do Postgres, com fallback para ILIKE.
   *
   * Usamos a configuração `portuguese` para que radicalização e stopwords funcionem no idioma dos
   * documentos. `websearch_to_tsquery` aceita a sintaxe que o usuário já conhece de buscador
   * (aspas para frase exata, `-` para excluir) sem quebrar em entrada malformada.
   */
  private async keywordSearch(organizationId: string, query: string, candidates: number): Promise<RawRow[] | null> {
    const titlePattern = `%${escapeLikePattern(query)}%`;
    try {
      return await withRlsContext(
        (tx) => tx.$queryRaw<RawRow[]>`
                SELECT
                    c."id"         AS "chunkId",
                    c."documentId" AS "documentId",
                    d."title"      AS "documentTitle",
                    c."content"    AS "content",
                    c."chunkIndex" AS "chunkIndex",
                    d."version" AS "documentVersion",
                COALESCE((d."metadata"->>'truncated')::boolean, false) AS "documentTruncated",
                NULLIF(d."metadata"->>'originalChunkCount', '')::int AS "originalChunkCount",
                    COALESCE(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'contentHash', md5(c."content")) AS "contentHash",
                    NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'startOffset', '')::int AS "startOffset",
                    NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'endOffset', '')::int AS "endOffset"
                FROM "DocumentChunk" c
                JOIN "Document" d ON d."id" = c."documentId"
                WHERE d."organizationId" = ${organizationId}
                  AND (
                    to_tsvector('portuguese', c."content")
                      @@ websearch_to_tsquery('portuguese', ${query})
                    OR d."title" ILIKE ${titlePattern} ESCAPE '\\'
                  )
                ORDER BY ts_rank(
                    to_tsvector('portuguese', c."content"),
                    websearch_to_tsquery('portuguese', ${query})
                ) DESC, d."title" ASC, c."chunkIndex" ASC
                LIMIT ${candidates}
            `,
      );
    } catch (err: any) {
      logger.warn({ err }, 'Full-text search falhou; caindo para ILIKE');
      try {
        const likePattern = `%${escapeLikePattern(query)}%`;
        return await withRlsContext(
          (tx) => tx.$queryRaw<RawRow[]>`
                    SELECT
                        c."id"         AS "chunkId",
                        c."documentId" AS "documentId",
                        d."title"      AS "documentTitle",
                        c."content"    AS "content",
                        c."chunkIndex" AS "chunkIndex",
                        d."version" AS "documentVersion",
                COALESCE((d."metadata"->>'truncated')::boolean, false) AS "documentTruncated",
                NULLIF(d."metadata"->>'originalChunkCount', '')::int AS "originalChunkCount",
                        COALESCE(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'contentHash', md5(c."content")) AS "contentHash",
                        NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'startOffset', '')::int AS "startOffset",
                        NULLIF(d."metadata"->'chunkProvenance'->c."chunkIndex"->>'endOffset', '')::int AS "endOffset"
                    FROM "DocumentChunk" c
                    JOIN "Document" d ON d."id" = c."documentId"
                    WHERE d."organizationId" = ${organizationId}
                      AND (c."content" ILIKE ${likePattern} ESCAPE '\\' OR d."title" ILIKE ${likePattern} ESCAPE '\\')
                    ORDER BY d."title" ASC, c."chunkIndex" ASC, c."id" ASC
                    LIMIT ${candidates}
                `,
        );
      } catch (fallbackErr: any) {
        logger.error({ err: fallbackErr }, 'Busca por palavra-chave falhou');
        return null;
      }
    }
  }

  /**
   * Reciprocal Rank Fusion: cada lista contribui `1 / (K + posição)` para o score do trecho.
   * A vantagem sobre somar os scores brutos é não precisar normalizar escalas incomparáveis
   * (similaridade de cosseno vs. ts_rank), que é exatamente o caso aqui.
   */
  private fuse(semantic: RawRow[], keyword: RawRow[]): SearchHit[] {
    const merged = new Map<string, SearchHit>();

    const absorb = (rows: RawRow[], source: 'semantic' | 'keyword') => {
      rows.forEach((row, index) => {
        const existing = merged.get(row.chunkId);
        const contribution = 1 / (RRF_K + index + 1);

        if (existing) {
          existing.score += contribution;
          if (!existing.matchedBy.includes(source)) existing.matchedBy.push(source);
          if (source === 'semantic' && row.similarity != null) {
            existing.similarity = row.similarity;
          }
          return;
        }

        merged.set(row.chunkId, {
          chunkId: row.chunkId,
          documentId: row.documentId,
          documentTitle: row.documentTitle,
          content: row.content,
          chunkIndex: row.chunkIndex,
          matchedBy: [source],
          similarity: source === 'semantic' && row.similarity != null ? row.similarity : null,
          score: contribution,
          citation: {
            citationId: `${row.documentId}:v${row.documentVersion ?? 1}:${row.chunkIndex}:${row.contentHash ?? 'sem-hash'}`,
            documentVersion: row.documentVersion ?? 1,
            contentHash: row.contentHash ?? '',
            startOffset: row.startOffset ?? null,
            endOffset: row.endOffset ?? null,
            documentTruncated: row.documentTruncated ?? false,
            originalChunkCount: row.originalChunkCount ?? null,
          },
        });
      });
    };

    absorb(semantic, 'semantic');
    absorb(keyword, 'keyword');

    return [...merged.values()].sort((a, b) => b.score - a.score);
  }
}

export const searchService = new SearchService();
