/**
 * Onda 40 (auditoria CPI — "RAG: document version/freshness ausente"): Document.version só existia
 * como conceito na auditoria, sem coluna real. Este teste prova que updateDocument incrementa a
 * versão quando o CONTEÚDO muda (reindexação real, chunks antigos apagados/recriados) e NÃO
 * incrementa quando só o título muda (nenhuma reindexação acontece nesse ramo).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../../src/lib/async-context.js';

const documentFindFirst = vi.fn();
const documentUpdate = vi.fn();
const documentUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
const executeRaw = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    document: {
      findFirst: (...args: unknown[]) => documentFindFirst(...args),
      update: (...args: unknown[]) => documentUpdate(...args),
    },
  },
  withRlsContext: (fn: (tx: unknown) => unknown) =>
    fn({
      $executeRaw: executeRaw,
      document: {
        create: vi.fn(),
        updateMany: (...args: unknown[]) => documentUpdateMany(...args),
      },
    }),
}));

vi.mock('../../../../src/features/knowledge/vector-support.js', () => ({
  hasVectorSupport: vi.fn().mockResolvedValue(false),
}));

vi.mock('../../../../src/features/knowledge/chunking.js', () => ({
  normalizeText: (content: string) => content.trim(),
  chunkTextWithOffsets: vi.fn((content: string) => [
    { content, chunkIndex: 0, startOffset: 0, endOffset: content.length },
  ]),
}));

vi.mock('../../../../src/lib/ai/gateway.js', () => ({
  generateEmbedding: vi.fn(),
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { ingestionService } =
  await import('../../../../src/features/knowledge/ingestion.service.js');

afterEach(() => {
  vi.clearAllMocks();
  documentUpdateMany.mockResolvedValue({ count: 1 });
});

describe('IngestionService.updateDocument — versionamento (onda 40)', () => {
  it('incrementa version quando o conteúdo muda (reindexação real)', async () => {
    documentFindFirst.mockResolvedValue({
      id: 'doc-1',
      title: 'Antigo',
      content: 'texto antigo',
      chunkCount: 1,
      organizationId: 'org-1',
      version: 1,
      metadata: {},
    });
    documentUpdate.mockResolvedValue({ id: 'doc-1', title: 'Novo', chunkCount: 1, version: 2 });

    await requestContext.run({ tenantId: 'org-1' }, () =>
      ingestionService.updateDocument('org-1', 'doc-1', { content: 'texto novo' }),
    );

    expect(documentUpdateMany).toHaveBeenCalledWith({
      where: { id: 'doc-1', organizationId: 'org-1', version: 1 },
      data: expect.objectContaining({ version: { increment: 1 } }),
    });
  });

  it('reindexa quando só o título muda, sem incrementar version do conteúdo', async () => {
    documentFindFirst.mockResolvedValue({
      id: 'doc-1',
      title: 'Antigo',
      content: 'mesmo texto',
      chunkCount: 1,
      organizationId: 'org-1',
      version: 1,
      metadata: {},
    });
    documentUpdate.mockResolvedValue({ id: 'doc-1', title: 'Novo título', chunkCount: 1 });

    await requestContext.run({ tenantId: 'org-1' }, () =>
      ingestionService.updateDocument('org-1', 'doc-1', { title: 'Novo título' }),
    );

    const updateArg = documentUpdateMany.mock.calls[0][0];
    expect(updateArg.where).toEqual({ id: 'doc-1', organizationId: 'org-1', version: 1 });
    expect(updateArg.data.title).toBe('Novo título');
    expect(updateArg.data.version).toBeUndefined();
    expect(updateArg.data.metadata.embedding.status).toBe('unavailable');
    expect(executeRaw).toHaveBeenCalled();
  });
});

describe('IngestionService.reembedDocument — documento inexistente (Schemathesis ST101)', () => {
  it('lança AppError 404 (e não um Error genérico que viraria 500), filtrando por tenant', async () => {
    documentFindFirst.mockResolvedValue(null);

    await expect(
      requestContext.run({ tenantId: 'org-1' }, () =>
        ingestionService.reembedDocument('org-1', 'nao-existe'),
      ),
    ).rejects.toMatchObject({
      statusCode: 404,
      message: 'Documento não encontrado.',
    });
    expect(documentFindFirst).toHaveBeenCalledWith({
      where: { id: 'nao-existe', organizationId: 'org-1' },
    });
  });
});


describe('IngestionService.ingestText — idempotência', () => {
  it('retry com mesma chave devolve documento existente sem recriar chunks', async () => {
    documentFindFirst.mockResolvedValue({
      id: 'doc-existente',
      title: 'Manual',
      chunkCount: 2,
      metadata: { idempotencyKey: 'retry-1', embedding: { embeddingFailures: 0 } },
    });

    const result = await requestContext.run({ tenantId: 'org-1' }, () =>
      ingestionService.ingestText({
        organizationId: 'org-1',
        title: 'Manual',
        content: 'conteúdo',
        idempotencyKey: 'retry-1',
      }),
    );

    expect(result.id).toBe('doc-existente');
    expect(documentFindFirst).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        metadata: { path: ['idempotencyKey'], equals: 'retry-1' },
      },
    });
    expect(executeRaw).not.toHaveBeenCalled();
  });
});
