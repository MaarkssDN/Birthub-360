import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getEmbeddingIdentity,
  hasCurrentEmbeddingIdentity,
} from '../embedding-identity.js';
import { qdrantPointId, searchEmbeddings, upsertEmbedding } from '../embeddings/qdrant.js';
import { embedLocal, resetLocalEmbeddings } from '../local-embeddings.js';

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  resetLocalEmbeddings();
  vi.unstubAllGlobals();
});

describe('identidade do espaço vetorial', () => {
  it('rejeita provedor desconhecido sem fallback implícito', () => {
    expect(() => getEmbeddingIdentity({ EMBEDDINGS_PROVIDER: 'litellm' })).toThrow(
      'EMBEDDINGS_PROVIDER inválido',
    );
  });

  it('gateway exige modelo explícito', () => {
    expect(() => getEmbeddingIdentity({ EMBEDDINGS_PROVIDER: 'gateway' })).toThrow(
      'LITELLM_EMBEDDING_MODEL é obrigatório',
    );
  });

  it('só reconhece proveniência idêntica à ativa', () => {
    const identity = getEmbeddingIdentity({ EMBEDDINGS_PROVIDER: 'local' });
    expect(hasCurrentEmbeddingIdentity({ embedding: identity }, identity)).toBe(true);
    expect(
      hasCurrentEmbeddingIdentity(
        { embedding: { ...identity, model: 'outro-modelo-768' } },
        identity,
      ),
    ).toBe(false);
    expect(hasCurrentEmbeddingIdentity({}, identity)).toBe(false);
  });
});

describe('Qdrant gate', () => {
  it('gera UUID determinístico por tenant/documento/chunk', () => {
    const id = qdrantPointId('org-a', 'doc-1', 2);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(qdrantPointId('org-a', 'doc-1', 2)).toBe(id);
    expect(qdrantPointId('org-b', 'doc-1', 2)).not.toBe(id);
  });

  it('rejeita upsert sem chunkIndex e busca com filtro de outro tenant', async () => {
    await expect(
      upsertEmbedding('org-a', 'doc-1', new Array(768).fill(0.01), {
        tenantId: 'org-a',
        documentId: 'doc-1',
      }),
    ).rejects.toThrow('chunkIndex inteiro');

    await expect(
      searchEmbeddings('org-a', new Array(768).fill(0.01), {
        filter: { tenantId: 'org-b' },
      }),
    ).rejects.toThrow('diverge do tenant');
  });
});

describe('TEI fail-closed e cache', () => {
  it('valida vetor, usa cache sem reter chamada e não cai para outro modelo em falha', async () => {
    process.env.EMBEDDINGS_PROVIDER = 'local';
    process.env.TEI_BASE_URL = 'http://tei.local';
    process.env.TEI_EMBEDDING_MODEL = 'modelo-tei-768';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => [new Array(768).fill(0.01)],
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(embedLocal('texto sensível', 'passage')).resolves.toHaveLength(768);
    await expect(embedLocal('texto sensível', 'passage')).resolves.toHaveLength(768);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resetLocalEmbeddings();
    fetchMock.mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    await expect(embedLocal('outro texto', 'passage')).rejects.toThrow('TEI falhou');
  });

  it('rejeita vetor TEI com NaN ou dimensão errada', async () => {
    process.env.EMBEDDINGS_PROVIDER = 'local';
    process.env.TEI_BASE_URL = 'http://tei.local';
    process.env.TEI_EMBEDDING_MODEL = 'modelo-tei-768';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => [[Number.NaN]],
      }),
    );
    await expect(embedLocal('texto', 'query')).rejects.toThrow('embedding inválido');
  });
});
