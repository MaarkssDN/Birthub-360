import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import {
  buildImportSummary,
  buildRejectedRowsCsv,
  type CsvParsedRow,
  detectCsvDelimiter,
  parseCsvLine,
  parseCsvStream,
  processCsvStreamInBatches,
  processTenantCsvImport,
  sanitizeSpreadsheetCell,
  type TenantCsvImportBatch,
  TenantCsvImportError,
} from '../csv.parser.js';

describe('[28 · Milo] Parser de importação CSV por streaming de chunks (Node streams)', () => {
  it('processa chunks arbitrários fragmentados no meio de linhas e de campos entre aspas com CRLF e BOM', async () => {
    const chunks = [
      Buffer.from('\uFEFFnome,email,observacao\r\n"Maria, ', 'utf-8'),
      Buffer.from('Silva",maria@exemplo.com,"Linha 1\nLinha 2 com ""aspas"""\r\n', 'utf-8'),
      Buffer.from('Joao,joao@exemplo.com,Simples\r\n\r\n', 'utf-8'),
      Buffer.from('Ana,ana@exemplo.com,Final', 'utf-8'),
    ];

    const stream = Readable.from(chunks);
    const rows: CsvParsedRow[] = [];

    for await (const row of parseCsvStream(stream)) {
      rows.push(row);
    }

    expect(rows).toEqual([
      {
        rowNumber: 1,
        lineNumber: 2,
        record: {
          nome: 'Maria, Silva',
          email: 'maria@exemplo.com',
          observacao: 'Linha 1\nLinha 2 com "aspas"',
        },
      },
      {
        rowNumber: 2,
        lineNumber: 4,
        record: {
          nome: 'Joao',
          email: 'joao@exemplo.com',
          observacao: 'Simples',
        },
      },
      {
        rowNumber: 3,
        lineNumber: 6,
        record: {
          nome: 'Ana',
          email: 'ana@exemplo.com',
          observacao: 'Final',
        },
      },
    ]);
  });

  it('emite lotes (batches) sob demanda respeitando batchSize sem acumular todas as linhas', async () => {
    async function* generateLargeCsvChunks() {
      yield 'id,email\n';
      for (let i = 1; i <= 25; i++) {
        yield `${i},lead${i}@birthhub.test\n`;
      }
    }

    const batchLengths: number[] = [];
    const result = await processCsvStreamInBatches(
      Readable.from(generateLargeCsvChunks()),
      async (batch) => {
        batchLengths.push(batch.length);
      },
      { batchSize: 10 },
    );

    expect(result).toEqual({ totalRows: 25, batchesProcessed: 3 });
    expect(batchLengths).toEqual([10, 10, 5]);
  });

  it('rejeita linha malformada que excede maxLineBytes sem quebra de linha (proteção contra OOM)', async () => {
    const oversizedStream = Readable.from(['col1,col2\n', 'a'.repeat(2048)]);

    await expect(async () => {
      for await (const _ of parseCsvStream(oversizedStream, { maxLineBytes: 512 })) {
        // deve lançar antes de emitir a linha gigante
      }
    }).rejects.toThrow(/limite de segurança/i);
  });

  it('suporta delimitador ponto-e-vírgula (padrão Excel PT-BR)', () => {
    expect(parseCsvLine('Lead 1;11999990000;"São Paulo; SP"', ';')).toEqual([
      'Lead 1',
      '11999990000',
      'São Paulo; SP',
    ]);
  });
});

describe('[28 · Milo] Importação com tenant obrigatório, validação e idempotência', () => {
  const csv =
    'nome,email\nMaria,maria@exemplo.com\nMaria,maria@exemplo.com\nSemEmail,\nJoao,joao@exemplo.com\n';

  it('exige organizationId e idempotencyKey antes de entregar qualquer lote', async () => {
    await expect(
      processTenantCsvImport(Readable.from([csv]), async () => {}, {
        organizationId: '  ',
        idempotencyKey: 'job-1',
      }),
    ).rejects.toThrow(/organizationId é obrigatório/);
    await expect(
      processTenantCsvImport(Readable.from([csv]), async () => {}, {
        organizationId: 'org-1',
        idempotencyKey: '',
      }),
    ).rejects.toThrow(/idempotencyKey é obrigatório/);
  });

  it('carimba tenant, deduplica intra-arquivo e reporta rejeitados com linha física', async () => {
    const batches: TenantCsvImportBatch[] = [];
    const result = await processTenantCsvImport(
      Readable.from([csv]),
      async (batch) => {
        batches.push(batch);
      },
      {
        organizationId: 'org-1',
        idempotencyKey: 'job-1',
        requiredHeaders: ['nome', 'email'],
        dedupeBy: ['email'],
        validateRow: (row) => (row.record.email ? [] : ['email obrigatório']),
      },
    );

    expect(result).toMatchObject({
      organizationId: 'org-1',
      totalRows: 4,
      acceptedRows: 2,
      duplicateRows: 1,
      batchesProcessed: 1,
    });
    expect(result.rejected).toEqual([
      expect.objectContaining({ lineNumber: 4, reasons: ['email obrigatório'] }),
    ]);
    expect(batches[0].organizationId).toBe('org-1');
    expect(batches[0].rows.every((row) => row.organizationId === 'org-1')).toBe(true);
    expect(batches[0].rows[0].rowIdempotencyKey).toMatch(/^[a-f0-9]{64}$/);
  });

  it('retry com a mesma chave reproduz chaves de lote/linha; tenant diferente muda as chaves', async () => {
    const run = async (organizationId: string) => {
      const batches: TenantCsvImportBatch[] = [];
      await processTenantCsvImport(
        Readable.from(['nome,email\nMaria,maria@exemplo.com\n']),
        async (batch) => {
          batches.push(batch);
        },
        { organizationId, idempotencyKey: 'job-1' },
      );
      return batches[0];
    };
    const first = await run('org-1');
    const retry = await run('org-1');
    const otherTenant = await run('org-2');
    expect(retry.batchIdempotencyKey).toBe(first.batchIdempotencyKey);
    expect(retry.rows[0].rowIdempotencyKey).toBe(first.rows[0].rowIdempotencyKey);
    expect(otherTenant.rows[0].rowIdempotencyKey).not.toBe(first.rows[0].rowIdempotencyKey);
  });

  it('falha de lote expõe progresso exato para retry idempotente (erro parcial)', async () => {
    let calls = 0;
    const failure = await processTenantCsvImport(
      Readable.from(['id\n1\n2\n3\n']),
      async () => {
        calls++;
        if (calls === 2) throw new Error('banco indisponível');
      },
      { organizationId: 'org-1', idempotencyKey: 'job-2', batchSize: 1 },
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(TenantCsvImportError);
    expect((failure as TenantCsvImportError).progress).toMatchObject({
      organizationId: 'org-1',
      batchesProcessed: 1,
      acceptedRows: 2,
    });
  });

  it('rejeita cabeçalho obrigatório ausente e linha com colunas a mais sem abortar', async () => {
    await expect(
      processTenantCsvImport(Readable.from(['nome\nMaria\n']), async () => {}, {
        organizationId: 'org-1',
        idempotencyKey: 'job-3',
        requiredHeaders: ['email'],
      }),
    ).rejects.toThrow(/Cabeçalhos obrigatórios ausentes: email/);

    const result = await processTenantCsvImport(
      Readable.from(['nome,email\nMaria,maria@exemplo.com,extra\nJoao,joao@exemplo.com\n']),
      async () => {},
      { organizationId: 'org-1', idempotencyKey: 'job-4' },
    );
    expect(result.acceptedRows).toBe(1);
    expect(result.rejected).toEqual([
      expect.objectContaining({
        lineNumber: 2,
        reasons: [expect.stringContaining('Esperadas 2 colunas')],
      }),
    ]);
  });

  it('fecha contornos do teto de linha e valida opções (F-01/F-06)', async () => {
    const collect = async (source: string[], options = {}) => {
      const rows: CsvParsedRow[] = [];
      for await (const row of parseCsvStream(Readable.from(source), options)) rows.push(row);
      return rows;
    };
    // Linha gigante depois de uma quebra válida não escapa do teto.
    await expect(
      collect(['a,b\n', `${'x'.repeat(2048)},y\n`], { maxLineBytes: 512 }),
    ).rejects.toThrow(/limite de segurança/);
    // Campo entre aspas aberto acumulando também tem teto.
    await expect(collect(['a\n', `"${'x'.repeat(2048)}\n`], { maxLineBytes: 512 })).rejects.toThrow(
      /limite de segurança/,
    );
    await expect(collect(['a\n1\n'], { batchSize: Number.NaN })).rejects.toThrow(/batchSize/);
    await expect(collect(['a\n1\n'], { delimiter: ';;' })).rejects.toThrow(/Delimitador/);
  });

  it('não funde registros por aspas no meio do valor e exige fechamento no EOF (F-03)', async () => {
    const rows: CsvParsedRow[] = [];
    for await (const row of parseCsvStream(Readable.from(['nome,obs\nMaria,a"b\nJoao,ok\n']))) {
      rows.push(row);
    }
    expect(rows.map((row) => row.record.nome)).toEqual(['Maria', 'Joao']);

    await expect(async () => {
      for await (const _ of parseCsvStream(Readable.from(['nome\n"Maria\n']))) {
        // deve lançar
      }
    }).rejects.toThrow(/não foi fechado/);
  });

  it('rejeita cabeçalho duplicado e lê windows-1252 do Excel brasileiro (F-04/F-05)', async () => {
    await expect(async () => {
      for await (const _ of parseCsvStream(Readable.from(['email,Email\na@b.c,d@e.f\n']))) {
        // deve lançar
      }
    }).rejects.toThrow(/duplicado/);

    const latin1 = Buffer.from('nome;cidade\nJosé;São Paulo\n', 'latin1');
    const rows: CsvParsedRow[] = [];
    for await (const row of parseCsvStream(Readable.from([latin1]), {
      delimiter: ';',
      encoding: 'windows-1252',
    })) {
      rows.push(row);
    }
    expect(rows[0].record).toEqual({ nome: 'José', cidade: 'São Paulo' });

    // O mesmo arquivo declarado como utf-8 falha explicitamente, sem U+FFFD silencioso.
    await expect(async () => {
      for await (const _ of parseCsvStream(Readable.from([latin1]), { delimiter: ';' })) {
        // deve lançar
      }
    }).rejects.toThrow(/não está em utf-8 válido/);
  });
});

describe('[28 · Milo] Importação 2ª frente: limites totais, delimitador auto e relatório de rejeitados', () => {
  it('aplica teto de bytes do arquivo inteiro', async () => {
    await expect(async () => {
      for await (const _ of parseCsvStream(Readable.from(['a\n', '1\n2\n3\n']), {
        maxTotalBytes: 4,
      })) {
        // deve lançar
      }
    }).rejects.toThrow(/Arquivo CSV excede/);
  });

  it('detecta delimitador ; do Excel PT-BR e tabulação', async () => {
    expect(detectCsvDelimiter('nome;email;telefone')).toBe(';');
    expect(detectCsvDelimiter('nome,email')).toBe(',');
    const rows: CsvParsedRow[] = [];
    for await (const row of parseCsvStream(
      Readable.from(['nome;email\nMaria;maria@exemplo.com\n']),
      {
        delimiter: 'auto',
      },
    )) {
      rows.push(row);
    }
    expect(rows[0].record).toEqual({ nome: 'Maria', email: 'maria@exemplo.com' });
  });

  it('relatório de rejeitados carimba tenant e neutraliza formula injection', () => {
    expect(sanitizeSpreadsheetCell('=2+5')).toBe("'=2+5");
    expect(sanitizeSpreadsheetCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(sanitizeSpreadsheetCell('Maria')).toBe('Maria');

    const report = buildRejectedRowsCsv(
      [
        {
          rowNumber: 1,
          lineNumber: 2,
          record: { nome: '=HYPERLINK("http://evil")', email: 'x' },
          reasons: ['email inválido'],
        },
      ],
      { organizationId: 'org-1', idempotencyKey: 'job-9' },
    );
    expect(report).toContain('organizationId;idempotencyKey;rowNumber;lineNumber;reasons;record');
    expect(report).toContain('org-1;job-9;1;2;email inválido;');
    expect(report).not.toContain(';=HYPERLINK');
    expect(report).toContain("'=HYPERLINK");

    expect(() =>
      buildRejectedRowsCsv([], { organizationId: ' ', idempotencyKey: 'job-9' }),
    ).toThrow(/organizationId é obrigatório/);
  });
});

describe('[28 · Milo] Importação 3ª frente: deduplicação e relatório sem falso sucesso', () => {
  it('deduplica por qualquer identidade (email OU telefone) e contra chaves já aplicadas', async () => {
    const csv =
      'nome,email,telefone\nMaria,maria@exemplo.com,11999990000\nMaria Nova,outra@exemplo.com,11999990000\nJoao,joao@exemplo.com,11888880000\n';
    const first = await processTenantCsvImport(Readable.from([csv]), async () => {}, {
      organizationId: 'org-1',
      idempotencyKey: 'job-dedup',
      dedupeByAnyOf: [['email'], ['telefone']],
    });
    expect(first).toMatchObject({
      acceptedRows: 2,
      duplicateRows: 1,
      status: 'completed_with_duplicates',
    });

    // Reimportação do mesmo job: chaves já aplicadas não são entregues de novo.
    const appliedKeys: string[] = [];
    await processTenantCsvImport(
      Readable.from(['nome,email,telefone\nJoao,joao@exemplo.com,11888880000\n']),
      async (batch) => {
        appliedKeys.push(...batch.rows.map((row) => row.rowIdempotencyKey));
      },
      { organizationId: 'org-1', idempotencyKey: 'job-dedup', dedupeBy: ['email'] },
    );
    let delivered = 0;
    const retry = await processTenantCsvImport(
      Readable.from(['nome,email,telefone\nJoao,joao@exemplo.com,11888880000\n']),
      async (batch) => {
        delivered += batch.rows.length;
      },
      {
        organizationId: 'org-1',
        idempotencyKey: 'job-dedup',
        dedupeBy: ['email'],
        existingRowIdempotencyKeys: appliedKeys,
      },
    );
    expect(delivered).toBe(0);
    expect(retry).toMatchObject({ duplicateExistingRows: 1, appliedRows: 0 });
  });

  it('ack do consumidor que não fecha vira erro, nunca sucesso (sem falso sucesso)', async () => {
    const failure = await processTenantCsvImport(
      Readable.from(['id\n1\n2\n']),
      async () => ({ applied: 1 }), // entregues 2, aplicadas 1, sem skipped
      { organizationId: 'org-1', idempotencyKey: 'job-ack' },
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TenantCsvImportError);
    expect((failure as Error).message).toMatch(/Falha ao aplicar o lote 0/);
    expect(((failure as TenantCsvImportError).cause as Error).message).toMatch(
      /Ack do lote 0 não fecha/,
    );

    const ok = await processTenantCsvImport(
      Readable.from(['id\n1\n2\n']),
      async () => ({ applied: 1, skippedDuplicates: 1 }),
      { organizationId: 'org-1', idempotencyKey: 'job-ack-2' },
    );
    expect(ok).toMatchObject({
      appliedRows: 1,
      skippedByConsumerRows: 1,
      status: 'completed_with_duplicates',
    });
  });

  it('status e resumo nunca mascaram rejeição, duplicado ou arquivo vazio', async () => {
    const withRejection = await processTenantCsvImport(
      Readable.from(['nome,email\nMaria,\n']),
      async () => {},
      {
        organizationId: 'org-1',
        idempotencyKey: 'job-status',
        validateRow: (row) => (row.record.email ? [] : ['email obrigatório']),
      },
    );
    expect(withRejection.status).toBe('completed_with_rejections');
    expect(buildImportSummary(withRejection)).toMatch(/COM REJEIÇÕES/);

    const empty = await processTenantCsvImport(Readable.from(['nome,email\n']), async () => {}, {
      organizationId: 'org-1',
      idempotencyKey: 'job-empty',
    });
    expect(empty.status).toBe('empty');
    expect(buildImportSummary(empty)).toMatch(/nenhuma linha de dados/);

    await expect(
      processTenantCsvImport(Readable.from(['']), async () => {}, {
        organizationId: 'org-1',
        idempotencyKey: 'job-blank',
      }),
    ).rejects.toThrow(/Arquivo CSV vazio/);

    const clean = await processTenantCsvImport(
      Readable.from(['nome,email\nMaria,maria@exemplo.com\n']),
      async () => {},
      { organizationId: 'org-1', idempotencyKey: 'job-clean' },
    );
    expect(clean.status).toBe('completed');
    expect(buildImportSummary(clean)).toMatch(/^Importação concluída:/);
  });
});

describe('[28 · Milo] Importação 4ª frente: prévia, cancelamento, progresso e de-para', () => {
  it('dry-run valida e conta sem chamar onBatch nem gravar', async () => {
    let calls = 0;
    const result = await processTenantCsvImport(
      Readable.from(['nome,email\nMaria,maria@exemplo.com\nMaria,maria@exemplo.com\n']),
      async () => {
        calls++;
      },
      { organizationId: 'org-1', idempotencyKey: 'job-dry', dedupeBy: ['email'], dryRun: true },
    );
    expect(calls).toBe(0);
    expect(result).toMatchObject({
      dryRun: true,
      acceptedRows: 1,
      duplicateRows: 1,
      appliedRows: 0,
      batchesProcessed: 0,
    });
    expect(buildImportSummary(result)).toMatch(/PRÉVIA \(dry-run, nada foi gravado\)/);
  });

  it('cancelamento aborta com progresso exato do já aplicado', async () => {
    const controller = new AbortController();
    const failure = await processTenantCsvImport(
      Readable.from(['id\n1\n2\n3\n4\n']),
      async () => {
        controller.abort();
      },
      {
        organizationId: 'org-1',
        idempotencyKey: 'job-abort',
        batchSize: 2,
        signal: controller.signal,
      },
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(TenantCsvImportError);
    expect((failure as Error).message).toMatch(/cancelada pelo chamador/);
    expect((failure as TenantCsvImportError).progress).toMatchObject({
      batchesProcessed: 1,
      appliedRows: 2,
    });
  });

  it('de-para de colunas + progresso + teto de rejeitados guardados', async () => {
    const progress: number[] = [];
    const batches: string[] = [];
    const result = await processTenantCsvImport(
      Readable.from(['Nome Completo,E-mail\nMaria,maria@exemplo.com\n,\n,\n,\n']),
      async (batch) => {
        batches.push(...batch.rows.map((row) => row.record.nome));
      },
      {
        organizationId: 'org-1',
        idempotencyKey: 'job-map',
        batchSize: 1,
        columnMapping: { 'Nome Completo': 'nome', 'E-mail': 'email' },
        validateRow: (row) => (row.record.nome ? [] : ['nome obrigatório']),
        maxRejectedStored: 1,
        onProgress: (p) => progress.push(p.totalRows),
      },
    );
    expect(batches).toEqual(['Maria']);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejectedTruncated).toBe(2);
    expect(result.status).toBe('completed_with_rejections');
    expect(progress.length).toBeGreaterThan(0);
  });
});

describe('[28 · Milo] Cobertura delta: erros de limite/delimitador/cabeçalho', () => {
  it('rejeita delimitador inválido e aspas não fechadas em parseCsvLine', () => {
    expect(() => parseCsvLine('a,b', ';;')).toThrow(/1 caractere/);
    expect(() => parseCsvLine('"abc,def')).toThrow(/não foi fechado/);
  });

  it('rejeita limite não positivo, cabeçalho duplicado e excesso de colunas', async () => {
    await expect(async () => {
      for await (const _row of parseCsvStream(Readable.from(['a\n1\n']), { maxRows: 0 })) {
        // consome
      }
    }).rejects.toThrow(/inteiro positivo/);
    await expect(async () => {
      for await (const _row of parseCsvStream(Readable.from(['Nome,nome\nMaria,x\n']))) {
        // consome
      }
    }).rejects.toThrow(/duplicado/);
    await expect(async () => {
      for await (const _row of parseCsvStream(Readable.from(['a,b,c\n1,2,3\n']), {
        maxColumns: 2,
      })) {
        // consome
      }
    }).rejects.toThrow(/excede 2 colunas/);
  });
});
