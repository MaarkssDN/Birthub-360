import { createHash } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { getTenantId, TenantContextMissingError } from '../../lib/async-context.js';
import {
  getEmbeddingIdentity,
  hasCurrentEmbeddingIdentity,
  type EmbeddingIdentity,
} from '../../lib/ai/embedding-identity.js';
import { generateEmbedding } from '../../lib/ai/gateway.js';
import {
  deleteDocumentEmbeddings,
  isQdrantConfigured,
} from '../../lib/ai/embeddings/qdrant.js';
import { logger } from '../../lib/logger.js';
import { prisma, withRlsContext } from '../../lib/prisma.js';
import type { IngestResult } from '../../shared/contracts/ingestion.contract.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { chunkTextWithOffsets, normalizeText } from './chunking.js';
import { citationStatus, parseCitationId } from './citation.js';
import { hasVectorSupport } from './vector-support.js';

/** Quantos embeddings pedimos em paralelo ao provedor. Acima disso o LiteLLM começa a dar 429. */
const EMBEDDING_CONCURRENCY = 4;

/** Teto de trechos por documento — evita que um PDF gigante consuma a cota de embeddings inteira. */
const MAX_CHUNKS_PER_DOCUMENT = 400;

/**
 * Teto genérico de itens para `mapWithConcurrency` — a função é usada só com arrays já truncados a
 * `MAX_CHUNKS_PER_DOCUMENT` (bem abaixo deste teto), mas o laço abaixo é escrito para nunca confiar
 * apenas no comprimento do array de entrada (que, sendo genérico, poderia vir de um chamador futuro
 * sem truncamento prévio) — sempre reclampado explicitamente contra uma constante fixa.
 */
const MAX_MAP_WITH_CONCURRENCY_ITEMS = 10_000;

export interface IngestOptions {
  organizationId: string;
  title: string;
  content: string;
  sourceType?: 'text' | 'file';
  sourceName?: string;
  createdBy?: string;
  /** Retry da mesma ingestão deve devolver o mesmo documento, não duplicar chunks. */
  idempotencyKey?: string;
}

export type { IngestResult };

/**
 * Executa `worker` sobre `items` com paralelismo limitado, preservando a ordem do resultado.
 * Um `Promise.all` puro dispararia centenas de chamadas de embedding de uma vez.
 */
async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  // Reclampado explicitamente (nunca só `items.length` cru) — ver comentário de
  // MAX_MAP_WITH_CONCURRENCY_ITEMS acima.
  const itemCount = Math.min(items.length, MAX_MAP_WITH_CONCURRENCY_ITEMS);
  const results = new Array<R>(itemCount);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, itemCount) }, async () => {
    while (cursor < itemCount) {
      const index = cursor++;
      results[index] = await worker(items[index], index);
    }
  });

  await Promise.all(runners);
  return results;
}

/** Formata o vetor no literal que o pgvector aceita: `[0.1,0.2,...]`. */
function toVectorLiteral(embedding: number[]): string {
  return `[${embedding.join(',')}]`;
}

function assertTenantContext(organizationId: string): string {
  const tenantId = organizationId?.trim();
  if (!tenantId || getTenantId() !== tenantId) {
    throw new TenantContextMissingError(
      'Ingestão/reembedding exige contexto de tenant ativo e idêntico ao organizationId solicitado.',
    );
  }
  return tenantId;
}

function asMetadata(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function chunkProvenance(chunks: ReturnType<typeof chunkTextWithOffsets>) {
  return chunks.map((chunk) => ({
    chunkIndex: chunk.chunkIndex,
    startOffset: chunk.startOffset,
    endOffset: chunk.endOffset,
    contentHash: sha256(chunk.content),
  }));
}

function metadataWithEmbedding(
  existing: unknown,
  identity: EmbeddingIdentity,
  vectorReady: boolean,
  embeddingFailures: number,
  extra: Record<string, unknown> = {},
): Prisma.InputJsonValue {
  return {
    ...asMetadata(existing),
    ...extra,
    embedding: vectorReady
      ? {
          ...identity,
          status: embeddingFailures > 0 ? 'partial' : 'ready',
          embeddingFailures,
          embeddedAt: new Date().toISOString(),
        }
      : {
          status: 'unavailable',
          embeddingFailures,
          embeddedAt: new Date().toISOString(),
        },
  } as Prisma.InputJsonValue;
}

/**
 * Remove pontos secundários antigos do documento. Fail-closed quando Qdrant está
 * configurado: conteúdo/modelo novo nunca convive com vetor antigo pesquisável.
 */
async function purgeSecondaryEmbeddings(
  organizationId: string,
  documentId: string,
): Promise<void> {
  if (isQdrantConfigured()) {
    await deleteDocumentEmbeddings(organizationId, documentId);
  }
}

export class IngestionService {
  /**
   * Cria um documento, fatia o conteúdo e gera os embeddings de cada trecho.
   *
   * Falha de embedding NÃO aborta a ingestão: o trecho é gravado com vetor nulo, continua
   * pesquisável por palavra-chave e pode ser revetorizado depois com `reembedDocument`. Perder o
   * documento inteiro porque a API de embeddings piscou seria um péssimo negócio para o usuário.
   */
  async ingestText(options: IngestOptions): Promise<IngestResult> {
    const { title, content, sourceType = 'text', sourceName, createdBy } = options;
    const organizationId = assertTenantContext(options.organizationId);
    const embeddingIdentity = getEmbeddingIdentity();

    const normalizedTitle = title.trim();
    if (!normalizedTitle) throw new Error('O título do documento é obrigatório.');
    if (!content.trim()) throw new Error('O conteúdo do documento está vazio.');

    const allChunkDetails = chunkTextWithOffsets(content);
    const allChunks = allChunkDetails.map((chunk) => chunk.content);
    if (allChunks.length === 0) throw new Error('Não foi possível extrair texto deste documento.');

    const chunkDetails = allChunkDetails.slice(0, MAX_CHUNKS_PER_DOCUMENT);
    const chunks = chunkDetails.map((chunk) => chunk.content);
    if (allChunks.length > chunks.length) {
      logger.warn(
        { title: normalizedTitle, total: allChunks.length, kept: chunks.length },
        'Documento excedeu o limite de trechos; o excedente foi descartado',
      );
    }

    const contentHash = sha256(`${normalizedTitle}\0${sourceType}\0${sourceName ?? ''}\0${normalizeText(content)}`);
    const idempotencyKey = options.idempotencyKey?.trim() || `sha256:${contentHash}`;
    const existing = await prisma.document.findFirst({
      where: {
        organizationId,
        metadata: { path: ['idempotencyKey'], equals: idempotencyKey },
      },
    });
    if (existing) {
      const metadata = asMetadata(existing.metadata);
      const embedding = asMetadata(metadata.embedding);
      return {
        id: existing.id,
        title: existing.title,
        chunkCount: existing.chunkCount,
        embeddingFailures:
          typeof embedding.embeddingFailures === 'number' ? embedding.embeddingFailures : 0,
      };
    }

    // Num banco sem pgvector não adianta nem pedir os embeddings: não há onde gravá-los.
    const vectorReady = await hasVectorSupport();

    // O título entra junto de cada trecho no texto embedado (mas não no conteúdo gravado):
    // dá contexto ao vetor sem poluir o texto que será exibido como resultado da busca.
    const embeddings = vectorReady
      ? await mapWithConcurrency(chunks, EMBEDDING_CONCURRENCY, async (chunk) => {
          try {
            return await generateEmbedding(`${normalizedTitle}\n\n${chunk}`, 'passage');
          } catch (err: any) {
            logger.error({ err, title: normalizedTitle }, 'Falha ao gerar embedding do trecho');
            return null;
          }
        })
      : chunks.map(() => null);

    const embeddingFailures = vectorReady ? embeddings.filter((embedding) => !embedding).length : chunks.length;
    const chunkCount = Math.min(chunks.length, MAX_CHUNKS_PER_DOCUMENT);
    // Documento + chunks + metadados finais numa única transação: retry/crash não deixa
    // documento parcial pesquisável nem chunkCount divergente. Embeddings são gerados antes,
    // fora da transação, para não segurar lock durante chamada de provedor.
    const document = await withRlsContext(async (tx) => {
      const created = await tx.document.create({
        data: {
          title: normalizedTitle,
          content,
          organizationId,
          sourceType,
          sourceName,
          createdBy,
          chunkCount,
          metadata: metadataWithEmbedding({}, embeddingIdentity, vectorReady, embeddingFailures, {
            originalChunkCount: allChunks.length,
            truncated: allChunks.length > chunks.length,
            idempotencyKey,
            contentHash,
            chunkProvenance: chunkProvenance(chunkDetails),
          }),
        },
      });

      for (let i = 0; i < chunkCount; i++) {
        const embedding = embeddings[i];
        if (vectorReady) {
          await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex", "vector")
                        VALUES (
                            gen_random_uuid()::text,
                            ${created.id},
                            ${chunks[i]},
                            ${i},
                            ${embedding ? toVectorLiteral(embedding) : null}::vector
                        )
                    `;
        } else {
          await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex")
                        VALUES (gen_random_uuid()::text, ${created.id}, ${chunks[i]}, ${i})
                    `;
        }
      }
      return created;
    });

    logger.info(
      { documentId: document.id, chunks: chunks.length, embeddingFailures },
      'Documento ingerido na Base de Conhecimento',
    );

    return {
      id: document.id,
      title: document.title,
      chunkCount: chunks.length,
      embeddingFailures,
    };
  }

  /**
   * Atualiza título e/ou conteúdo de um documento.
   *
   * Quando o conteúdo muda, os trechos antigos são apagados e o documento é refatiado e
   * revetorizado — manter chunks de um texto que não existe mais faria a busca devolver
   * passagens que o usuário já corrigiu.
   */
  async updateDocument(
    organizationId: string,
    documentId: string,
    patch: { title?: string; content?: string; expectedVersion?: number },
  ): Promise<IngestResult> {
    assertTenantContext(organizationId);
    const embeddingIdentity = getEmbeddingIdentity();
    const document = await this.get(organizationId, documentId);
    if (!document) throw new AppError('Documento não encontrado.', 404);

    const title = patch.title?.trim() || document.title;
    const titleChanged = title !== document.title;
    const contentChanged = patch.content != null && patch.content !== document.content;
    // Equivalente ao ternário por contentChanged: quando patch.content é null/undefined cai no
    // document.content; quando é igual ao document.content, o valor final é o mesmo de qualquer
    // forma. `contentChanged` só importa para decidir se vale gastar embeddings de novo (abaixo).
    const content = patch.content ?? document.content;

    if (!content.trim()) throw new Error('O conteúdo do documento não pode ficar vazio.');

    if (!contentChanged && !titleChanged) {
      const updated = await prisma.document.update({
        where: { id: documentId },
        data: { title },
      });
      return {
        id: updated.id,
        title: updated.title,
        chunkCount: updated.chunkCount,
        embeddingFailures: 0,
      };
    }

    const allChunkDetails = chunkTextWithOffsets(content);
    const allChunks = allChunkDetails.map((chunk) => chunk.content);
    if (allChunks.length === 0) throw new Error('Não foi possível extrair texto deste conteúdo.');
    const chunkDetails = allChunkDetails.slice(0, MAX_CHUNKS_PER_DOCUMENT);
    const chunks = chunkDetails.map((chunk) => chunk.content);
    if (allChunks.length > chunks.length) {
      // Mesmo aviso de `ingestText` — reindexar um documento editado pode truncar tanto quanto
      // ingerir um novo, e sem isso `metadata.truncated` ficaria desatualizado depois de uma
      // edição (bandeira ficaria acesa ou apagada incorretamente na UI).
      logger.warn(
        { documentId, total: allChunks.length, kept: chunks.length },
        'Documento excedeu o limite de trechos na reindexação; o excedente foi descartado',
      );
    }

    const vectorReady = await hasVectorSupport();
    const embeddings = vectorReady
      ? await mapWithConcurrency(chunks, EMBEDDING_CONCURRENCY, async (chunk) => {
          try {
            return await generateEmbedding(`${title}\n\n${chunk}`, 'passage');
          } catch (err: any) {
            logger.error({ err, documentId }, 'Falha ao gerar embedding na reindexação');
            return null;
          }
        })
      : chunks.map(() => null);

    const embeddingFailures = vectorReady ? embeddings.filter((embedding) => !embedding).length : chunks.length;
    const chunkCount = Math.min(chunks.length, MAX_CHUNKS_PER_DOCUMENT);
    const expectedVersion = patch.expectedVersion ?? document.version;
    await purgeSecondaryEmbeddings(organizationId, documentId);
    // Troca atômica + lock otimista: documento, versão, metadados e chunks mudam juntos;
    // atualização concorrente sobre versão velha recebe 409 em vez de misturar chunks.
    await withRlsContext(async (tx) => {
      const updated = await tx.document.updateMany({
        where: { id: documentId, organizationId, version: expectedVersion },
        data: {
          title,
          content,
          chunkCount: chunks.length,
          ...(contentChanged ? { version: { increment: 1 } } : {}),
          metadata: metadataWithEmbedding(
            document.metadata,
            embeddingIdentity,
            vectorReady,
            embeddingFailures,
            {
              originalChunkCount: allChunks.length,
              truncated: allChunks.length > chunks.length,
              contentHash: sha256(`${title}\0${normalizeText(content)}`),
              chunkProvenance: chunkProvenance(chunkDetails),
            },
          ),
        },
      });
      if (updated.count !== 1) {
        throw new AppError('Documento foi alterado por outra operação; recarregue e tente novamente.', 409);
      }

      await tx.$executeRaw`DELETE FROM "DocumentChunk" WHERE "documentId" = ${documentId}`;
      for (let i = 0; i < chunkCount; i++) {
        const embedding = embeddings[i];
        if (vectorReady) {
          await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex", "vector")
                        VALUES (
                            gen_random_uuid()::text, ${documentId}, ${chunks[i]}, ${i},
                            ${embedding ? toVectorLiteral(embedding) : null}::vector
                        )
                    `;
        } else {
          await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex")
                        VALUES (gen_random_uuid()::text, ${documentId}, ${chunks[i]}, ${i})
                    `;
        }
      }
    });

    logger.info({ documentId, chunks: chunks.length }, 'Documento reindexado');
    return { id: documentId, title, chunkCount: chunks.length, embeddingFailures };
  }

  /** Lista os documentos do tenant, sem trazer o conteúdo inteiro (a listagem só usa metadados). */
  async list(organizationId: string) {
    return prisma.document.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        sourceType: true,
        sourceName: true,
        chunkCount: true,
        // version existe desde a Onda 40 (auditoria RAG "document version/freshness ausente") mas
        // nunca tinha sido selecionado pra listagem nem exibido na UI (achado do Piloto 019).
        version: true,
        createdAt: true,
        updatedAt: true,
        // `metadata.truncated` é gravado na ingestão (ver `ingestText`/`updateDocument` abaixo) mas
        // nunca tinha sido selecionado pra listagem — a UI não tinha como avisar quando um
        // documento grande perdeu conteúdo silenciosamente (achado do Piloto 019).
        metadata: true,
      },
    });
  }

  /** Busca um documento com o conteúdo completo, restrito ao tenant. */
  async get(organizationId: string, documentId: string) {
    return prisma.document.findFirst({
      where: { id: documentId, organizationId },
    });
  }

  /**
   * Remove o documento. Os trechos caem por cascade (onDelete: Cascade no schema).
   * O `deleteMany` com organizationId no where garante que um id de outro tenant não apague nada.
   */
  async delete(organizationId: string, documentId: string): Promise<boolean> {
    assertTenantContext(organizationId);
    const document = await prisma.document.findFirst({
      where: { id: documentId, organizationId },
      select: { id: true },
    });
    if (!document) return false;

    // Expurgo vetorial antes do Postgres, fail-closed: se o Qdrant secundário falhar,
    // o documento continua existindo e a exclusão pode ser repetida — nunca sobra vetor
    // órfão pesquisável de documento apagado (LGPD).
    await purgeSecondaryEmbeddings(organizationId, documentId);

    return withRlsContext(async (tx) => {
      const removed = await tx.document.deleteMany({
        where: { id: documentId, organizationId },
      });
      await tx.documentEmbedding.deleteMany({
        where: { tenantId: organizationId, documentId },
      });
      return removed.count > 0;
    });
  }

  /**
   * Regera os embeddings dos trechos que estão sem vetor — usado quando a ingestão aconteceu com
   * o provedor de embeddings fora do ar.
   */
  async reembedDocument(
    organizationId: string,
    documentId: string,
  ): Promise<{ repaired: number; remaining: number }> {
    assertTenantContext(organizationId);
    const embeddingIdentity = getEmbeddingIdentity();
    const document = await this.get(organizationId, documentId);
    if (!document) throw new AppError('Documento não encontrado.', 404);

    if (!(await hasVectorSupport())) {
      throw new Error(
        'Este banco não tem a extensão pgvector ativa, então não há busca semântica para reparar.',
      );
    }

    const staleIdentity = !hasCurrentEmbeddingIdentity(document.metadata, embeddingIdentity);
    if (staleIdentity) {
      // Enquanto reembedar, a busca semântica não pode comparar chunks antigos/novos sob a
      // identidade anterior: marca stale (sem provider/model) e degrada para palavra-chave.
      await prisma.document.update({
        where: { id: documentId },
        data: {
          metadata: {
            ...asMetadata(document.metadata),
            embedding: { status: 'stale', embeddedAt: new Date().toISOString() },
          } as Prisma.InputJsonValue,
        },
      });
    }

    if (staleIdentity) {
      await purgeSecondaryEmbeddings(organizationId, documentId);
    }

    const pending = staleIdentity
      ? await withRlsContext(
          (tx) =>
            tx.$queryRaw<Array<{ id: string; content: string }>>`
                SELECT "id", "content" FROM "DocumentChunk"
                WHERE "documentId" = ${documentId}
                ORDER BY "chunkIndex" ASC
            `,
        )
      : await withRlsContext(
          (tx) =>
            tx.$queryRaw<Array<{ id: string; content: string }>>`
                SELECT "id", "content" FROM "DocumentChunk"
                WHERE "documentId" = ${documentId} AND "vector" IS NULL
                ORDER BY "chunkIndex" ASC
            `,
        );

    let repaired = 0;
    await mapWithConcurrency(pending, EMBEDDING_CONCURRENCY, async (chunk) => {
      try {
        const embedding = await generateEmbedding(
          `${document.title}\n\n${chunk.content}`,
          'passage',
        );
        const affected = await withRlsContext(
          (tx) => tx.$executeRaw`
                        UPDATE "DocumentChunk"
                        SET "vector" = ${toVectorLiteral(embedding)}::vector
                        WHERE "id" = ${chunk.id} AND "documentId" = ${documentId}
                    `,
        );
        if (affected === 1) repaired++;
      } catch (err: any) {
        logger.error({ err, chunkId: chunk.id }, 'Falha ao revetorizar trecho');
      }
    });

    const remaining = pending.length - repaired;
    await prisma.document.update({
      where: { id: documentId },
      data: {
        metadata:
          remaining === 0
            ? metadataWithEmbedding(document.metadata, embeddingIdentity, true, 0)
            : ({
                ...asMetadata(document.metadata),
                embedding: {
                  status: staleIdentity ? 'stale' : 'partial',
                  embeddingFailures: remaining,
                  embeddedAt: new Date().toISOString(),
                },
              } as Prisma.InputJsonValue),
      },
    });

    return { repaired, remaining };
  }

  /**
   * Resolve citação histórica dentro do tenant. Não inventa trecho antigo: se versão/hash
   * não batem mais, declara superseded com a versão atual, sem devolver conteúdo novo como
   * se fosse o citado.
   */
  async resolveCitation(organizationId: string, citationId: string) {
    assertTenantContext(organizationId);
    const parsed = parseCitationId(citationId);
    if (!parsed) return { status: 'invalid' as const, citationId };

    const document = await prisma.document.findFirst({
      where: { id: parsed.documentId, organizationId },
      select: { id: true, title: true, version: true, metadata: true },
    });
    if (!document) return { status: 'not_found' as const, citationId, parsed };

    const chunk = await prisma.documentChunk.findFirst({
      where: { documentId: document.id, chunkIndex: parsed.chunkIndex },
      select: { id: true, content: true, chunkIndex: true },
    });
    if (!chunk) {
      return {
        status: 'superseded' as const,
        citationId,
        parsed,
        currentDocumentVersion: document.version,
      };
    }

    const provenance = asMetadata(document.metadata).chunkProvenance;
    const storedHash = Array.isArray(provenance)
      ? (provenance[parsed.chunkIndex] as { contentHash?: unknown } | undefined)?.contentHash
      : undefined;
    const currentHash =
      typeof storedHash === 'string' && storedHash
        ? storedHash
        : parsed.contentHash.length === 32
          ? createHash('md5').update(chunk.content).digest('hex')
          : sha256(chunk.content);
    const status = citationStatus(parsed, {
      documentVersion: document.version,
      contentHash: currentHash,
    });

    return status === 'current'
      ? {
          status,
          citationId,
          documentId: document.id,
          documentTitle: document.title,
          documentVersion: document.version,
          chunkId: chunk.id,
          chunkIndex: chunk.chunkIndex,
          content: chunk.content,
          contentHash: currentHash,
        }
      : {
          status,
          citationId,
          parsed,
          currentDocumentVersion: document.version,
          currentContentHash: currentHash,
        };
  }

  /**
   * Reparo em lote dos documentos stale/partial/sem proveniência do tenant.
   * Limitado e sequencial por documento para não saturar o provedor; cada documento
   * mantém o gate stale do reembed individual. Retorna contagens honestas por documento.
   */
  async repairStaleDocuments(
    organizationId: string,
    limit = 20,
  ): Promise<{
    scanned: number;
    candidates: number;
    repairedDocuments: number;
    failedDocuments: number;
    results: Array<{ documentId: string; repaired: number; remaining: number }>;
  }> {
    assertTenantContext(organizationId);
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit) || 20));
    const identity = getEmbeddingIdentity();
    const documents = await prisma.document.findMany({
      where: { organizationId },
      select: { id: true, metadata: true },
      orderBy: { updatedAt: 'asc' },
      take: safeLimit * 5,
    });
    const candidates = documents
      .filter((document) => {
        const embedding = asMetadata(document.metadata).embedding as
          | { status?: unknown }
          | undefined;
        return (
          !hasCurrentEmbeddingIdentity(document.metadata, identity) ||
          embedding?.status !== 'ready'
        );
      })
      .slice(0, safeLimit);

    const results: Array<{ documentId: string; repaired: number; remaining: number }> = [];
    let failedDocuments = 0;
    for (const candidate of candidates) {
      try {
        const result = await this.reembedDocument(organizationId, candidate.id);
        results.push({ documentId: candidate.id, ...result });
        if (result.remaining > 0) failedDocuments++;
      } catch (err: any) {
        failedDocuments++;
        logger.error({ err, documentId: candidate.id }, 'Falha no reparo em lote de embeddings');
        results.push({ documentId: candidate.id, repaired: 0, remaining: -1 });
      }
    }
    return {
      scanned: documents.length,
      candidates: candidates.length,
      repairedDocuments: results.filter((result) => result.remaining === 0).length,
      failedDocuments,
      results,
    };
  }
}

export const ingestionService = new IngestionService();

export type { Prisma };
// Reexportado para os testes e para quem precisar montar o literal fora daqui.
export { toVectorLiteral };
