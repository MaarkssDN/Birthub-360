// Export CSV local dos eventos de auditoria de chaves já carregados na tela.
// Só os campos whitelist exibidos ao ADMIN — sem segredo, hash, IP ou PII.

import type { ApiKeyAuditEvent } from './apiKeys.api.js';
import { buildCsv, datedCsvFilename } from './csv.js';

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

export function buildAuditCsv(events: ApiKeyAuditEvent[]): string {
  return buildCsv(
    HEADER,
    events.map((event) => [
      event.timestamp,
      event.action,
      event.apiKeyId ?? '',
      event.keyName ?? '',
      event.reason ?? '',
      event.scope ?? '',
      event.route ?? '',
      event.status === null ? '' : String(event.status),
    ]),
  );
}

export function auditCsvFilename(now: Date): string {
  return datedCsvFilename('auditoria-chaves-api', now);
}
