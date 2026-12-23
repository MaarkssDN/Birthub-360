import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../../../../shared/middlewares/errorHandler.js';
import {
  bitrixExtractionFailuresTotal,
  bitrixExtractionPartialTotal,
  bitrixExtractionRetriesTotal,
} from '../metrics.js';

vi.mock('@/lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const auditServiceMock = { log: vi.fn() };
vi.mock('@/lib/audit/audit.service', () => ({ AuditService: auditServiceMock }));

const prismaMock = {
  bitrixExtractionRun: {
    create: vi.fn(),
    updateMany: vi.fn(),
    update: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
};
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));

class BitrixDefinitiveError extends AppError {
  constructor(
    message: string,
    statusCode: number,
    public readonly correlationId: string,
  ) {
    super(message, statusCode);
  }
}

class BitrixCallAbortedError extends Error {
  constructor() {
    super('Chamada ao Bitrix24 abortada pelo cancelamento do chamador.');
    this.name = 'BitrixCallAbortedError';
  }
}

const clientMock = {
  callBitrix: vi.fn(),
  getConnectionWebhookUrl: vi.fn(),
  BitrixDefinitiveError,
  BitrixCallAbortedError,
};
vi.mock('../client.js', () => clientMock);

const filesMock = {
  writeExtractionFile: vi.fn(),
  readExtractionFile: vi.fn(),
  deleteExtractionRunFiles: vi.fn().mockResolvedValue(undefined),
  deleteExtractionGeneratedFiles: vi.fn().mockResolvedValue(undefined),
  toCsv: vi.fn(() => 'csv-content'),
  toJson: vi.fn(() => 'json-content'),
  buildXlsxWorkbook: vi.fn(async () => Buffer.from('xlsx-content')),
};
vi.mock('../extractionFiles.js', () => filesMock);

// ONDA-022/P1-03 item 5: CSV/JSON passaram a ser gerados em streaming a partir de spools em
// disco (extractionSpool.ts) — mockado aqui para não tocar o filesystem nem depender de
// exceljs nos testes de orquestração. Os testes de EXTRAÇÃO em si (paginação/progresso/
// checkpoint/cancelamento) não dependem do conteúdo dos arquivos, só da sequência de chamadas.
const spoolWriters = new Map<string, { rows: number }>();
class SpoolQuotaExceededError extends Error {
  constructor(
    public readonly scope: 'run' | 'org',
    public readonly limitBytes: number,
    public readonly usedBytes: number,
  ) {
    super('Teto de armazenamento da extração atingido — página não gravada.');
    this.name = 'SpoolQuotaExceededError';
  }
}
const spoolMock = {
  SpoolQuotaExceededError,
  truncateEntitySpool: vi.fn(async () => undefined),
  openEntitySpoolWriter: vi.fn(
    async (
      _org: string,
      _run: string,
      entity: string,
      options?: { append?: boolean; initialRowCount?: number },
    ) => {
      const state =
        options?.append && spoolWriters.has(entity)
          ? spoolWriters.get(entity)!
          : { rows: options?.append ? (options.initialRowCount ?? 0) : 0 };
      spoolWriters.set(entity, state);
      return {
        append: vi.fn(async (rows: Record<string, unknown>[]) => {
          state.rows += rows.length;
        }),
        close: vi.fn(async () => ({
          spoolPath: `/tmp/spool/${entity}.jsonl`,
          rowCount: state.rows,
          sizeBytes: state.rows * 10,
        })),
        discard: vi.fn(async () => undefined),
      };
    },
  ),
  writeCsvFromSpool: vi.fn(async () => ({ sizeBytes: 10 })),
  writeJsonFromSpools: vi.fn(async () => ({ sizeBytes: 10 })),
  writeXlsxFromSpools: vi.fn(async () => ({ sizeBytes: 12 })),
  deleteExtractionSpool: vi.fn(async () => undefined),
  inspectEntitySpool: vi.fn(async (_org: string, _run: string, entity: string) => ({
    exists: false,
    rowCount: 0,
    spoolPath: `/tmp/spool/${entity}.jsonl`,
  })),
  iterateSpoolRows: vi.fn(),
};
vi.mock('../extractionSpool.js', () => spoolMock);

// Flush de microtasks — `executeExtractionRun` é sempre chamado com `void` (fire-and-forget), então
// os testes precisam de um ponto de sincronização explícito para esperar a cadeia de `await`
// internos terminar antes de fazer as asserções.
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

const WEBHOOK_URL = 'https://portal.bitrix24.com.br/rest/1/token/';

function baseRun(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'run-1',
    organizationId: 'org-1',
    connectionId: 'conn-1',
    correlationId: 'corr-1',
    entities: ['lead'],
    fields: {},
    filters: { period: 'all' },
    status: 'running',
    attempts: 1,
    ...overrides,
  };
}

beforeEach(async () => {
  vi.clearAllMocks();
  spoolWriters.clear();
  const { __setExtractionRetryDelayForTests } = await import('../extraction.js');
  __setExtractionRetryDelayForTests(
    () => 0,
    () => Promise.resolve(),
  );
  bitrixExtractionFailuresTotal.reset();
  bitrixExtractionPartialTotal.reset();
  bitrixExtractionRetriesTotal.reset();
  clientMock.getConnectionWebhookUrl.mockResolvedValue(WEBHOOK_URL);
  prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 1 });
  prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
  prismaMock.bitrixExtractionRun.update.mockResolvedValue({});
  filesMock.writeExtractionFile.mockResolvedValue({ sizeBytes: 10 });
});

describe('createExtractionRun — validação server-side (06A, seções 9/18)', () => {
  it('rejeita sem connectionId', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: '',
        entities: ['lead'],
        filters: { period: 'all' },
      }),
    ).rejects.toThrow('Informe qual portal Bitrix24 extrair.');
  });

  it('propaga 404 quando a conexão não pertence a esta organização (isolamento de tenant)', async () => {
    clientMock.getConnectionWebhookUrl.mockRejectedValue(
      new AppError('Conexão Bitrix24 não encontrada para esta organização.', 404),
    );
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-de-outra-org',
        entities: ['lead'],
        filters: { period: 'all' },
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('rejeita lista de entidades vazia', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-1',
        entities: [],
        filters: { period: 'all' },
      }),
    ).rejects.toThrow('Selecione ao menos uma entidade');
  });

  it('rejeita entidade desconhecida', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-1',
        entities: ['fatura'],
        filters: { period: 'all' },
      }),
    ).rejects.toThrow(/Entidade\(s\) desconhecida/);
  });

  it('rejeita período inválido', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-1',
        entities: ['lead'],
        filters: { period: 'ontem' },
      }),
    ).rejects.toThrow('Período inválido');
  });

  it('rejeita período "custom" sem data inicial ANTES de criar a linha (falha rápida, síncrona)', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-1',
        entities: ['lead'],
        filters: { period: 'custom' },
      }),
    ).rejects.toThrow('data inicial');
    expect(prismaMock.bitrixExtractionRun.create).not.toHaveBeenCalled();
  });

  it('cria a linha como "queued", grava auditoria e dispara a execução em segundo plano', async () => {
    prismaMock.bitrixExtractionRun.create.mockResolvedValue(baseRun({ status: 'queued' }));
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValueOnce({ count: 0 }); // execução em segundo plano: já não está mais "queued" quando checarmos (evita side effects nesta suíte)

    const { createExtractionRun } = await import('../extraction.js');
    const run = await createExtractionRun('org-1', 'user-1', {
      connectionId: 'conn-1',
      entities: ['lead', 'deal'],
      filters: { period: 'thisMonth' },
    });

    expect(run.status).toBe('queued');
    expect(prismaMock.bitrixExtractionRun.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: 'org-1',
          requestedBy: 'user-1',
          entities: ['lead', 'deal'],
          status: 'queued',
        }),
      }),
    );
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'CREATE',
        entity: 'BitrixExtractionRun',
        tenantId: 'org-1',
      }),
    );

    await flush();
    // A execução em segundo plano tentou reivindicar queued->running — prova de que
    // `createExtractionRun` não é "cria e esquece", ela de fato inicia o processamento.
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'queued' },
        data: expect.objectContaining({ status: 'running' }),
      }),
    );
  });
});

describe('executeExtractionRun — paginação, progresso, cancelamento e resiliência (06A, seção 10)', () => {
  it('não faz nada quando a linha não está mais "queued" (corrida/cancelamento antes de começar)', async () => {
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 0 });
    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');
    expect(prismaMock.bitrixExtractionRun.findFirst).not.toHaveBeenCalled();
  });

  it('pagina até esgotar (next === null), soma o total e marca "completed" com os 3 formatos de arquivo', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix
      .mockResolvedValueOnce({ result: [{ ID: '1' }, { ID: '2' }], next: 2 })
      .mockResolvedValueOnce({ result: [{ ID: '3' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(2);
    expect(clientMock.callBitrix).toHaveBeenNthCalledWith(
      1,
      WEBHOOK_URL,
      'crm.lead.list',
      expect.objectContaining({ start: 0 }),
      expect.objectContaining({ correlationId: 'corr-1', signal: expect.any(AbortSignal) }),
    );
    expect(clientMock.callBitrix).toHaveBeenNthCalledWith(
      2,
      WEBHOOK_URL,
      'crm.lead.list',
      expect.objectContaining({ start: 2 }),
      expect.objectContaining({ correlationId: 'corr-1', signal: expect.any(AbortSignal) }),
    );

    // 3 formatos: CSV por entidade (streaming do spool) + JSON consolidado (streaming) +
    // XLSX consolidado (único que ainda passa por writeExtractionFile — buffer do workbook).
    expect(spoolMock.writeCsvFromSpool).toHaveBeenCalledWith(
      'org-1',
      'run-1',
      'lead',
      '/tmp/spool/lead.jsonl',
    );
    expect(spoolMock.writeJsonFromSpools).toHaveBeenCalledWith(
      'org-1',
      'run-1',
      expect.any(String),
      [
        expect.objectContaining({
          entity: 'lead',
          rowCount: 3,
          spoolPath: '/tmp/spool/lead.jsonl',
        }),
      ],
    );
    expect(spoolMock.writeXlsxFromSpools).toHaveBeenCalled();
    expect(filesMock.writeExtractionFile).not.toHaveBeenCalled(); // XLSX agora é streaming direto ao arquivo

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({
          status: 'completed',
          totalCount: 3,
          countByEntity: { lead: 3 },
        }),
      }),
    );
  });

  it('interrompe no meio ao detectar status "cancelled" — não gera arquivo nem marca "completed"', async () => {
    prismaMock.bitrixExtractionRun.findFirst
      .mockResolvedValueOnce(baseRun({ entities: ['lead'] })) // carga inicial da execução
      .mockResolvedValueOnce({ status: 'running' }) // checagem de cancelamento ANTES da entidade
      .mockResolvedValueOnce({ status: 'cancelled' }); // checagem DENTRO do onPage da 1ª página

    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '1' }], next: 5 });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    // só uma página buscada — a 2ª nunca aconteceu porque o cancelamento foi detectado antes
    expect(clientMock.callBitrix).toHaveBeenCalledTimes(1);
    expect(filesMock.writeExtractionFile).not.toHaveBeenCalled();
    expect(prismaMock.bitrixExtractionRun.update).not.toHaveBeenCalled(); // nunca sobrescreve o status 'cancelled' já gravado por cancelExtractionRun

    // TAREFA-SANEAMENTO-046: o AbortSignal propagado ao callBitrix da página fica abortado —
    // chamadas HTTP em voo/seguintes são interrompidas de verdade, não só entre páginas.
    const options = clientMock.callBitrix.mock.calls[0][3] as { signal?: AbortSignal };
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options.signal?.aborted).toBe(true);
  });

  it('trata BitrixCallAbortedError como cancelamento cooperativo — não gera arquivo, não marca "failed" e não conta como falha', async () => {
    prismaMock.bitrixExtractionRun.findFirst
      .mockResolvedValueOnce(baseRun({ entities: ['lead'] })) // carga inicial da execução
      .mockResolvedValue({ status: 'running' }); // checagem de cancelamento ANTES da entidade
    // Simula o fetch em voo sendo abortado depois que cancelExtractionRun marcou a linha.
    clientMock.callBitrix.mockRejectedValue(new clientMock.BitrixCallAbortedError());

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(1); // sem retry de página para um abort
    expect(filesMock.writeExtractionFile).not.toHaveBeenCalled();
    // O desfecho é o mesmo do cancelamento entre páginas: NADA de status='failed' nem métrica
    // de falha — a linha já está 'cancelled' (gravado por cancelExtractionRun).
    expect(prismaMock.bitrixExtractionRun.updateMany).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
    expect(prismaMock.bitrixExtractionRun.update).not.toHaveBeenCalled();
    expect(await bitrixExtractionFailuresTotal.get()).toMatchObject({ values: [] });
  });

  it('entidade que falha marca status "failed", grava errorMessage e incrementa a métrica de falha por entidade', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['deal'] }));
    clientMock.callBitrix.mockRejectedValue(
      new Error('Bitrix24 aplicou limite de chamadas (HTTP 429).'),
    );

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({
          status: 'failed',
          errorMessage: 'Bitrix24 aplicou limite de chamadas (HTTP 429).',
        }),
      }),
    );
    expect(filesMock.writeExtractionFile).not.toHaveBeenCalled();
    expect(await bitrixExtractionFailuresTotal.get()).toMatchObject({
      values: expect.arrayContaining([
        expect.objectContaining({ labels: { tenant: 'org-1', entity: 'deal' }, value: 1 }),
      ]),
    });
  });

  it('conexão sem webhook associado falha o run inteiro com entity="run" (não processa nenhuma entidade)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ connectionId: null }));

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).not.toHaveBeenCalled();
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
    expect(await bitrixExtractionFailuresTotal.get()).toMatchObject({
      values: expect.arrayContaining([
        expect.objectContaining({ labels: { tenant: 'org-1', entity: 'run' } }),
      ]),
    });
  });

  it('período "custom" inválido persistido na linha (corrompido/editado fora do fluxo normal) falha o run com mensagem clara', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ filters: { period: 'custom' } }),
    );

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          errorMessage: expect.stringContaining('data inicial'),
        }),
      }),
    );
  });

  it('respeita o teto de segurança de páginas em vez de rodar para sempre quando o Bitrix nunca devolve next=null, e marca a extração como completed_partial (bloqueador #12 — incompleta não pode virar "completed" silencioso)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    let call = 0;
    clientMock.callBitrix.mockImplementation(async () => {
      call++;
      return { result: [{ ID: String(call) }], next: call * 50 }; // nunca esgota
    });

    const { executeExtractionRun } = await import('../extraction.js');
    const { bitrixExtractionPartialTotal } = await import('../metrics.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(500); // PAGE_SAFETY_CAP
    // Mesmo tendo batido no teto (não esgotou o portal), a execução ainda finaliza com o que
    // conseguiu — não trava a linha em "running" para sempre. status='completed_partial' (valor
    // de enum próprio) distingue esta extração de 500 páginas de uma que de fato esgotou o
    // portal em 1 página — não fica mais escondido só em errorMessage.
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({
          status: 'completed_partial',
          totalCount: 500,
          errorMessage: expect.stringMatching(/PARCIAL/),
        }),
      }),
    );
    expect(await bitrixExtractionPartialTotal.get()).toMatchObject({
      values: expect.arrayContaining([
        expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
      ]),
    });
  });

  it('quota enforce do spool: run termina completed_partial com aviso de armazenamento, sem falhar nem descartar o gravado', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockImplementation(
      async (_conn: unknown, _method: unknown, params: { start?: number }) => ({
        result: [{ ID: '1' }],
        next: (params.start ?? 0) + 50,
      }),
    );
    // Primeira página grava; a segunda cruza o teto (append lança antes de gravar).
    let appends = 0;
    spoolMock.openEntitySpoolWriter.mockImplementationOnce(async () => ({
      append: vi.fn(async () => {
        appends++;
        if (appends > 1) throw new SpoolQuotaExceededError('run', 100, 120);
      }),
      close: vi.fn(async () => ({
        spoolPath: '/tmp/spool/lead.jsonl',
        rowCount: 1,
        sizeBytes: 90,
      })),
      discard: vi.fn(async () => undefined),
    }));

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({
          status: 'completed_partial',
          totalCount: 1,
          errorMessage: expect.stringMatching(/teto de armazenamento/),
        }),
      }),
    );
    expect(await bitrixExtractionPartialTotal.get()).toMatchObject({
      values: expect.arrayContaining([
        expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
      ]),
    });
  });

  it('extração que ESGOTA o portal normalmente (next === null) não é marcada como parcial — errorMessage fica null', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '1' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({ status: 'completed', errorMessage: null }),
      }),
    );
  });

  it('não aplica ASSIGNED_BY_ID a entidades sem esse campo (empresa) — evita filtro que o Bitrix rejeitaria', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['company'],
        filters: { period: 'all', assignedById: '7' },
      }),
    );
    clientMock.callBitrix.mockResolvedValueOnce({ result: [], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    const [, , params] = clientMock.callBitrix.mock.calls[0];
    expect((params as { filter: Record<string, unknown> }).filter).not.toHaveProperty(
      'ASSIGNED_BY_ID',
    );
  });

  it('user.get nunca recebe "select" (a API não aceita) mesmo com campos pedidos', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ entities: ['user'], fields: { user: ['EMAIL'] } }),
    );
    clientMock.callBitrix.mockResolvedValueOnce({ result: [], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    const [, method, params] = clientMock.callBitrix.mock.calls[0];
    expect(method).toBe('user.get');
    expect(params).not.toHaveProperty('select');
  });
});

describe('checkpoint incremental (Onda 41) — retomada real entre execuções, sem reprocessar o período inteiro', () => {
  it('2ª execução da mesma conexão+entidade+período usa o checkpoint gravado pela 1ª — não refaz o full-scan', async () => {
    const filters = { period: 'all' as const };

    // ── 1ª execução: nenhum histórico ainda — full-scan real (sem limite inferior de data). ──
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ id: 'run-1', entities: ['lead'], connectionId: 'conn-1', filters }),
    );
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([]);
    let capturedProgress: { entities: Array<Record<string, unknown>> } | undefined;
    prismaMock.bitrixExtractionRun.updateMany.mockImplementation(
      async (args: { data: { status?: string; progress?: unknown } }) => {
        if (args.data.status === 'completed') {
          capturedProgress = args.data.progress as typeof capturedProgress;
        }
        return { count: 1 };
      },
    );
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '1' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    const [, , firstParams] = clientMock.callBitrix.mock.calls[0];
    expect(
      (firstParams as { filter: Record<string, unknown> }).filter['>=DATE_CREATE'],
    ).toBeUndefined();

    expect(capturedProgress).toBeDefined();
    const firstEntry = capturedProgress!.entities.find((e) => e.entity === 'lead')!;
    expect(firstEntry.status).toBe('done');
    expect(firstEntry.pagesExhausted).toBe(true);
    const firstCheckpoint = firstEntry.checkpointTo as string;
    expect(firstCheckpoint).toEqual(expect.any(String));
    expect(firstEntry.resumedFrom).toBeUndefined(); // 1ª execução não retomou de nada — full-scan de verdade

    // ── 2ª execução: mesma conexão+entidade+período, com a 1ª agora no histórico como "completed". ──
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ id: 'run-2', entities: ['lead'], connectionId: 'conn-1', filters }),
    );
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      { id: 'run-1', filters, progress: capturedProgress },
    ]);
    clientMock.callBitrix.mockReset();
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '2' }], next: null });

    await executeExtractionRun('org-1', 'run-2');

    expect(prismaMock.bitrixExtractionRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: 'org-1',
          connectionId: 'conn-1',
          entities: { has: 'lead' },
          status: { in: ['completed', 'completed_partial'] },
        }),
      }),
    );
    const [, , secondParams] = clientMock.callBitrix.mock.calls[0];
    // A 2ª execução começa exatamente de onde a 1ª parou — não do início do período "all".
    expect((secondParams as { filter: Record<string, unknown> }).filter['>=DATE_CREATE']).toBe(
      firstCheckpoint,
    );
  });

  it('período "custom" explícito nunca usa (nem consulta) o checkpoint de uma execução anterior', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['lead'],
        connectionId: 'conn-1',
        filters: { period: 'custom', customFrom: '2026-08-20', customTo: '2026-08-26' },
      }),
    );
    // Existe, sim, uma extração anterior bem-sucedida no histórico — mas período explícito
    // (custom) nunca deve nem olhar para ela (requisito 3 do handoff: nunca sobrepor um
    // período explicitamente pedido).
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      {
        id: 'run-0',
        filters: { period: 'custom' },
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'done',
              pagesExhausted: true,
              checkpointTo: '2020-01-01T00:00:00.000Z',
            },
          ],
        },
      },
    ]);
    clientMock.callBitrix.mockResolvedValueOnce({ result: [], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    const { resolvePeriodRange } = await import('../extractionPeriod.js');
    await executeExtractionRun('org-1', 'run-1');

    // Nem sequer consulta o histórico — período custom é sempre um pedido explícito do usuário.
    expect(prismaMock.bitrixExtractionRun.findMany).not.toHaveBeenCalled();

    const expected = resolvePeriodRange('custom', { from: '2026-08-20', to: '2026-08-26' })!;
    const [, , params] = clientMock.callBitrix.mock.calls[0];
    expect((params as { filter: Record<string, unknown> }).filter['>=DATE_CREATE']).toBe(
      expected.from.toISOString(),
    );
    expect((params as { filter: Record<string, unknown> }).filter['<=DATE_CREATE']).toBe(
      expected.to.toISOString(),
    );
  });

  it('entidade sem campo de data (user) nunca participa de checkpoint — nem consulta o histórico', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ entities: ['user'], connectionId: 'conn-1', filters: { period: 'all' } }),
    );
    clientMock.callBitrix.mockResolvedValueOnce({ result: [], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.findMany).not.toHaveBeenCalled();
  });

  it('entidade que só esgotou por bater no teto de segurança (pagesExhausted: false) NÃO grava checkpoint — evita pular registros nunca lidos numa retomada futura', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ entities: ['lead'], connectionId: 'conn-1', filters: { period: 'all' } }),
    );
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([]);
    let call = 0;
    clientMock.callBitrix.mockImplementation(async () => {
      call++;
      return { result: [{ ID: String(call) }], next: call * 50 }; // nunca esgota (mesmo cenário do teste de PAGE_SAFETY_CAP)
    });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    const updateCall = prismaMock.bitrixExtractionRun.updateMany.mock.calls.find(
      (call) => (call[0] as { data: { status?: string } }).data.status === 'completed_partial',
    )![0] as {
      data: { progress: { entities: Array<Record<string, unknown>> } };
    };
    const entry = updateCall.data.progress.entities.find((e) => e.entity === 'lead')!;
    expect(entry.pagesExhausted).toBe(false);
    expect(entry.checkpointTo).toBeUndefined();
  });
});

describe('cancelExtractionRun', () => {
  it('cancela quando está queued/running (transição atômica) e grava auditoria', async () => {
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 1 });
    const { cancelExtractionRun } = await import('../extraction.js');
    await cancelExtractionRun('org-1', 'run-1');
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith({
      where: { id: 'run-1', organizationId: 'org-1', status: { in: ['queued', 'running'] } },
      data: expect.objectContaining({ status: 'cancelled' }),
    });
    expect(auditServiceMock.log).toHaveBeenCalled();
  });

  it('404 quando a extração não existe (ou é de outra organização)', async () => {
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
    const { cancelExtractionRun } = await import('../extraction.js');
    await expect(cancelExtractionRun('org-1', 'run-inexistente')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('400 quando a extração já terminou (não é mais queued/running)', async () => {
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 0 });
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      id: 'run-1',
      status: 'completed',
    });
    const { cancelExtractionRun } = await import('../extraction.js');
    await expect(cancelExtractionRun('org-1', 'run-1')).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('getExtractionRun / listExtractionRuns — isolamento de tenant', () => {
  it('getExtractionRun busca sempre com organizationId no WHERE (nunca só pelo id)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun());
    const { getExtractionRun } = await import('../extraction.js');
    await getExtractionRun('org-1', 'run-1');
    expect(prismaMock.bitrixExtractionRun.findFirst).toHaveBeenCalledWith({
      where: { id: 'run-1', organizationId: 'org-1' },
    });
  });

  it('getExtractionRun 404 para execução de outra organização', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
    const { getExtractionRun } = await import('../extraction.js');
    await expect(getExtractionRun('org-1', 'run-de-outra-org')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('listExtractionRuns escopa por organizationId e limita "take" a 100', async () => {
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([]);
    const { listExtractionRuns } = await import('../extraction.js');
    await listExtractionRuns('org-1', 9999);
    expect(prismaMock.bitrixExtractionRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1' }, take: 100 }),
    );
  });
});

describe('deleteExtractionRun — exclusão precisa remover o arquivo, não só a linha (LGPD)', () => {
  it('remove os arquivos em disco E a linha do histórico', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({ id: 'run-1' });
    prismaMock.bitrixExtractionRun.deleteMany.mockResolvedValue({ count: 1 });
    const { deleteExtractionRun } = await import('../extraction.js');
    await deleteExtractionRun('org-1', 'run-1');
    expect(filesMock.deleteExtractionRunFiles).toHaveBeenCalledWith('org-1', 'run-1');
    expect(prismaMock.bitrixExtractionRun.deleteMany).toHaveBeenCalledWith({
      where: { id: 'run-1', organizationId: 'org-1' },
      where: { id: 'run-1', organizationId: 'org-1', status: { notIn: ['queued', 'running'] } },
    });
  });

  it('404 sem deletar nada quando a extração não é desta organização', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
    const { deleteExtractionRun } = await import('../extraction.js');
    await expect(deleteExtractionRun('org-1', 'run-de-outra-org')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(filesMock.deleteExtractionRunFiles).not.toHaveBeenCalled();
  });
});

describe('downloadExtractionFile — nunca serve arquivo sem checar tenant/status/existência real em disco', () => {
  it('404 quando a extração não é desta organização', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
    const { downloadExtractionFile } = await import('../extraction.js');
    await expect(downloadExtractionFile('org-1', 'run-x', 'csv', 'lead')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('400 quando a extração ainda não terminou', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({ status: 'running', files: null });
    const { downloadExtractionFile } = await import('../extraction.js');
    await expect(downloadExtractionFile('org-1', 'run-x', 'csv', 'lead')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('permite download de uma extração completed_partial (gerou arquivo utilizável, só não esgotou o portal)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      status: 'completed_partial',
      files: [{ format: 'csv', entity: 'lead', filename: 'lead.csv' }],
    });
    filesMock.readExtractionFile.mockResolvedValue(Buffer.from('conteudo'));
    const { downloadExtractionFile } = await import('../extraction.js');
    const result = await downloadExtractionFile('org-1', 'run-x', 'csv', 'lead');
    expect(result.filename).toBe('lead.csv');
  });

  it('CSV sem "entity" informado devolve 400 pedindo a entidade', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      status: 'completed',
      files: [{ format: 'csv', entity: 'lead', filename: 'lead.csv' }],
    });
    const { downloadExtractionFile } = await import('../extraction.js');
    await expect(downloadExtractionFile('org-1', 'run-x', 'csv')).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it('410 quando o histórico existe mas o arquivo não está mais em disco (armazenamento efêmero)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      status: 'completed',
      files: [{ format: 'json', entity: null, filename: 'extraction.json' }],
    });
    filesMock.readExtractionFile.mockResolvedValue(null);
    const { downloadExtractionFile } = await import('../extraction.js');
    await expect(downloadExtractionFile('org-1', 'run-x', 'json')).rejects.toMatchObject({
      statusCode: 410,
    });
  });

  it('devolve o buffer, nome e content-type corretos para cada formato', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      status: 'completed',
      files: [
        { format: 'csv', entity: 'lead', filename: 'lead.csv' },
        { format: 'xlsx', entity: null, filename: 'extraction.xlsx' },
      ],
    });
    filesMock.readExtractionFile.mockResolvedValue(Buffer.from('conteudo'));
    const { downloadExtractionFile } = await import('../extraction.js');

    const csvResult = await downloadExtractionFile('org-1', 'run-x', 'csv', 'lead');
    expect(csvResult.filename).toBe('lead.csv');
    expect(csvResult.contentType).toBe('text/csv; charset=utf-8');

    const xlsxResult = await downloadExtractionFile('org-1', 'run-x', 'xlsx');
    expect(xlsxResult.filename).toBe('extraction.xlsx');
    expect(xlsxResult.contentType).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
  });
});

describe('Resiliência e retentativas na extração (06/06A)', () => {
  it('incrementa attempts atomicamente ao reivindicar a execução queued -> running', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockResolvedValueOnce({ result: [], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'queued' },
        data: expect.objectContaining({
          status: 'running',
          attempts: { increment: 1 },
        }),
      }),
    );
  });

  it('reintenta busca de página em falha transitória (502/429) e conclui com sucesso', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix
      .mockRejectedValueOnce(new AppError('Falha temporária de rede.', 502))
      .mockResolvedValueOnce({ result: [{ ID: '1' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(2);
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({ status: 'completed', totalCount: 1 }),
      }),
    );
    expect(await bitrixExtractionRetriesTotal.get()).toMatchObject({
      values: expect.arrayContaining([
        expect.objectContaining({ labels: { tenant: 'org-1', entity: 'lead' }, value: 1 }),
      ]),
    });
  });

  it('não reintenta quando erro for definitivo (401/403/token revogado)', async () => {
    const { BitrixDefinitiveError } = await import('../client.js');
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockRejectedValue(
      new BitrixDefinitiveError('Token revogado.', 401, 'corr-1'),
    );

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    // Falha rápida: chamada executada apenas 1 vez, sem consumir retries
    expect(clientMock.callBitrix).toHaveBeenCalledTimes(1);
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'failed', errorMessage: 'Token revogado.' }),
      }),
    );
  });
});

describe('retryExtractionRun — retentativa manual/operador', () => {
  it('rejeita se extração não for encontrada', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(null);
    const { retryExtractionRun } = await import('../extraction.js');
    await expect(retryExtractionRun('org-1', 'run-inexistente')).rejects.toThrow(
      'Extração não encontrada.',
    );
  });

  it('rejeita se extração já estiver em andamento ou na fila', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ status: 'running' }));
    const { retryExtractionRun } = await import('../extraction.js');
    await expect(retryExtractionRun('org-1', 'run-1')).rejects.toThrow(
      'Esta extração já está em andamento ou na fila.',
    );
  });

  it('reenfileira extração failed com sucesso, limpa erro e reinicia execução', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ status: 'failed', errorMessage: 'Erro anterior', attempts: 2 }),
    );
    // 1º updateMany = requeue condicional (vence); 2º = claim da execução background (não prossegue).
    prismaMock.bitrixExtractionRun.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });

    const { retryExtractionRun } = await import('../extraction.js');
    const result = await retryExtractionRun('org-1', 'run-1');

    expect(result.status).toBe('queued');
    expect(filesMock.deleteExtractionRunFiles).toHaveBeenCalledWith('org-1', 'run-1');
    expect(filesMock.deleteExtractionGeneratedFiles).toHaveBeenCalledWith('org-1', 'run-1');
    expect(filesMock.deleteExtractionRunFiles).not.toHaveBeenCalled(); // spool preservado p/ retomada
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'run-1',
          organizationId: 'org-1',
          status: { in: ['completed', 'completed_partial', 'failed', 'cancelled'] },
        },
        data: expect.objectContaining({
          status: 'queued',
          errorMessage: null,
          completedAt: null,
          startedAt: null,
        }),
      }),
    );
    expect(auditServiceMock.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'UPDATE',
        entity: 'BitrixExtractionRun',
        tenantId: 'org-1',
        afterState: expect.objectContaining({ retry: true }),
      }),
    );
  });
});

describe('reconcileStuckRuns — recuperação de execuções travadas', () => {
  it('re-enfileira extração travada quando attempts < MAX_RUN_ATTEMPTS', async () => {
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      {
        id: 'run-stuck-1',
        organizationId: 'org-1',
        attempts: 1,
        correlationId: 'c1',
        status: 'running',
      },
    ]);
    prismaMock.bitrixExtractionRun.updateMany
      .mockResolvedValueOnce({ count: 1 }) // requeue condicional vence
      .mockResolvedValueOnce({ count: 0 }); // claim da execução background não prossegue

    const { reconcileStuckRuns } = await import('../extraction.js');
    const result = await reconcileStuckRuns('org-1', 1000);

    expect(result.reconciledCount).toBe(1);
    expect(result.retriedCount).toBe(1);
    expect(result.failedCount).toBe(0);
    // Heartbeat: só é "presa" quem não progride (updatedAt) há mais que o timeout.
    expect(prismaMock.bitrixExtractionRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: 'running',
          startedAt: { lte: expect.any(Date) },
          updatedAt: { lte: expect.any(Date) },
          OR: [
            {
              status: 'running',
              startedAt: { lte: expect.any(Date) },
              updatedAt: { lte: expect.any(Date) },
            },
            { status: 'queued', updatedAt: { lte: expect.any(Date) } },
          ],
        }),
      }),
    );
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'run-stuck-1',
          organizationId: 'org-1',
          status: 'running',
          updatedAt: { lte: expect.any(Date) },
        }),
        data: expect.objectContaining({ status: 'queued' }),
      }),
    );
  });

  it('marca como failed quando attempts >= MAX_RUN_ATTEMPTS', async () => {
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      {
        id: 'run-stuck-max',
        organizationId: 'org-1',
        attempts: 3,
        correlationId: 'c2',
        status: 'running',
      },
    ]);

    const { reconcileStuckRuns } = await import('../extraction.js');
    const result = await reconcileStuckRuns('org-1', 1000);

    expect(result.reconciledCount).toBe(1);
    expect(result.retriedCount).toBe(0);
    expect(result.failedCount).toBe(1);
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'run-stuck-max',
          organizationId: 'org-1',
          status: 'running',
          updatedAt: { lte: expect.any(Date) },
        }),
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
  });

  it('não reenfileira quando o update condicional perde a corrida (run voltou a progredir ou outro reconciliador venceu)', async () => {
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      { id: 'run-stuck-2', organizationId: 'org-1', attempts: 1, correlationId: 'c3' },
    ]);
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValueOnce({ count: 0 });

    const { reconcileStuckRuns } = await import('../extraction.js');
    const result = await reconcileStuckRuns('org-1', 1000);

    expect(result.retriedCount).toBe(0);
    expect(result.failedCount).toBe(0);
  });
});

describe('FIX-BITRIX-BATCH-20261215 — cursor, cancelamento na finalização e retry concorrente', () => {
  it('retoma do cursor da última página gravada após falha transitória, sem refazer nem duplicar', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix
      .mockResolvedValueOnce({ result: [{ ID: '1' }, { ID: '2' }], next: 50 })
      .mockRejectedValueOnce(new Error('Bitrix24 aplicou limite de chamadas (HTTP 429).'))
      .mockRejectedValueOnce(new Error('Bitrix24 aplicou limite de chamadas (HTTP 429).'))
      .mockRejectedValueOnce(new Error('Bitrix24 aplicou limite de chamadas (HTTP 429).'))
      .mockResolvedValueOnce({ result: [{ ID: '3' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    const starts = clientMock.callBitrix.mock.calls.map(
      (call) => (call[2] as { start: number }).start,
    );
    expect(starts).toEqual([0, 50, 50, 50, 50]); // nunca volta a start=0
    expect(spoolMock.openEntitySpoolWriter).toHaveBeenLastCalledWith('org-1', 'run-1', 'lead', {
      append: true,
      initialRowCount: 2,
    });
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({ status: 'completed', totalCount: 3 }),
      }),
    );
  });

  it('cancelamento durante a geração de arquivos não é sobrescrito para completed', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '1' }], next: null });
    // A finalização condicional perde (status já não é 'running'); o resto vence.
    prismaMock.bitrixExtractionRun.updateMany.mockImplementation(async (args: any) =>
      args?.data?.status === 'completed' ? { count: 0 } : { count: 1 },
    );

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(prismaMock.bitrixExtractionRun.update).not.toHaveBeenCalled();
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
        data: expect.objectContaining({ status: 'completed' }),
      }),
    );
    // Arquivos gerados da run cancelada são limpos — sem PII órfã em disco.
    expect(filesMock.deleteExtractionRunFiles).toHaveBeenCalledWith('org-1', 'run-1');
  });

  it('retry concorrente: quem perde o update condicional recebe erro de já em andamento', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ status: 'failed', attempts: 1 }),
    );
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValueOnce({ count: 0 });

    const { retryExtractionRun } = await import('../extraction.js');
    await expect(retryExtractionRun('org-1', 'run-1')).rejects.toThrow(
      'Esta extração já está em andamento ou na fila.',
    );
  });

  it('retoma do cursor persistido após restart quando spool bate com o progresso', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['lead'],
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'running',
              processed: 2,
              pagesScanned: 1,
              pagesExhausted: false,
              nextStart: 50,
              effectiveFrom: null,
              effectiveTo: null,
            },
          ],
        },
      }),
    );
    spoolMock.inspectEntitySpool.mockResolvedValue({
      exists: true,
      rowCount: 2,
      spoolPath: '/tmp/spool/lead.jsonl',
    });
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '3' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(1);
    expect((clientMock.callBitrix.mock.calls[0][2] as { start: number }).start).toBe(50);
    expect(spoolMock.openEntitySpoolWriter).toHaveBeenCalledWith('org-1', 'run-1', 'lead', {
      append: true,
      initialRowCount: 2,
    });
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'completed', totalCount: 3 }),
      }),
    );
  });

  it('spool divergente do progresso persistido força refazer a entidade do zero', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['lead'],
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'running',
              processed: 2,
              pagesScanned: 1,
              pagesExhausted: false,
              nextStart: 50,
              effectiveFrom: null,
              effectiveTo: null,
            },
          ],
        },
      }),
    );
    spoolMock.inspectEntitySpool.mockResolvedValue({
      exists: true,
      rowCount: 1,
      spoolPath: '/tmp/spool/lead.jsonl',
    });
    clientMock.callBitrix.mockResolvedValueOnce({
      result: [{ ID: '1' }, { ID: '2' }],
      next: null,
    });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect((clientMock.callBitrix.mock.calls[0][2] as { start: number }).start).toBe(0);
    expect(spoolMock.openEntitySpoolWriter).toHaveBeenCalledWith('org-1', 'run-1', 'lead', {
      append: false,
      initialRowCount: 0,
    });
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'completed', totalCount: 2 }),
      }),
    );
  });

  it('entidade done de tentativa anterior com spool íntegro é reaproveitada sem chamar o Bitrix', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['lead', 'deal'],
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'done',
              processed: 2,
              pagesScanned: 1,
              pagesExhausted: true,
              nextStart: null,
              effectiveFrom: null,
              effectiveTo: null,
            },
          ],
        },
      }),
    );
    spoolMock.inspectEntitySpool.mockResolvedValue({
      exists: true,
      rowCount: 2,
      spoolPath: '/tmp/spool/lead.jsonl',
    });
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '9' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(clientMock.callBitrix).toHaveBeenCalledTimes(1); // só deal
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'completed',
          totalCount: 3,
          countByEntity: { lead: 2, deal: 1 },
        }),
      }),
    );
  });

  it('heartbeat renova updatedAt só de run running do tenant', async () => {
    const { touchExtractionHeartbeat } = await import('../extraction.js');
    await touchExtractionHeartbeat('org-1', 'run-1');
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith({
      where: { id: 'run-1', organizationId: 'org-1', status: 'running' },
      data: { errorMessage: null },
    });
  });

  it('spool com linhas além do progresso persistido é truncado e retoma do cursor', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({
        entities: ['lead'],
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'running',
              processed: 2,
              pagesScanned: 1,
              pagesExhausted: false,
              nextStart: 50,
              effectiveFrom: null,
              effectiveTo: null,
            },
          ],
        },
      }),
    );
    spoolMock.inspectEntitySpool.mockResolvedValue({
      exists: true,
      rowCount: 4,
      spoolPath: '/tmp/spool/lead.jsonl',
    });
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '3' }], next: null });

    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');

    expect(spoolMock.truncateEntitySpool).toHaveBeenCalledWith('org-1', 'run-1', 'lead', 2);
    expect((clientMock.callBitrix.mock.calls[0][2] as { start: number }).start).toBe(50);
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'completed', totalCount: 3 }),
      }),
    );
  });

  it('redispara run queued órfã e falha queued sem tentativas restantes', async () => {
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      {
        id: 'run-queued',
        organizationId: 'org-1',
        attempts: 1,
        correlationId: 'c3',
        status: 'queued',
      },
      {
        id: 'run-queued-max',
        organizationId: 'org-1',
        attempts: 3,
        correlationId: 'c4',
        status: 'queued',
      },
    ]);
    prismaMock.bitrixExtractionRun.updateMany.mockResolvedValue({ count: 1 });
    const { reconcileStuckRuns } = await import('../extraction.js');
    const result = await reconcileStuckRuns('org-1', 1000);
    expect(result).toEqual({ reconciledCount: 2, retriedCount: 1, failedCount: 1 });
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'run-queued-max', status: 'queued' }),
        data: expect.objectContaining({ status: 'failed' }),
      }),
    );
  });

  it('recusa nova extração com run ativa na mesma conexão (409, sem criar linha)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({
      id: 'run-ativa',
      status: 'running',
    });
    const { createExtractionRun } = await import('../extraction.js');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        connectionId: 'conn-1',
        entities: ['lead'],
        filters: { period: 'all' },
      }),
    ).rejects.toThrow('Já existe uma extração em andamento');
    expect(prismaMock.bitrixExtractionRun.create).not.toHaveBeenCalled();
    expect(prismaMock.bitrixExtractionRun.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          connectionId: 'conn-1',
          status: { in: ['queued', 'running'] },
        },
      }),
    );
  });

  it('cursor next que não avança falha sem duplicar página no spool', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(baseRun({ entities: ['lead'] }));
    clientMock.callBitrix.mockResolvedValue({ result: [{ ID: '1' }], next: 0 });
    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');
    // 2 tentativas da entidade, nenhuma página entregue ao spool.
    expect(clientMock.callBitrix).toHaveBeenCalledTimes(2);
    const writer = spoolWriters.get('lead');
    expect(writer?.rows ?? 0).toBe(0);
    expect(prismaMock.bitrixExtractionRun.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'failed',
          errorMessage: expect.stringContaining('Cursor de paginação inválido'),
        }),
      }),
    );
  });

  it('recusa fields malformados na criação (400 síncrono, sem criar linha)', async () => {
    const { createExtractionRun } = await import('../extraction.js');
    const base = { connectionId: 'conn-1', entities: ['lead'], filters: { period: 'all' } };
    await expect(
      createExtractionRun('org-1', 'user-1', { ...base, fields: { lead: ['ID;DROP'] } }),
    ).rejects.toThrow('Nome de campo inválido');
    await expect(
      createExtractionRun('org-1', 'user-1', { ...base, fields: { entidadeX: ['ID'] } }),
    ).rejects.toThrow('entidade desconhecida');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        ...base,
        fields: { lead: Array.from({ length: 201 }, (_, i) => `F${i}`) },
      }),
    ).rejects.toThrow('Lista de campos inválida');
    expect(prismaMock.bitrixExtractionRun.create).not.toHaveBeenCalled();
  });

  it('recusa excluir run ativa (409) sem apagar arquivos nem linha', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue({ id: 'run-1', status: 'running' });
    const { deleteExtractionRun } = await import('../extraction.js');
    await expect(deleteExtractionRun('org-1', 'run-1')).rejects.toMatchObject({ statusCode: 409 });
    expect(filesMock.deleteExtractionRunFiles).not.toHaveBeenCalled();
    expect(prismaMock.bitrixExtractionRun.deleteMany).not.toHaveBeenCalled();
  });

  it('recusa filtros malformados na criação e normaliza take inválido na listagem', async () => {
    const { createExtractionRun, listExtractionRuns } = await import('../extraction.js');
    const base = { connectionId: 'conn-1', entities: ['deal'] };
    await expect(
      createExtractionRun('org-1', 'user-1', {
        ...base,
        filters: { period: 'all', categoryId: 'x1' },
      }),
    ).rejects.toThrow('categoryId inválido');
    await expect(
      createExtractionRun('org-1', 'user-1', {
        ...base,
        filters: { period: 'all', search: 'a'.repeat(201) },
      }),
    ).rejects.toThrow('search inválido');
    expect(prismaMock.bitrixExtractionRun.create).not.toHaveBeenCalled();
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([]);
    await listExtractionRuns('org-1', Number.NaN);
    expect(prismaMock.bitrixExtractionRun.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 50 }),
    );
  });

  it('checkpoint de run com filtros diferentes não é aplicado (sem pular registros)', async () => {
    prismaMock.bitrixExtractionRun.findFirst.mockResolvedValue(
      baseRun({ entities: ['lead'], filters: { period: 'all' } }),
    );
    prismaMock.bitrixExtractionRun.findMany.mockResolvedValue([
      {
        id: 'run-anterior',
        filters: { period: 'all', search: 'empresa-x' },
        progress: {
          entities: [
            {
              entity: 'lead',
              status: 'done',
              pagesExhausted: true,
              checkpointTo: '2026-12-01T00:00:00.000Z',
            },
          ],
        },
      },
    ]);
    clientMock.callBitrix.mockResolvedValueOnce({ result: [{ ID: '1' }], next: null });
    const { executeExtractionRun } = await import('../extraction.js');
    await executeExtractionRun('org-1', 'run-1');
    const params = clientMock.callBitrix.mock.calls[0][2] as { filter: Record<string, unknown> };
    expect(params.filter['>=DATE_CREATE']).toBeUndefined();
  });
});
