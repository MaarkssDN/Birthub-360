import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DSP-H70-GATEWAY-EMBEDDINGS-ABORT-20261218: o caminho local de embeddings só conferia o abort
 * do chamador antes/depois da inferência — quem abortava durante (ex.: primeira carga do modelo)
 * esperava a inferência inteira, e a escrita opcional no Qdrant acontecia mesmo após o abort.
 */

const embedLocalMock = vi.fn();
const initializeQdrantMock = vi.fn(async () => undefined);
const upsertEmbeddingMock = vi.fn(async () => undefined);

vi.mock('../../../../../src/lib/ai/local-embeddings.js', () => ({
  EMBEDDING_DIMENSIONS: 768,
  embedLocal: (...args: unknown[]) => embedLocalMock(...args),
}));

vi.mock('../../../../../src/lib/ai/embeddings/qdrant.js', () => ({
  initializeQdrantCollection: () => initializeQdrantMock(),
  upsertEmbedding: (...args: unknown[]) => upsertEmbeddingMock(...args),
  searchEmbeddings: vi.fn(async () => []),
}));

vi.mock('../../../../../src/lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const vetor = () => new Array(768).fill(0.01);

describe('generateEmbedding — abort/deadline (H70)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.EMBEDDINGS_PROVIDER;
    delete process.env.QDRANT_URL;
  });

  afterEach(() => {
    delete process.env.EMBEDDINGS_PROVIDER;
    delete process.env.QDRANT_URL;
  });

  it('abort durante a inferência local rejeita sem esperar a inferência terminar', async () => {
    const { generateEmbedding } = await import('../../../../../src/lib/ai/gateway/embeddings.js');
    let liberar!: (v: number[]) => void;
    embedLocalMock.mockImplementation(
      () => new Promise<number[]>((resolve) => (liberar = resolve)),
    );

    const controller = new AbortController();
    const promise = generateEmbedding('texto', 'passage', { signal: controller.signal });
    // Deixa a chamada entrar na inferência antes de abortar.
    await vi.waitFor(() => expect(embedLocalMock).toHaveBeenCalled());
    controller.abort();

    await expect(promise).rejects.toThrow(/abort/i);
    liberar(vetor());
  });

  it('deadlineMs rejeita inferência local que estoura o prazo', async () => {
    const { generateEmbedding } = await import('../../../../../src/lib/ai/gateway/embeddings.js');
    embedLocalMock.mockImplementation(() => new Promise<number[]>(() => undefined));

    await expect(generateEmbedding('texto', 'passage', { deadlineMs: 20 })).rejects.toThrow(
      /deadline|prazo/i,
    );
  });

  it('abort antes da escrita no Qdrant não grava nem finge sucesso', async () => {
    process.env.QDRANT_URL = 'http://qdrant:6333';
    const { generateEmbedding } = await import('../../../../../src/lib/ai/gateway/embeddings.js');
    const controller = new AbortController();
    embedLocalMock.mockImplementation(async () => {
      controller.abort();
      return vetor();
    });

    await expect(
      generateEmbedding('texto', 'passage', {
        signal: controller.signal,
        tenantId: 'tenant-1',
        documentId: 'doc-1',
      }),
    ).rejects.toThrow(/abort/i);
    expect(upsertEmbeddingMock).not.toHaveBeenCalled();
  });

  it('sem abort/deadline, caminho local segue resolvendo o vetor', async () => {
    const { generateEmbedding } = await import('../../../../../src/lib/ai/gateway/embeddings.js');
    embedLocalMock.mockResolvedValue(vetor());

    await expect(generateEmbedding('texto')).resolves.toHaveLength(768);
  });
});
