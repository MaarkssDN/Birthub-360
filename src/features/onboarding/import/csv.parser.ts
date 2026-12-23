import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';

export interface CsvStreamParseOptions {
  /** Delimitador de colunas (1 caractere) ou `auto` (detecta `;`/`,`/tab pelo cabeçalho). Padrão: `,` */
  delimiter?: string;
  /** Limite máximo de bytes do arquivo inteiro. Padrão: 100MB */
  maxTotalBytes?: number;
  /** Quantidade máxima de linhas emitidas por lote (batch) quando `onBatch` é usado. Padrão: 500 */
  batchSize?: number;
  /** Quando true (padrão), ignora linhas completamente vazias. */
  skipEmptyLines?: boolean;
  /** Limite máximo de bytes por linha física/lógica. Padrão: 1MB */
  maxLineBytes?: number;
  /** Limite máximo de linhas de dados. Padrão: 1.000.000 */
  maxRows?: number;
  /** Limite máximo de colunas do cabeçalho. Padrão: 256 */
  maxColumns?: number;
  /**
   * Codificação dos chunks Buffer. Padrão: `utf-8` estrito (bytes inválidos
   * geram erro, nunca substituição silenciosa). Use `windows-1252` para CSV
   * legado do Excel brasileiro.
   */
  encoding?: 'utf-8' | 'windows-1252';
  /** Chamado uma vez com os cabeçalhos normalizados, antes da 1ª linha. */
  onHeaders?: (headers: string[]) => void;
  /**
   * Quando presente, linhas estruturalmente inválidas (colunas a mais/a
   * menos) são reportadas aqui e descartadas, em vez de abortar o stream.
   */
  onRejectedRow?: (rejected: CsvRejectedRow) => void;
}

export interface CsvParsedRow {
  /** Índice da linha de dados (1-based, após o cabeçalho). */
  rowNumber: number;
  /** Linha física inicial no arquivo (1-based, contando cabeçalho e vazias). */
  lineNumber: number;
  /** Mapa `{ [header]: valor }` da linha. */
  record: Record<string, string>;
}

export interface CsvRejectedRow {
  rowNumber: number;
  lineNumber: number;
  record: Record<string, string> | null;
  reasons: string[];
}

export class CsvImportError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'CsvImportError';
    this.code = code;
  }
}

const MAX_BATCH_SIZE = 10_000;

function validateOptions(
  options: CsvStreamParseOptions,
): Required<
  Pick<
    CsvStreamParseOptions,
    | 'delimiter'
    | 'skipEmptyLines'
    | 'maxLineBytes'
    | 'maxRows'
    | 'maxColumns'
    | 'maxTotalBytes'
    | 'encoding'
  >
> & { batchSize: number } {
  const delimiter = options.delimiter ?? ',';
  if (
    delimiter !== 'auto' &&
    (delimiter.length !== 1 || delimiter === '"' || delimiter === '\n' || delimiter === '\r')
  ) {
    throw new CsvImportError(
      'INVALID_DELIMITER',
      'Delimitador CSV deve ter 1 caractere e não pode ser aspas/quebra de linha.',
    );
  }
  const batchSize = options.batchSize ?? 500;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > MAX_BATCH_SIZE) {
    throw new CsvImportError(
      'INVALID_BATCH_SIZE',
      `batchSize deve ser inteiro entre 1 e ${MAX_BATCH_SIZE}.`,
    );
  }
  const maxLineBytes = options.maxLineBytes ?? 1024 * 1024;
  const maxRows = options.maxRows ?? 1_000_000;
  const maxColumns = options.maxColumns ?? 256;
  const maxTotalBytes = options.maxTotalBytes ?? 100 * 1024 * 1024;
  for (const [name, value] of [
    ['maxLineBytes', maxLineBytes],
    ['maxRows', maxRows],
    ['maxColumns', maxColumns],
    ['maxTotalBytes', maxTotalBytes],
  ] as const) {
    if (!Number.isInteger(value) || value < 1) {
      throw new CsvImportError('INVALID_LIMIT', `${name} deve ser inteiro positivo.`);
    }
  }
  return {
    delimiter,
    batchSize,
    skipEmptyLines: options.skipEmptyLines ?? true,
    maxLineBytes,
    maxRows,
    maxColumns,
    maxTotalBytes,
    encoding: options.encoding ?? 'utf-8',
  };
}

/**
 * Parser de linha CSV compatível com RFC 4180 (suporta campos entre aspas, delimitadores
 * internos e aspas escapadas `""`). Aspas só abrem campo no início dele (espaços
 * anteriores são ignorados); conteúdo entre aspas é preservado sem trim.
 * Aspas não fechadas são erro explícito, nunca registro truncado silencioso.
 */
export function parseCsvLine(line: string, delimiter = ','): string[] {
  if (delimiter.length !== 1) {
    throw new CsvImportError('INVALID_DELIMITER', 'Delimitador CSV deve ter 1 caractere.');
  }
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;
  let quoted = false;

  const pushField = () => {
    fields.push(quoted ? current : current.trim());
    current = '';
    quoted = false;
  };

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' && current.trim().length === 0) {
      current = '';
      inQuotes = true;
      quoted = true;
      continue;
    }

    if (ch === delimiter) {
      pushField();
      continue;
    }

    current += ch;
  }

  if (inQuotes) {
    throw new CsvImportError('UNCLOSED_QUOTES', 'Campo CSV entre aspas não foi fechado.');
  }
  pushField();
  return fields;
}

/**
 * Mesma regra de abertura de aspas do parseCsvLine: só abre no início do
 * campo. Um `"` no meio de um valor (ex.: `a"b`) não funde linhas seguintes.
 */
function hasUnclosedQuotes(fragment: string, delimiter: string | null): boolean {
  let inQuotes = false;
  let fieldHasContent = false;
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i];
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < fragment.length && fragment[i + 1] === '"') {
          i++;
        } else {
          inQuotes = false;
        }
      }
      continue;
    }
    if (ch === '\n' || (delimiter ? ch === delimiter : ch === ',' || ch === ';' || ch === '\t')) {
      fieldHasContent = false;
    } else if (ch === '"' && !fieldHasContent) {
      inQuotes = true;
      fieldHasContent = true;
    } else if (ch.trim().length > 0) {
      fieldHasContent = true;
    }
  }
  return inQuotes;
}

/** Detecta o delimitador pelo cabeçalho contando separadores fora de aspas. */
export function detectCsvDelimiter(headerLine: string): string {
  const counts = new Map<string, number>([
    [';', 0],
    [',', 0],
    ['\t', 0],
  ]);
  let inQuotes = false;
  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && counts.has(ch)) {
      counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
  }
  // Empate favorece ';' (Excel PT-BR), depois ','.
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

function byteLength(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/**
 * Converte uma entrada (`Readable` do Node, `AsyncIterable<Buffer | string>`) em um
 * `AsyncGenerator<CsvParsedRow>` incremental, sem carregar o arquivo inteiro em
 * memória. Limites de linha/linhas/colunas são sempre aplicados — inclusive a
 * campo entre aspas multilinha e ao residual do buffer entre chunks.
 */
export async function* parseCsvStream(
  source: Readable | AsyncIterable<Buffer | string>,
  options: CsvStreamParseOptions = {},
): AsyncGenerator<CsvParsedRow, void, undefined> {
  const validated = validateOptions(options);
  const { skipEmptyLines, maxLineBytes, maxRows, maxColumns, maxTotalBytes, encoding } = validated;
  let delimiter: string | null = validated.delimiter === 'auto' ? null : validated.delimiter;
  let totalBytes = 0;
  const decoder = new TextDecoder(encoding, { fatal: true });

  let buffer = '';
  let headers: string[] | null = null;
  let rowNumber = 0;
  let physicalLine = 1;
  let seenText = false;

  const assertLineSize = (text: string) => {
    if (byteLength(text) > maxLineBytes) {
      throw new CsvImportError(
        'LINE_TOO_LARGE',
        `Linha CSV excede o limite de segurança (${maxLineBytes} bytes).`,
      );
    }
  };

  const emitLine = (rawLine: string, startLine: number): CsvParsedRow | null => {
    assertLineSize(rawLine);
    const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (skipEmptyLines && line.trim().length === 0) {
      return null;
    }

    if (delimiter === null) {
      delimiter = detectCsvDelimiter(line);
    }
    const values = parseCsvLine(line, delimiter);
    if (!headers) {
      if (values.length > maxColumns) {
        throw new CsvImportError('TOO_MANY_COLUMNS', `Cabeçalho CSV excede ${maxColumns} colunas.`);
      }
      headers = values.map((h, idx) => h.trim() || `col_${idx + 1}`);
      const seen = new Set<string>();
      for (const header of headers) {
        const key = header.toLocaleLowerCase('pt-BR');
        if (seen.has(key)) {
          throw new CsvImportError('DUPLICATE_HEADER', `Cabeçalho CSV duplicado: "${header}".`);
        }
        seen.add(key);
      }
      options.onHeaders?.([...headers]);
      return null;
    }

    rowNumber++;
    if (rowNumber > maxRows) {
      throw new CsvImportError('TOO_MANY_ROWS', `Arquivo CSV excede ${maxRows} linhas de dados.`);
    }
    if (values.length !== headers.length) {
      const reasons = [
        `Esperadas ${headers.length} colunas, encontradas ${values.length} na linha física ${startLine}.`,
      ];
      if (options.onRejectedRow) {
        options.onRejectedRow({ rowNumber, lineNumber: startLine, record: null, reasons });
        return null;
      }
      throw new CsvImportError('COLUMN_COUNT_MISMATCH', reasons[0]);
    }

    const record: Record<string, string> = Object.create(null);
    for (let i = 0; i < headers.length; i++) {
      record[headers[i]] = values[i];
    }
    return { rowNumber, lineNumber: startLine, record };
  };

  const decodeChunk = (rawChunk: Buffer | string): string => {
    if (typeof rawChunk === 'string') return rawChunk;
    try {
      return decoder.decode(rawChunk, { stream: true });
    } catch {
      throw new CsvImportError(
        'INVALID_ENCODING',
        `Arquivo não está em ${encoding} válido; declare a codificação correta (ex.: windows-1252).`,
      );
    }
  };

  for await (const rawChunk of source) {
    totalBytes += typeof rawChunk === 'string' ? byteLength(rawChunk) : (rawChunk as Buffer).length;
    if (totalBytes > maxTotalBytes) {
      throw new CsvImportError(
        'FILE_TOO_LARGE',
        `Arquivo CSV excede o limite de segurança (${maxTotalBytes} bytes).`,
      );
    }
    let chunkText = decodeChunk(rawChunk as Buffer | string);
    if (!seenText && chunkText.length > 0) {
      chunkText = chunkText.replace(/^\uFEFF/, '');
      seenText = true;
    }
    buffer += chunkText;

    let searchStart = 0;
    while (true) {
      const nlIndex = buffer.indexOf('\n', searchStart);
      if (nlIndex === -1) break;

      const candidate = buffer.slice(0, nlIndex);
      assertLineSize(candidate);
      if (hasUnclosedQuotes(candidate, delimiter)) {
        searchStart = nlIndex + 1;
        continue;
      }

      const startLine = physicalLine;
      physicalLine += candidate.split('\n').length;
      buffer = buffer.slice(nlIndex + 1);
      searchStart = 0;

      const parsed = emitLine(candidate, startLine);
      if (parsed) yield parsed;
    }

    // Residual sem quebra (ou campo entre aspas aberto) também tem teto:
    // é aqui que um arquivo malformado tentaria exaurir a memória.
    assertLineSize(buffer);
  }

  try {
    buffer += decoder.decode();
  } catch {
    throw new CsvImportError('INVALID_ENCODING', `Arquivo não está em ${encoding} válido.`);
  }
  if (!seenText) {
    buffer = buffer.replace(/^\uFEFF/, '');
  }
  if (!headers && buffer.trim().length === 0) {
    throw new CsvImportError('EMPTY_FILE', 'Arquivo CSV vazio: nenhum cabeçalho encontrado.');
  }
  if (buffer.length > 0) {
    if (hasUnclosedQuotes(buffer, delimiter)) {
      throw new CsvImportError(
        'UNCLOSED_QUOTES',
        'Campo CSV entre aspas não foi fechado até o fim do arquivo.',
      );
    }
    const parsed = emitLine(buffer, physicalLine);
    if (parsed) yield parsed;
  }
}

/**
 * Consome um CSV em lotes aplicando backpressure: o próximo lote só é lido
 * quando a promise `onBatch` do lote atual resolve.
 */
export async function processCsvStreamInBatches(
  source: Readable | AsyncIterable<Buffer | string>,
  onBatch: (batch: CsvParsedRow[]) => Promise<void> | void,
  options: CsvStreamParseOptions = {},
): Promise<{ totalRows: number; batchesProcessed: number }> {
  const { batchSize } = validateOptions(options);
  let batch: CsvParsedRow[] = [];
  let totalRows = 0;
  let batchesProcessed = 0;

  for await (const row of parseCsvStream(source, options)) {
    batch.push(row);
    totalRows++;
    if (batch.length >= batchSize) {
      await onBatch(batch);
      batchesProcessed++;
      batch = [];
    }
  }

  if (batch.length > 0) {
    await onBatch(batch);
    batchesProcessed++;
  }

  return { totalRows, batchesProcessed };
}

export interface TenantCsvImportOptions extends CsvStreamParseOptions {
  /** Tenant dono da importação. Obrigatório: sem tenant, nada é importado. */
  organizationId: string;
  /**
   * Chave de idempotência do job (ex.: hash do arquivo + destino). Obrigatória:
   * retry com a mesma chave gera as mesmas chaves de linha/lote, permitindo ao
   * chamador deduplicar na persistência em vez de duplicar registros.
   */
  idempotencyKey: string;
  /** Cabeçalhos obrigatórios (comparação sem caixa/acentos de borda). */
  requiredHeaders?: string[];
  /**
   * Campos que definem a identidade da linha para dedup intra-arquivo.
   * Padrão: registro inteiro.
   */
  dedupeBy?: string[];
  /**
   * Conjuntos alternativos de identidade: duplicado se QUALQUER conjunto
   * repetir (ex.: [['email'], ['telefone']] pega mesmo contato com email
   * novo mas telefone já visto). Valores vazios não deduplicam.
   */
  dedupeByAnyOf?: string[][];
  /**
   * Chaves de linha já aplicadas em importação anterior (retry/reimportação
   * do mesmo job): linhas cuja rowIdempotencyKey constar aqui são contadas
   * como duplicateExistingRows e NÃO são entregues de novo.
   */
  existingRowIdempotencyKeys?: Iterable<string>;
  /**
   * Prévia (dry-run): valida, deduplica e conta tudo, mas NUNCA chama
   * onBatch — appliedRows fica 0 e o resultado carrega dryRun=true, para a
   * UI mostrar o que aconteceria sem gravar nada.
   */
  dryRun?: boolean;
  /** Cancelamento cooperativo: aborta entre linhas/lotes com progresso exato. */
  signal?: AbortSignal;
  /** Progresso a cada lote processado e ao final (total/aceitas/rejeitadas). */
  onProgress?: (progress: {
    totalRows: number;
    acceptedRows: number;
    rejectedRows: number;
    duplicateRows: number;
  }) => void;
  /**
   * Teto de rejeitados guardados em memória (padrão 10_000). Acima disso,
   * conta em rejectedTruncated em vez de estourar memória com arquivo ruim.
   */
  maxRejectedStored?: number;
  /**
   * De-para de colunas do arquivo para campos do sistema
   * (ex.: { 'Nome Completo': 'nome', 'E-mail': 'email' }), aplicado antes de
   * validação/dedup. Coluna não mapeada mantém o nome original.
   */
  columnMapping?: Record<string, string>;
  /** Validação/higienização de domínio; retorne motivos de rejeição (vazio = aceita). */
  validateRow?: (row: CsvParsedRow) => string[] | Promise<string[]>;
}

export interface TenantCsvImportRow extends CsvParsedRow {
  organizationId: string;
  /** Determinística: sha256(organizationId | idempotencyKey | identidade da linha). */
  rowIdempotencyKey: string;
}

export interface TenantCsvImportBatch {
  organizationId: string;
  batchIndex: number;
  /** Determinística por tenant+job+índice: retry do mesmo job repete a chave. */
  batchIdempotencyKey: string;
  rows: TenantCsvImportRow[];
}

export interface TenantCsvImportBatchAck {
  /** Linhas efetivamente aplicadas pelo chamador neste lote. */
  applied: number;
  /** Linhas que o chamador já tinha (dedup na persistência). */
  skippedDuplicates?: number;
}

export type TenantCsvImportStatus =
  | 'completed'
  | 'completed_with_rejections'
  | 'completed_with_duplicates'
  | 'empty';

export interface TenantCsvImportResult {
  organizationId: string;
  /**
   * Sem falso sucesso: 'completed' só quando houve linha aplicada e nada foi
   * rejeitado/duplicado; arquivo sem linhas de dados é 'empty', nunca sucesso.
   */
  status: TenantCsvImportStatus;
  totalRows: number;
  acceptedRows: number;
  /** Confirmadas pelo ack do chamador (ou = acceptedRows sem ack). */
  appliedRows: number;
  skippedByConsumerRows: number;
  duplicateRows: number;
  duplicateExistingRows: number;
  batchesProcessed: number;
  rejected: CsvRejectedRow[];
  /** Rejeitados contados mas não guardados (acima de maxRejectedStored). */
  rejectedTruncated: number;
  dryRun: boolean;
}

export class TenantCsvImportError extends Error {
  readonly progress: Omit<TenantCsvImportResult, 'rejected'> & { rejected: CsvRejectedRow[] };
  constructor(message: string, progress: TenantCsvImportError['progress'], cause?: unknown) {
    super(message, { cause });
    this.name = 'TenantCsvImportError';
    this.progress = progress;
  }
}

function requireScopeValue(name: string, value: string): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  // biome-ignore lint/suspicious/noControlCharactersInRegex: a classe rejeita de propósito caracteres de controle no escopo do tenant (sanitização de entrada)
  if (!trimmed || trimmed.length > 128 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new CsvImportError(
      'TENANT_SCOPE_REQUIRED',
      `${name} é obrigatório para importação (1-128 caracteres, sem controles).`,
    );
  }
  return trimmed;
}

function sha256(parts: string[]): string {
  return createHash('sha256').update(parts.join('\u001f')).digest('hex');
}

/**
 * Importação CSV com tenant obrigatório, validação por linha com relatório de
 * rejeitados, dedup intra-arquivo e idempotência determinística de linha/lote.
 *
 * Semântica de erro parcial: lotes já entregues a `onBatch` podem já estar
 * persistidos pelo chamador. Se um lote falhar, lança TenantCsvImportError com
 * o progresso exato; o retry do mesmo arquivo com a mesma idempotencyKey
 * reproduz as mesmas chaves, e o chamador deve ignorar lote/linha cuja chave
 * já foi aplicada (nunca duplicar). Nenhuma linha é entregue sem organizationId.
 */
export async function processTenantCsvImport(
  source: Readable | AsyncIterable<Buffer | string>,
  onBatch: (
    batch: TenantCsvImportBatch,
  ) => Promise<TenantCsvImportBatchAck | undefined> | TenantCsvImportBatchAck | undefined,
  options: TenantCsvImportOptions,
): Promise<TenantCsvImportResult> {
  const organizationId = requireScopeValue('organizationId', options.organizationId);
  const idempotencyKey = requireScopeValue('idempotencyKey', options.idempotencyKey);
  const { batchSize } = validateOptions(options);

  const rejected: CsvRejectedRow[] = [];
  let rejectedTruncated = 0;
  const maxRejectedStored = options.maxRejectedStored ?? 10_000;
  if (!Number.isInteger(maxRejectedStored) || maxRejectedStored < 0) {
    throw new CsvImportError('INVALID_OPTION', 'maxRejectedStored deve ser inteiro >= 0.');
  }
  const pushRejected = (row: CsvRejectedRow) => {
    if (rejected.length < maxRejectedStored) rejected.push(row);
    else rejectedTruncated++;
  };
  const seenRowKeys = new Set<string>();
  let totalRows = 0;
  let acceptedRows = 0;
  let duplicateRows = 0;
  let duplicateExistingRows = 0;
  let appliedRows = 0;
  let skippedByConsumerRows = 0;
  let batchesProcessed = 0;
  const existingKeys = new Set(options.existingRowIdempotencyKeys ?? []);
  const seenAnyOfKeys = new Set<string>();
  let batch: TenantCsvImportRow[] = [];

  const status = (): TenantCsvImportStatus =>
    totalRows === 0
      ? 'empty'
      : rejected.length + rejectedTruncated > 0
        ? 'completed_with_rejections'
        : duplicateRows + duplicateExistingRows + skippedByConsumerRows > 0
          ? 'completed_with_duplicates'
          : 'completed';

  const progress = (): TenantCsvImportError['progress'] => ({
    organizationId,
    status: status(),
    totalRows,
    acceptedRows,
    appliedRows,
    skippedByConsumerRows,
    duplicateRows,
    duplicateExistingRows,
    batchesProcessed,
    rejected: [...rejected],
    rejectedTruncated,
    dryRun: options.dryRun ?? false,
  });

  const flush = async () => {
    if (batch.length === 0) return;
    if (options.dryRun) {
      batch = [];
      options.onProgress?.({
        totalRows,
        acceptedRows,
        rejectedRows: rejected.length + rejectedTruncated,
        duplicateRows: duplicateRows + duplicateExistingRows,
      });
      return;
    }
    const batchIndex = batchesProcessed;
    const payload: TenantCsvImportBatch = {
      organizationId,
      batchIndex,
      batchIdempotencyKey: sha256([organizationId, idempotencyKey, 'batch', String(batchIndex)]),
      rows: batch,
    };
    try {
      const ack = await onBatch(payload);
      if (ack) {
        const skipped = ack.skippedDuplicates ?? 0;
        if (
          !Number.isInteger(ack.applied) ||
          !Number.isInteger(skipped) ||
          ack.applied < 0 ||
          skipped < 0 ||
          ack.applied + skipped !== payload.rows.length
        ) {
          throw new CsvImportError(
            'BATCH_ACK_MISMATCH',
            `Ack do lote ${batchIndex} não fecha: applied(${ack.applied}) + skippedDuplicates(${skipped}) != ${payload.rows.length} linhas entregues.`,
          );
        }
        appliedRows += ack.applied;
        skippedByConsumerRows += skipped;
      } else {
        appliedRows += payload.rows.length;
      }
    } catch (cause) {
      throw new TenantCsvImportError(
        `Falha ao aplicar o lote ${batchIndex} da importação do tenant ${organizationId}; ` +
          `${batchesProcessed} lote(s) já entregues. Retry com a mesma idempotencyKey reproduz as chaves para dedup.`,
        progress(),
        cause,
      );
    }
    batchesProcessed++;
    batch = [];
    options.onProgress?.({
      totalRows,
      acceptedRows,
      rejectedRows: rejected.length + rejectedTruncated,
      duplicateRows: duplicateRows + duplicateExistingRows,
    });
  };

  const parseOptions: CsvStreamParseOptions = {
    ...options,
    onHeaders: (headers) => {
      options.onHeaders?.(headers);
      const normalized = new Set(headers.map((h) => h.trim().toLocaleLowerCase('pt-BR')));
      const missing = (options.requiredHeaders ?? []).filter(
        (h) => !normalized.has(h.trim().toLocaleLowerCase('pt-BR')),
      );
      if (missing.length > 0) {
        throw new CsvImportError(
          'MISSING_REQUIRED_HEADERS',
          `Cabeçalhos obrigatórios ausentes: ${missing.join(', ')}.`,
        );
      }
    },
    onRejectedRow: (row) => {
      totalRows++;
      pushRejected(row);
      options.onRejectedRow?.(row);
    },
  };

  for await (const rawRow of parseCsvStream(source, parseOptions)) {
    if (options.signal?.aborted) {
      throw new TenantCsvImportError(
        `Importação cancelada pelo chamador após ${totalRows} linhas (${batchesProcessed} lotes já aplicados).`,
        progress(),
      );
    }
    const row = options.columnMapping
      ? {
          ...rawRow,
          record: Object.fromEntries(
            Object.entries(rawRow.record).map(([header, value]) => [
              options.columnMapping?.[header] ?? header,
              value,
            ]),
          ),
        }
      : rawRow;
    totalRows++;

    const reasons = options.validateRow ? await options.validateRow(row) : [];
    if (reasons.length > 0) {
      pushRejected({
        rowNumber: row.rowNumber,
        lineNumber: row.lineNumber,
        record: row.record,
        reasons,
      });
      continue;
    }

    const identity = options.dedupeBy?.length
      ? options.dedupeBy.map((field) => `${field}=${row.record[field] ?? ''}`).join('\u001e')
      : Object.keys(row.record)
          .sort()
          .map((field) => `${field}=${row.record[field]}`)
          .join('\u001e');
    const rowIdempotencyKey = sha256([organizationId, idempotencyKey, 'row', identity]);
    if (existingKeys.has(rowIdempotencyKey)) {
      duplicateExistingRows++;
      continue;
    }
    const anyOfKeys = (options.dedupeByAnyOf ?? [])
      .map((fields) => {
        const values = fields.map((field) => (row.record[field] ?? '').trim());
        return values.every((value) => value.length > 0)
          ? sha256([organizationId, idempotencyKey, 'anyof', fields.join(','), ...values])
          : null;
      })
      .filter((key): key is string => key !== null);
    if (
      seenRowKeys.has(rowIdempotencyKey) ||
      anyOfKeys.some((key) => seenAnyOfKeys.has(key) || existingKeys.has(key))
    ) {
      duplicateRows++;
      continue;
    }
    seenRowKeys.add(rowIdempotencyKey);
    for (const key of anyOfKeys) seenAnyOfKeys.add(key);

    acceptedRows++;
    batch.push({ ...row, organizationId, rowIdempotencyKey });
    if (batch.length >= batchSize) {
      await flush();
    }
  }
  await flush();

  return {
    organizationId,
    status: status(),
    totalRows,
    acceptedRows,
    appliedRows,
    skippedByConsumerRows,
    duplicateRows,
    duplicateExistingRows,
    batchesProcessed,
    rejected,
    rejectedTruncated,
    dryRun: options.dryRun ?? false,
  };
}

/**
 * Neutraliza injeção de fórmula ao abrir o relatório em planilha: célula
 * iniciada por `= + - @` (ou tab/CR) ganha apóstrofo, conforme OWASP CSV Injection.
 */
export function sanitizeSpreadsheetCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function escapeCsvCell(value: string): string {
  const safe = sanitizeSpreadsheetCell(value);
  return /[";\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/**
 * Relatório de rejeitados em CSV (`;`, Excel PT-BR), sempre carimbado com o
 * tenant dono da importação e com células neutralizadas contra formula
 * injection. O registro original vai em JSON para reprocessamento auditável.
 */
export function buildRejectedRowsCsv(
  rejected: CsvRejectedRow[],
  scope: { organizationId: string; idempotencyKey: string },
): string {
  const organizationId = requireScopeValue('organizationId', scope.organizationId);
  const idempotencyKey = requireScopeValue('idempotencyKey', scope.idempotencyKey);
  const lines = ['organizationId;idempotencyKey;rowNumber;lineNumber;reasons;record'];
  for (const row of rejected) {
    lines.push(
      [
        organizationId,
        idempotencyKey,
        String(row.rowNumber),
        String(row.lineNumber),
        row.reasons.join(' | '),
        row.record
          ? JSON.stringify(
              Object.fromEntries(
                Object.entries(row.record).map(([k, v]) => [k, sanitizeSpreadsheetCell(v)]),
              ),
            )
          : '',
      ]
        .map(escapeCsvCell)
        .join(';'),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Resumo textual da importação sem falso sucesso: nunca diz "concluída com
 * sucesso" quando houve rejeição, duplicado, arquivo vazio ou ack parcial.
 */
export function buildImportSummary(result: TenantCsvImportResult): string {
  const base =
    `tenant=${result.organizationId} total=${result.totalRows} ` +
    `aplicadas=${result.appliedRows} aceitas=${result.acceptedRows} ` +
    `rejeitadas=${result.rejected.length + result.rejectedTruncated} duplicadas=${result.duplicateRows} ` +
    `jaExistentes=${result.duplicateExistingRows} ignoradasPeloConsumidor=${result.skippedByConsumerRows} ` +
    `lotes=${result.batchesProcessed}`;
  if (result.dryRun) {
    return `PRÉVIA (dry-run, nada foi gravado): ${base}.`;
  }
  switch (result.status) {
    case 'completed':
      return `Importação concluída: ${base}.`;
    case 'completed_with_rejections':
      return `Importação concluída COM REJEIÇÕES (ver relatório de rejeitados): ${base}.`;
    case 'completed_with_duplicates':
      return `Importação concluída com duplicados ignorados: ${base}.`;
    case 'empty':
      return `Importação vazia: nenhuma linha de dados foi importada. ${base}.`;
  }
}
