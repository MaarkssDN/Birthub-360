/**
 * Painel de importação CSV nativa — etapa 1 Lead + Contato (Agente 28 — Milo).
 * O arquivo é lido, mapeado e pré-validado no navegador (LGPD: a planilha
 * não sobe crua); só o lote mapeado vai ao servidor, que revalida tudo.
 */
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../../contexts/AuthContext.js';
import { api } from '../../../../lib/api.js';
import { decodeCsvBytes, parseCsvText, type ParsedCsvTable } from '../csv.core.js';
import {
  CSV_IMPORT_FIELDS,
  CSV_IMPORT_MAX_FILE_BYTES,
  CSV_IMPORT_MAX_ROWS,
  type CsvDuplicatePolicy,
  type CsvImportFieldKey,
  type CsvImportRowInput,
  type CsvImportTarget,
  previewCsvImportRows,
  sanitizeReportCell,
  suggestColumnMapping,
} from '../csvImport.contract.js';
import type { CsvImportBatchResult } from '../csvImport.service.js';

interface HistoryItem {
  batchId: string;
  actorId: string | null;
  timestamp: string;
  counts: Record<string, number>;
  target: string;
  reverted: boolean;
}

const WRITE_ROLES = ['ADMIN', 'GESTOR', 'CLOSER', 'SDR'];

function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function CsvImportPanel() {
  const { currentUser } = useAuth();
  const role = currentUser?.role ?? '';
  const canImport = WRITE_ROLES.includes(role);
  const canUpdateDuplicates = role === 'ADMIN' || role === 'GESTOR';

  const [table, setTable] = useState<ParsedCsvTable | null>(null);
  const [fileName, setFileName] = useState('');
  const [mapping, setMapping] = useState<Partial<Record<CsvImportFieldKey, number>>>({});
  const [target, setTarget] = useState<CsvImportTarget>('lead');
  const [policy, setPolicy] = useState<CsvDuplicatePolicy>('ignore');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportBatchResult | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);

  const loadHistory = useCallback(async () => {
    try {
      setHistory(await api.get<HistoryItem[]>('/api/import/csv/history?limit=10'));
    } catch {
      // Histórico é complementar; falha aqui não bloqueia a importação.
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const mappedRows: CsvImportRowInput[] = useMemo(() => {
    if (!table) return [];
    return table.rows.map((cells) => {
      const row: CsvImportRowInput = {};
      for (const field of CSV_IMPORT_FIELDS) {
        const idx = mapping[field.key];
        if (idx !== undefined) row[field.key] = cells[idx] ?? '';
      }
      return row;
    });
  }, [table, mapping]);

  const preview = useMemo(
    () => (mappedRows.length ? previewCsvImportRows(mappedRows) : null),
    [mappedRows],
  );

  const missingRequired = CSV_IMPORT_FIELDS.filter(
    (f) => f.required && mapping[f.key] === undefined,
  );

  async function handleFile(file: File): Promise<void> {
    setError(null);
    setResult(null);
    if (!/\.csv$/i.test(file.name)) {
      setError('Formato aceito nesta etapa: CSV. XLSX entra na 2ª etapa; XLS legado está adiado.');
      return;
    }
    if (file.size > CSV_IMPORT_MAX_FILE_BYTES) {
      setError('Arquivo acima do limite de 10 MB. Divida a planilha em lotes menores.');
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const parsed = parseCsvText(decodeCsvBytes(bytes));
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      setError('Não encontrei cabeçalho e linhas de dados neste CSV.');
      return;
    }
    if (parsed.rows.length > CSV_IMPORT_MAX_ROWS) {
      setError(`Lote acima do limite de ${CSV_IMPORT_MAX_ROWS} linhas. Divida a planilha.`);
      return;
    }
    setTable(parsed);
    setFileName(file.name);
    setMapping(suggestColumnMapping(parsed.headers));
  }

  async function handleImport(): Promise<void> {
    if (!preview || missingRequired.length > 0) return;
    setBusy(true);
    setError(null);
    try {
      const batchId = crypto.randomUUID();
      const data = await api.post<CsvImportBatchResult>(
        '/api/import/csv',
        {
          batchId,
          target,
          duplicatePolicy: policy,
          rows: mappedRows,
        },
        { timeoutMs: 180_000 },
      );
      setResult(data);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao importar. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevert(batchId: string): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/api/import/csv/${batchId}/revert`, {});
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao reverter o lote.');
    } finally {
      setBusy(false);
    }
  }

  function downloadTemplate(): void {
    const header = CSV_IMPORT_FIELDS.map((f) => f.label).join(';');
    downloadText('modelo-importacao.csv', `\uFEFF${header}\n`);
  }

  function downloadErrorReport(): void {
    if (!result) return;
    const lines = ['linha;status;mensagem'];
    for (const r of result.results) {
      lines.push([r.rowNumber, r.status, r.message ?? ''].map(sanitizeReportCell).join(';'));
    }
    for (const e of result.errors) {
      lines.push([e.rowNumber, 'erro_validacao', e.message].map(sanitizeReportCell).join(';'));
    }
    downloadText(`relatorio-importacao-${result.batchId}.csv`, `\uFEFF${lines.join('\n')}\n`);
  }

  const selectClass =
    'rounded-lg border border-border bg-surface px-2 py-1.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

  return (
    <section aria-label="Importação de planilha CSV" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-semibold text-ink">
            <FileSpreadsheet className="h-5 w-5" aria-hidden /> Importação de planilha (CSV)
          </h3>
          <p className="mt-1 max-w-2xl text-sm text-ink-2">
            Leads e contatos a partir de CSV, com mapeamento de colunas e prévia antes de gravar. O
            arquivo é lido no seu navegador — só o lote mapeado é enviado. XLSX entra na 2ª etapa.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadTemplate}
          className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm text-ink hover:bg-surface-interactive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Download className="h-4 w-4" aria-hidden /> Modelo CSV
        </button>
      </div>

      {!canImport && (
        <p className="rounded-lg border border-border bg-surface p-3 text-sm text-ink-2">
          Seu perfil pode acompanhar o histórico e os relatórios, mas não importar planilhas.
        </p>
      )}

      {canImport && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm text-ink">
              <span className="mb-1 block font-medium">Arquivo CSV</span>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Selecionar arquivo CSV"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                }}
                className="text-sm text-ink-2 file:mr-3 file:rounded-lg file:border file:border-border file:bg-surface file:px-3 file:py-1.5 file:text-sm file:text-ink"
              />
            </label>
            <label className="text-sm text-ink">
              <span className="mb-1 block font-medium">Destino</span>
              <select
                value={target}
                onChange={(e) => setTarget(e.target.value as CsvImportTarget)}
                className={selectClass}
              >
                <option value="lead">Leads (cria contato + empresa + lead)</option>
                <option value="contact">Contatos (cria contato + empresa)</option>
              </select>
            </label>
            <label className="text-sm text-ink">
              <span className="mb-1 block font-medium">Duplicados</span>
              <select
                value={policy}
                onChange={(e) => setPolicy(e.target.value as CsvDuplicatePolicy)}
                className={selectClass}
              >
                <option value="ignore">Ignorar e relatar (padrão)</option>
                {canUpdateDuplicates && <option value="update">Atualizar existente</option>}
                <option value="manual_review">Enviar para revisão manual</option>
              </select>
            </label>
          </div>

          {table && (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                {fileName}: {table.rows.length} linhas, delimitador{' '}
                <code>{table.delimiter === '\t' ? 'TAB' : table.delimiter}</code>. Confira o
                mapeamento:
              </p>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {CSV_IMPORT_FIELDS.map((field) => (
                  <label key={field.key} className="text-sm text-ink">
                    <span className="mb-1 block font-medium">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </span>
                    <select
                      aria-label={`Coluna para ${field.label}`}
                      value={mapping[field.key] ?? ''}
                      onChange={(e) =>
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value === '' ? undefined : Number(e.target.value),
                        }))
                      }
                      className={`${selectClass} w-full`}
                    >
                      <option value="">— não importar —</option>
                      {table.headers.map((header, idx) => (
                        <option key={`${header}-${idx}`} value={idx}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>

              {missingRequired.length > 0 && (
                <p
                  role="alert"
                  className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-300"
                >
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                  Mapeie os campos obrigatórios: {missingRequired.map((f) => f.label).join(', ')}.
                </p>
              )}

              {preview && (
                <div className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
                  <p>
                    Prévia: <strong>{preview.validRows.length}</strong> linhas válidas,{' '}
                    <strong>{preview.errors.length}</strong> erros de validação,{' '}
                    <strong>{preview.duplicateRowNumbers.length}</strong> duplicadas dentro do lote.
                  </p>
                  {preview.errors.length > 0 && (
                    <ul className="mt-2 max-h-32 list-disc overflow-auto pl-5 text-ink-2">
                      {preview.errors.slice(0, 20).map((e, i) => (
                        <li key={`${e.rowNumber}-${i}`}>
                          Linha {e.rowNumber}: {e.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 overflow-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead>
                        <tr>
                          <th className="px-2 py-1">Nome</th>
                          <th className="px-2 py-1">Empresa</th>
                          <th className="px-2 py-1">E-mail</th>
                          <th className="px-2 py-1">Telefone</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.validRows.slice(0, 5).map((row) => (
                          <tr key={row.rowNumber} className="border-t border-border">
                            <td className="px-2 py-1">{row.name}</td>
                            <td className="px-2 py-1">{row.companyName}</td>
                            <td className="px-2 py-1">{row.email ?? '—'}</td>
                            <td className="px-2 py-1">{row.phone ?? row.whatsapp ?? '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={
                  busy || !preview || missingRequired.length > 0 || preview.validRows.length === 0
                }
                onClick={() => void handleImport()}
                className="flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Confirmar importação
              </button>
            </div>
          )}
        </>
      )}

      {error && (
        <p role="alert" className="flex items-center gap-2 text-sm text-red-700 dark:text-red-300">
          <AlertTriangle className="h-4 w-4" aria-hidden /> {error}
        </p>
      )}

      {result && (
        <div className="rounded-lg border border-border bg-surface p-3 text-sm text-ink">
          <p className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="h-4 w-4" aria-hidden /> Lote {result.batchId.slice(0, 8)}…:{' '}
            {result.created} criados, {result.updated} atualizados, {result.ignoredDuplicates}{' '}
            duplicados ignorados, {result.manualReview} para revisão manual, {result.errors.length}{' '}
            erros.
          </p>
          <button
            type="button"
            onClick={downloadErrorReport}
            className="mt-2 flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-surface-interactive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Download className="h-4 w-4" aria-hidden /> Baixar relatório por linha
          </button>
        </div>
      )}

      {history.length > 0 && (
        <div>
          <h4 className="text-sm font-semibold text-ink">Histórico de importações</h4>
          <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
            {history.map((item) => (
              <li
                key={item.batchId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
              >
                <span>
                  {new Date(item.timestamp).toLocaleString('pt-BR')} ·{' '}
                  {item.target === 'lead' ? 'Leads' : 'Contatos'} · {item.counts.created ?? 0}{' '}
                  criados, {item.counts.updated ?? 0} atualizados,{' '}
                  {item.counts.ignoredDuplicates ?? 0} ignorados
                  {item.reverted ? ' · revertido' : ''}
                </span>
                {canImport && !item.reverted && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleRevert(item.batchId)}
                    className="flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs text-ink hover:bg-surface-interactive disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Undo2 className="h-3.5 w-3.5" aria-hidden /> Reverter lote
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
