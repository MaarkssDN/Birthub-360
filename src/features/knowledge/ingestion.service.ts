import type { Prisma } from '@prisma/client';
import { generateEmbedding } from '../../lib/ai/gateway.js';
import { logger } from '../../lib/logger.js';
import { prisma, withRlsContext } from '../../lib/prisma.js';
import type { IngestResult } from '../../shared/contracts/ingestion.contract.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import {
  applyKnowledgeStatementTimeout,
  isKnowledgeAbort,
  type KnowledgeCallOptions,
  resolveKnowledgeDeadline,
  throwIfKnowledgeAborted,
  withKnowledgeDeadline,
} from './call-options.js';
import { chunkText } from './chunking.js';
import { hasVectorSupport, noteVectorSupportLost } from './vector-support.js';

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

export interface IngestOptions extends KnowledgeCallOptions {
  organizationId: string;
  title: string;
  content: string;
  sourceType?: 'text' | 'file';
  sourceName?: string;
  createdBy?: string;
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
  signal?: AbortSignal,
  deadlineAt?: number,
): Promise<R[]> {
  // Reclampado explicitamente (nunca só `items.length` cru) — ver comentário de
  // MAX_MAP_WITH_CONCURRENCY_ITEMS acima.
  const itemCount = Math.min(items.length, MAX_MAP_WITH_CONCURRENCY_ITEMS);
  const results = new Array<R>(itemCount);
  let cursor = 0;

  const runners = Array.from({ length: Math.min(limit, itemCount) }, async () => {
    while (cursor < itemCount) {
      // Abort/deadline: não inicia item novo; o em voo é cortado pela race do worker.
      throwIfKnowledgeAborted(signal, deadlineAt);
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

export class IngestionService {
  /**
   * Cria um documento, fatia o conteúdo e gera os embeddings de cada trecho.
   *
   * Falha de embedding NÃO aborta a ingestão: o trecho é gravado com vetor nulo, continua
   * pesquisável por palavra-chave e pode ser revetorizado depois com `reembedDocument`. Perder o
   * documento inteiro porque a API de embeddings piscou seria um péssimo negócio para o usuário.
   */
  async ingestText(options: IngestOptions): Promise<IngestResult> {
    const { organizationId, title, content, sourceType = 'text', sourceName, createdBy } = options;
    const deadlineAt = resolveKnowledgeDeadline(options);

    const normalizedTitle = title.trim();
    if (!normalizedTitle) throw new Error('O título do documento é obrigatório.');
    if (!content.trim()) throw new Error('O conteúdo do documento está vazio.');

    const allChunks = chunkText(content);
    if (allChunks.length === 0) throw new Error('Não foi possível extrair texto deste documento.');

    const chunks = allChunks.slice(0, MAX_CHUNKS_PER_DOCUMENT);
    if (allChunks.length > chunks.length) {
      logger.warn(
        { title: normalizedTitle, total: allChunks.length, kept: chunks.length },
        'Documento excedeu o limite de trechos; o excedente foi descartado',
      );
    }

    const document = await prisma.document.create({
      data: {
        title: normalizedTitle,
        content,
        organizationId,
        sourceType,
        sourceName,
        createdBy,
        chunkCount: 0,
        metadata: {
          originalChunkCount: allChunks.length,
          truncated: allChunks.length > chunks.length,
        },
      },
    });

    // O título entra junto de cada trecho no texto embedado (mas não no conteúdo gravado):
    // dá contexto ao vetor sem poluir o texto que será exibido como resultado da busca.
    let vectorReady = false;
    let embeddings: Array<number[] | null>;
    try {
      // Num banco sem pgvector não adianta nem pedir os embeddings: não há onde gravá-los.
      vectorReady = await withKnowledgeDeadline(
        () => hasVectorSupport(),
        options.signal,
        deadlineAt,
      );
      embeddings = vectorReady
        ? await mapWithConcurrency(
            chunks,
            EMBEDDING_CONCURRENCY,
            async (chunk) => {
              try {
                return await withKnowledgeDeadline(
                  () => generateEmbedding(`${normalizedTitle}\n\n${chunk}`, 'passage'),
                  options.signal,
                  deadlineAt,
                );
              } catch (err: any) {
                if (isKnowledgeAbort(err, options.signal, deadlineAt)) throw err;
                logger.error(
                  { err, documentId: document.id },
                  'Falha ao gerar embedding do trecho',
                );
                return null;
              }
            },
            options.signal,
            deadlineAt,
          )
        : chunks.map(() => null);
    } catch (err) {
      // Abort/deadline no meio: remove o documento recém-criado sem chunks (best-effort),
      // em vez de deixar órfão pesquisável só pelo título.
      if (isKnowledgeAbort(err, options.signal, deadlineAt)) {
        await prisma.document
          .deleteMany({ where: { id: document.id, organizationId } })
          .catch(() => undefined);
      }
      throw err;
    }
    throwIfKnowledgeAborted(options.signal, deadlineAt);

    let embeddingFailures = 0;
    // Reclampado explicitamente (nunca só `chunks.length` cru) mesmo `chunks` já vindo truncado de
    // `allChunks.slice(0, MAX_CHUNKS_PER_DOCUMENT)` acima — o laço nunca deve confiar apenas na
    // truncagem de um array anterior para provar seu próprio limite.
    const chunkCount = Math.min(chunks.length, MAX_CHUNKS_PER_DOCUMENT);
    const insertChunks = async (withVector: boolean): Promise<void> => {
      await withRlsContext(async (tx) => {
        // Sem deadline o teto fixo é aplicado uma vez na transação; com deadline, recalcula
        // pelo restante antes de cada insert. Abort não inicia o próximo chunk e o statement
        // em voo é cancelado no Postgres, não só abandonado no cliente.
        if (deadlineAt === undefined) {
          await applyKnowledgeStatementTimeout(tx, options.signal, deadlineAt);
        }
        for (let i = 0; i < chunkCount; i++) {
          const embedding = embeddings[i];
          throwIfKnowledgeAborted(options.signal, deadlineAt);
          if (deadlineAt !== undefined) {
            await applyKnowledgeStatementTimeout(tx, options.signal, deadlineAt);
          }

          // `Unsupported("vector")` não é expressável no client tipado do Prisma, então a coluna
          // vector só pode ser escrita por SQL cru. Os valores seguem parametrizados.
          if (withVector) {
            await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex", "vector")
                        VALUES (
                            gen_random_uuid()::text,
                            ${document.id},
                            ${chunks[i]},
                            ${i},
                            ${embedding ? toVectorLiteral(embedding) : null}::vector
                        )
                    `;
          } else {
            // Sem a extensão, o cast `::vector` é um erro de sintaxe no Postgres: grava-se só o
            // texto, que continua pesquisável por palavra-chave.
            await tx.$executeRaw`
                        INSERT INTO "DocumentChunk" ("id", "documentId", "content", "chunkIndex")
                        VALUES (gen_random_uuid()::text, ${document.id}, ${chunks[i]}, ${i})
                    `;
          }
        }
      });
    };
    try {
      await insertChunks(vectorReady);
      if (vectorReady) {
        embeddingFailures = embeddings.slice(0, chunkCount).filter((e) => !e).length;
      }
    } catch (err) {
      if (isKnowledgeAbort(err, options.signal, deadlineAt)) {
        // Transação revertida: abort/deadline não deixa documento novo sem chunks para trás.
        await prisma.document
          .deleteMany({ where: { id: document.id, organizationId } })
          .catch(() => undefined);
        throw err;
      }
      if (!vectorReady || !noteVectorSupportLost(err)) throw err;
      // Extensão removida entre a detecção e o insert: cache invalidado e o documento entra
      // só texto nesta chamada (revetorizável depois), em vez de quebrar a ingestão inteira
      // — e as próximas já nem pagam embedding até a extensão voltar.
      logger.warn(
        { err, documentId: document.id },
        'pgvector sumiu durante a ingestão; gravando documento apenas com texto',
      );
      try {
        await insertChunks(false);
      } catch (retryErr) {
        if (isKnowledgeAbort(retryErr, options.signal, deadlineAt)) {
          await prisma.document
            .deleteMany({ where: { id: document.id, organizationId } })
            .catch(() => undefined);
        }
        throw retryErr;
      }
      embeddingFailures = chunkCount;
    }

    const updated = await prisma.document.update({
      where: { id: document.id },
      data: { chunkCount: chunks.length },
    });

    logger.info(
      { documentId: document.id, chunks: chunks.length, embeddingFailures },
      'Documento ingerido na Base de Conhecimento',
    );

    return {
      id: updated.id,
      title: updated.title,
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
    patch: { title?: string; content?: string },
    options?: KnowledgeCallOptions,
  ): Promise<IngestResult> {
    const deadlineAt = resolveKnowledgeDeadline(options);
    const document = await this.get(organizationId, documentId);
    if (!document) throw new AppError('Documento não encontrado.', 404);

    const title = patch.title?.trim() || document.title;
    const contentChanged = patch.content != null && patch.content !== document.content;
    // Equivalente ao ternário por contentChanged: quando patch.content é null/undefined cai no
    // document.content; quando é igual ao document.content, o valor final é o mesmo de qualquer
    // forma. `contentChanged` só importa para decidir se vale gastar embeddings de novo (abaixo).
    const content = patch.content ?? document.content;

    if (!content.trim()) throw new Error('O conteúdo do documento não pode ficar vazio.');

    if (!contentChanged) {
      // Só o título mudou: não há por que gastar embeddings de novo.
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

    const allChunks = chunkText(content);
    if (allChunks.length === 0) throw new Error('Não foi possível extrair texto deste conteúdo.');
    const chunks = allChunks.slice(0, MAX_CHUNKS_PER_DOCUMENT);
    if (allChunks.length > chunks.length) {
      // Mesmo aviso de `ingestText` — reindexar um documento editado pode truncar tanto quanto
      // ingerir um novo, e sem isso `metadata.truncated` ficaria desatualizado depois de uma
      // edição (bandeira ficaria acesa ou apagada incorretamente na UI).
      logger.warn(
        { documentId, total: allChunks.length, kept: chunks.length },
        'Documento excedeu o limite de trechos na reindexação; o excedente foi descartado',
      );
    }

    const vectorReady = await withKnowledgeDeadline(
      () => hasVectorSupport(),
      options?.signal,
      deadlineAt,
    );
    const embeddings = vectorReady
      ? await mapWithConcurrency(
          chunks,
          EMBEDDING_CONCURRENCY,
          async (chunk) => {
            try {
              return await withKnowledgeDeadline(
                () => generateEmbedding(`${title}\n\n${chunk}`, 'passage'),
                options?.signal,
                deadlineAt,
              );
            } catch (err: any) {
              if (isKnowledgeAbort(err, options?.signal, deadlineAt)) throw err;
              logger.error({ err, documentId }, 'Falha ao gerar embedding na reindexação');
              return null;
            }
          },
          options?.signal,
          deadlineAt,
        )
      : chunks.map(() => null);

    // Abort antes da transação: trechos antigos intactos.
    throwIfKnowledgeAborted(options?.signal, deadlineAt);
    // Só apaga os trechos antigos depois de ter os novos embeddings em mãos: se o provedor
    // estivesse fora, o documento ficaria sem nenhum trecho pesquisável.
    let embeddingFailures = 0;
    // Reclampado explicitamente pelo mesmo motivo do comentário equivalente em `ingestText` acima.
    const chunkCount = Math.min(chunks.length, MAX_CHUNKS_PER_DOCUMENT);
    const replaceChunks = async (withVector: boolean): Promise<void> => {
      await withRlsContext(async (tx) => {
        await applyKnowledgeStatementTimeout(tx, options?.signal, deadlineAt);
        await tx.$executeRaw`DELETE FROM "DocumentChunk" WHERE "documentId" = ${documentId}`;

        for (let i = 0; i < chunkCount; i++) {
          const embedding = embeddings[i];
          throwIfKnowledgeAborted(options?.signal, deadlineAt);
          if (deadlineAt !== undefined) {
            await applyKnowledgeStatementTimeout(tx, options?.signal, deadlineAt);
          }

          if (withVector) {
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
    };
    try {
      await replaceChunks(vectorReady);
      if (vectorReady) {
        embeddingFailures = embeddings.slice(0, chunkCount).filter((e) => !e).length;
      }
    } catch (err) {
      if (isKnowledgeAbort(err, options?.signal, deadlineAt)) throw err;
      if (!vectorReady || !noteVectorSupportLost(err)) throw err;
      // Extensão removida entre a detecção e a reindexação: a transação reverteu (trechos
      // antigos intactos), cache invalidado e a troca entra só texto nesta chamada.
      logger.warn(
        { err, documentId },
        'pgvector sumiu durante a reindexação; gravando trechos apenas com texto',
      );
      await replaceChunks(false);
      embeddingFailures = chunkCount;
    }

    const updated = await prisma.document.update({
      where: { id: documentId },
      data: {
        title,
        content,
        chunkCount: chunks.length,
        version: { increment: 1 },
        // Recalcula (em vez de deixar o valor gravado na ingestão original) para não sobrar um
        // aviso de truncamento obsoleto — ou, pior, silenciar um truncamento novo que só aconteceu
        // agora na reindexação.
        metadata: {
          originalChunkCount: allChunks.length,
          truncated: allChunks.length > chunks.length,
        },
      },
    });

    logger.info({ documentId, chunks: chunks.length }, 'Documento reindexado');
    return { id: updated.id, title: updated.title, chunkCount: chunks.length, embeddingFailures };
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
    const { count } = await prisma.document.deleteMany({
      where: { id: documentId, organizationId },
    });
    return count > 0;
  }

  /**
   * Regera os embeddings dos trechos que estão sem vetor — usado quando a ingestão aconteceu com
   * o provedor de embeddings fora do ar.
   */
  async reembedDocument(
    organizationId: string,
    documentId: string,
    options?: KnowledgeCallOptions,
  ): Promise<{ repaired: number; remaining: number }> {
    const deadlineAt = resolveKnowledgeDeadline(options);
    const document = await this.get(organizationId, documentId);
    if (!document) throw new AppError('Documento não encontrado.', 404);

    const semPgvector = () =>
      new Error(
        'Este banco não tem a extensão pgvector ativa, então não há busca semântica para reparar.',
      );
    if (!(await withKnowledgeDeadline(() => hasVectorSupport(), options?.signal, deadlineAt))) {
      throw semPgvector();
    }
    let pending: Array<{ id: string; content: string }>;
    try {
      pending = await withKnowledgeDeadline(
        () =>
          withRlsContext(async (tx) => {
            await applyKnowledgeStatementTimeout(tx, options?.signal, deadlineAt);
            return tx.$queryRaw<Array<{ id: string; content: string }>>`
                SELECT "id", "content" FROM "DocumentChunk"
                WHERE "documentId" = ${documentId} AND "vector" IS NULL
                ORDER BY "chunkIndex" ASC
            `;
          }),
        options?.signal,
        deadlineAt,
      );
    } catch (err) {
      // Coluna derrubada com a extensão (CASCADE) entre a detecção e a leitura: invalida o
      // cache e falha com a mesma mensagem do banco sem suporte, não com erro cru do Postgres.
      if (!isKnowledgeAbort(err, options?.signal, deadlineAt) && noteVectorSupportLost(err)) {
        throw semPgvector();
      }
      throw err;
    }

    let repaired = 0;
    let vectorLost = false;
    await mapWithConcurrency(
      pending,
      EMBEDDING_CONCURRENCY,
      async (chunk) => {
        // Extensão sumiu no meio: não inicia embedding novo condenado a falhar no UPDATE.
        // Os já em voo (teto EMBEDDING_CONCURRENCY) podem ainda pagar o embedding.
        if (vectorLost) throw semPgvector();
        try {
          const embedding = await withKnowledgeDeadline(
            () => generateEmbedding(`${document.title}\n\n${chunk.content}`, 'passage'),
            options?.signal,
            deadlineAt,
          );
          throwIfKnowledgeAborted(options?.signal, deadlineAt);
          await withKnowledgeDeadline(
            () =>
              withRlsContext(async (tx) => {
                await applyKnowledgeStatementTimeout(tx, options?.signal, deadlineAt);
                return tx.$executeRaw`
                        UPDATE "DocumentChunk"
                        SET "vector" = ${toVectorLiteral(embedding)}::vector
                        WHERE "id" = ${chunk.id}
                    `;
              }),
            options?.signal,
            deadlineAt,
          );
          repaired++;
        } catch (err: any) {
          if (isKnowledgeAbort(err, options?.signal, deadlineAt)) throw err;
          if (noteVectorSupportLost(err)) {
            vectorLost = true;
            throw semPgvector();
          }
          logger.error({ err, chunkId: chunk.id }, 'Falha ao revetorizar trecho');
        }
      },
      options?.signal,
      deadlineAt,
    );

    return { repaired, remaining: pending.length - repaired };
  }
}

export const ingestionService = new IngestionService();

export type { Prisma };
// Reexportado para os testes e para quem precisar montar o literal fora daqui.
export { toVectorLiteral };
