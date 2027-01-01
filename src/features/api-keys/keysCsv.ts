// Export CSV local das chaves visíveis na lista (busca/filtro/ordenação
// vigentes). Só metadados exibidos ao ADMIN — NUNCA segredo ou hash: a
// lista nem carrega esses campos. O estado derivado vem do painel, que é
// dono da semântica (revogada/legada/expirada/expirando/sem uso/ativa).

import type { ApiKeyListItem } from './apiKeys.api.js';
import { buildCsv, datedCsvFilename } from './csv.js';

const HEADER = [
  'id',
  'nome',
  'escopos',
  'estado',
  'criada_iso',
  'expira_iso',
  'ultimo_uso_iso',
  'revogada_iso',
] as const;

export function buildKeysCsv(
  keys: ApiKeyListItem[],
  stateOf: (key: ApiKeyListItem) => string,
): string {
  return buildCsv(
    HEADER,
    keys.map((key) => [
      key.id,
      key.name,
      key.scopes.join(' '),
      stateOf(key),
      key.createdAt,
      key.expiresAt ?? '',
      key.lastUsedAt ?? '',
      key.revokedAt ?? '',
    ]),
  );
}

export function keysCsvFilename(now: Date): string {
  return datedCsvFilename('chaves-api', now);
}
