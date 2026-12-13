// Export CSV local dos eventos de auditoria de chaves já carregados na tela.
// Só os campos whitelist exibidos ao ADMIN — sem segredo, hash, IP ou PII.
// Delimitador `;` + BOM UTF-8: mesmo padrão de compatibilidade com Excel
// PT-BR usado nos demais exports CSV da casa.

import type { ApiKeyAuditEvent } from './apiKeys.api.js';

const HEADER = [
  'data_iso',
  'acao',
  'chave_id',
  'chave_nome',
  'motivo',
  'escopo',
  'rota',
  'status',
] as const;

function csvCell(value: string): string {
  // Anti-fórmula: célula começando (após espaços/tabs) com = + - @ vira texto
  // com apóstrofo, para planilha não executar como fórmula.
  const safe = /^[\s\t]*[=+\-@]/.test(value) ? `'${value}` : value;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildAuditCsv(events: ApiKeyAuditEvent[]): string {
  const lines = [HEADER.join(';')];
  for (const event of events) {
    lines.push(
      [
        event.timestamp,
        event.action,
        event.apiKeyId ?? '',
        event.keyName ?? '',
        event.reason ?? '',
        event.scope ?? '',
        event.route ?? '',
        event.status === null ? '' : String(event.status),
      ]
        .map(csvCell)
        .join(';'),
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function auditCsvFilename(now: Date): string {
  const date = now.toISOString().slice(0, 10);
  return `auditoria-chaves-api-${date}.csv`;
}
