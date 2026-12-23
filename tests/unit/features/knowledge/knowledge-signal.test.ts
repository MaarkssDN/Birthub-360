import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    document: {
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
  withRlsContext: vi.fn(),
}));
vi.mock('@/lib/ai/gateway', () => ({ generateEmbedding: vi.fn() }));
vi.mock('@/features/knowledge/vector-support', () => ({
  hasVectorSupport: vi.fn(),
  noteVectorSupportLost: vi.fn().mockReturnValue(false),
}));
vi.mock('@/features/knowledge/services/reranker.service', () => ({
  rerankerService: { rerank: vi.fn(async (_q: unknown, hits: unknown) => hits) },
}));
vi.mock('@/config/env', () => ({ env: { KNOWLEDGE_RERANK_CANDIDATES: 20 } }));
vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { generateEmbedding } from '@/lib/ai/gateway';
import { prisma, withRlsContext } from '@/lib/prisma';
import { IngestionService } from '@/features/knowledge/ingestion.service';
import { SearchService } from '@/features/knowledge/search.service';
import { hasVectorSupport } from '@/features/knowledge/vector-support';

const ORG = 'org-knowledge-signal';
const pendente = () => new Promise<never>(() => undefined);

describe('knowledge signal/deadline (H70)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('busca já abortada rejeita sem gerar embedding', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new SearchService().hybridSearch(ORG, 'sinistro', 8, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(generateEmbedding).not.toHaveBeenCalled();
  });

  it('abort durante embedding propaga, sem degradar para keyword-only', async () => {
    (hasVectorSupport as any).mockResolvedValue(true);
    (generateEmbedding as any).mockImplementation(pendente);
    (withRlsContext as any).mockResolvedValue([]);
    const controller = new AbortController();
    const busca = new SearchService().hybridSearch(ORG, 'sinistro', 8, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);
    await expect(busca).rejects.toThrow();
  });

  it('abort durante hasVectorSupport propaga sem gerar embedding', async () => {
    (hasVectorSupport as any).mockImplementation(pendente);
    (withRlsContext as any).mockResolvedValue([]);
    const controller = new AbortController();
    const busca = new SearchService().hybridSearch(ORG, 'sinistro', 8, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);
    await expect(busca).rejects.toThrow();
    expect(generateEmbedding).not.toHaveBeenCalled();
  });

  it('abort durante query textual corta a espera, sem fallback ILIKE', async () => {
    (hasVectorSupport as any).mockResolvedValue(false);
    (withRlsContext as any).mockImplementation(pendente);
    const controller = new AbortController();
    const busca = new SearchService().hybridSearch(ORG, 'sinistro', 8, {
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);
    await expect(busca).rejects.toThrow();
    expect(withRlsContext).toHaveBeenCalledTimes(1);
  });

  it('deadline durante queries DB propaga TimeoutError, sem degradar para null', async () => {
    (hasVectorSupport as any).mockResolvedValue(true);
    (generateEmbedding as any).mockResolvedValue([0.1, 0.2]);
    (withRlsContext as any).mockImplementation(pendente);
    await expect(
      new SearchService().hybridSearch(ORG, 'sinistro', 8, { deadlineMs: 20 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it('deadlineMs inválido falha fechado', async () => {
    await expect(
      new SearchService().hybridSearch(ORG, 'sinistro', 8, { deadlineMs: 0 }),
    ).rejects.toThrow(/deadlineMs/);
  });

  it('statement_timeout usa teto por query e restante do deadline', () => {
    const agora = 1_000_000;
    expect(knowledgeStatementTimeoutMs(undefined, undefined, undefined, agora)).toBe(
      KNOWLEDGE_QUERY_TIMEOUT_MS,
    );
    expect(knowledgeStatementTimeoutMs(undefined, agora + 60_000, undefined, agora)).toBe(
      KNOWLEDGE_QUERY_TIMEOUT_MS,
    );
    expect(knowledgeStatementTimeoutMs(undefined, agora + 250, undefined, agora)).toBe(250);
    expect(() => knowledgeStatementTimeoutMs(undefined, agora, undefined, agora)).toThrow(
      /Deadline/,
    );
    const controller = new AbortController();
    controller.abort();
    expect(() => knowledgeStatementTimeoutMs(controller.signal, undefined)).toThrow();
    expect(isKnowledgeStatementTimeout({ code: '57014' })).toBe(true);
    expect(isKnowledgeStatementTimeout({ meta: { code: '57014' } })).toBe(true);
    expect(
      isKnowledgeStatementTimeout(
        new Error('canceling statement due to statement timeout'),
      ),
    ).toBe(true);
    expect(isKnowledgeStatementTimeout(new Error('syntax error'))).toBe(false);
  });

  it('query textual aplica statement_timeout local antes do SELECT', async () => {
    (hasVectorSupport as any).mockResolvedValue(false);
    const executeRaw = vi.fn().mockResolvedValue(1);
    const queryRaw = vi.fn().mockResolvedValue([]);
    (withRlsContext as any).mockImplementation(async (callback: any) =>
      callback({ $executeRaw: executeRaw, $queryRaw: queryRaw }),
    );

    await new SearchService().hybridSearch(ORG, 'sinistro', 8, { deadlineMs: 1_000 });

    expect(executeRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw.mock.calls[0][0].join('')).toContain("set_config('statement_timeout'");
    const timeoutMs = Number.parseInt(executeRaw.mock.calls[0][1], 10);
    expect(timeoutMs).toBeGreaterThan(0);
    expect(timeoutMs).toBeLessThanOrEqual(1_000);
    expect(queryRaw).toHaveBeenCalledTimes(1);
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      queryRaw.mock.invocationCallOrder[0],
    );
  });

  it('statement_timeout no FTS não dispara fallback ILIKE', async () => {
    (hasVectorSupport as any).mockResolvedValue(false);
    const erro = Object.assign(new Error('canceling statement due to statement timeout'), {
      code: '57014',
    });
    (withRlsContext as any).mockImplementation(async (callback: any) =>
      callback({
        $executeRaw: vi.fn().mockResolvedValue(1),
        $queryRaw: vi.fn().mockRejectedValue(erro),
      }),
    );

    await expect(new SearchService().hybridSearch(ORG, 'sinistro', 8)).rejects.toThrow(
      /temporariamente indisponível/,
    );
    expect(withRlsContext).toHaveBeenCalledTimes(1);
  });

  it('ingestão já abortada não cria documento', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new IngestionService().ingestText({
        organizationId: ORG,
        title: 'Doc',
        content: 'conteúdo válido',
        signal: controller.signal,
      }),
    ).rejects.toThrow();
    expect(prisma.document.create).not.toHaveBeenCalled();
  });

  it('abort durante embeddings remove o documento órfão e propaga', async () => {
    (prisma.document.create as any).mockResolvedValue({ id: 'doc-1' });
    (prisma.document.deleteMany as any).mockResolvedValue({ count: 1 });
    (hasVectorSupport as any).mockResolvedValue(true);
    (generateEmbedding as any).mockImplementation(pendente);
    const controller = new AbortController();
    const ingestao = new IngestionService().ingestText({
      organizationId: ORG,
      title: 'Doc',
      content: 'conteúdo válido para chunk',
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 10);
    await expect(ingestao).rejects.toThrow();
    expect(prisma.document.deleteMany).toHaveBeenCalledWith({
      where: { id: 'doc-1', organizationId: ORG },
    });
  });

  it('deadline durante embeddings propaga TimeoutError sem gravar chunks', async () => {
    (prisma.document.create as any).mockResolvedValue({ id: 'doc-2' });
    (prisma.document.deleteMany as any).mockResolvedValue({ count: 1 });
    (hasVectorSupport as any).mockResolvedValue(true);
    (generateEmbedding as any).mockImplementation(pendente);
    await expect(
      new IngestionService().ingestText({
        organizationId: ORG,
        title: 'Doc',
        content: 'conteúdo válido para chunk',
        deadlineMs: 20,
      }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(withRlsContext).not.toHaveBeenCalled();
  });

  it('abort entre inserts de chunks não inicia o próximo e remove o documento', async () => {
    (prisma.document.create as any).mockResolvedValue({ id: 'doc-3' });
    (prisma.document.deleteMany as any).mockResolvedValue({ count: 1 });
    (hasVectorSupport as any).mockResolvedValue(false);
    const controller = new AbortController();
    let inserts = 0;
    const executeRaw = vi.fn(async (strings: TemplateStringsArray) => {
      if (strings.join('').includes('INSERT INTO "DocumentChunk"')) {
        inserts++;
        controller.abort();
      }
      return 1;
    });
    (withRlsContext as any).mockImplementation(async (callback: any) =>
      callback({ $executeRaw: executeRaw }),
    );

    await expect(
      new IngestionService().ingestText({
        organizationId: ORG,
        title: 'Doc',
        content: `${'a'.repeat(600)}\n\n${'b'.repeat(600)}`,
        signal: controller.signal,
      }),
    ).rejects.toThrow();

    expect(inserts).toBe(1);
    expect(prisma.document.deleteMany).toHaveBeenCalledWith({
      where: { id: 'doc-3', organizationId: ORG },
    });
  });
});

import {
  isKnowledgeStatementTimeout,
  KNOWLEDGE_QUERY_TIMEOUT_MS,
  knowledgeStatementTimeoutMs,
  waitKnowledgeJob,
} from '@/features/knowledge/call-options';

describe('waitKnowledgeJob — fila cancelável (H70)', () => {
  it('abort durante a espera remove o job e propaga o abort', async () => {
    const job = { waitUntilFinished: vi.fn(pendente), remove: vi.fn(async () => undefined) };
    const controller = new AbortController();
    const espera = waitKnowledgeJob(job, {}, { signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    await expect(espera).rejects.toThrow();
    expect(job.remove).toHaveBeenCalledTimes(1);
  });

  it('deadline durante a espera remove o job e propaga TimeoutError', async () => {
    const job = { waitUntilFinished: vi.fn(pendente), remove: vi.fn(async () => undefined) };
    await expect(waitKnowledgeJob(job, {}, { deadlineMs: 20 })).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(job.remove).toHaveBeenCalledTimes(1);
  });

  it('já abortado remove o job sem esperar', async () => {
    const job = { waitUntilFinished: vi.fn(pendente), remove: vi.fn(async () => undefined) };
    const controller = new AbortController();
    controller.abort();
    await expect(waitKnowledgeJob(job, {}, { signal: controller.signal })).rejects.toThrow();
    expect(job.waitUntilFinished).not.toHaveBeenCalled();
    expect(job.remove).toHaveBeenCalledTimes(1);
  });

  it('remove falhando (job ativo) não mascara o abort e avisa onCancelError', async () => {
    const job = {
      waitUntilFinished: vi.fn(pendente),
      remove: vi.fn(async () => {
        throw new Error('job locked');
      }),
    };
    const onCancelError = vi.fn();
    const controller = new AbortController();
    const espera = waitKnowledgeJob(job, {}, { signal: controller.signal, onCancelError });
    setTimeout(() => controller.abort(), 10);
    await expect(espera).rejects.toThrow();
    expect(onCancelError).toHaveBeenCalledTimes(1);
  });

  it('sucesso e erro do job não removem', async () => {
    const ok = { waitUntilFinished: vi.fn(async () => ({ id: 'doc-1' })), remove: vi.fn() };
    await expect(waitKnowledgeJob(ok, {}, {})).resolves.toEqual({ id: 'doc-1' });
    const falho = {
      waitUntilFinished: vi.fn(async () => {
        throw new Error('ingestão falhou');
      }),
      remove: vi.fn(),
    };
    await expect(waitKnowledgeJob(falho, {}, {})).rejects.toThrow('ingestão falhou');
    expect(ok.remove).not.toHaveBeenCalled();
    expect(falho.remove).not.toHaveBeenCalled();
  });
});
