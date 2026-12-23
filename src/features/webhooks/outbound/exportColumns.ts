/**
 * Plano de colunas da exportação (Lia 29, despacho direto 16/12 12:57).
 *
 * Coluna pedida pelo cliente não pode virar exfiltração: campo fora do
 * catálogo permitido ou sensível sem permissão explícita é recusado inteiro
 * (não removido em silêncio, que geraria arquivo diferente do pedido sem
 * aviso). Sem pedido, exporta só o conjunto padrão não sensível.
 */

export interface ExportColumnSpec {
  key: string;
  sensitive?: boolean;
  defaultIncluded?: boolean;
}

const COLUMN_KEY = /^[a-z][a-zA-Z0-9_]*$/;

export function planExportColumns(input: {
  catalog: readonly ExportColumnSpec[];
  requested?: readonly string[];
  canExportSensitive?: boolean;
}): string[] {
  const catalog = new Map<string, ExportColumnSpec>();
  for (const spec of input.catalog ?? []) {
    if (!spec || !COLUMN_KEY.test(spec.key ?? '')) {
      throw new Error(`Invalid export column in catalog: ${String(spec?.key)}`);
    }
    if (catalog.has(spec.key)) throw new Error(`Duplicate export column in catalog: ${spec.key}`);
    catalog.set(spec.key, spec);
  }
  if (catalog.size === 0) throw new Error('Export column catalog is empty');

  const requested = input.requested?.filter((key) => typeof key === 'string' && key.trim() !== '');
  const keys =
    requested && requested.length > 0
      ? [...new Set(requested)]
      : [...catalog.values()]
          .filter((spec) => spec.defaultIncluded && !spec.sensitive)
          .map((s) => s.key);

  if (keys.length === 0) throw new Error('Export would have no columns');
  for (const key of keys) {
    const spec = catalog.get(key);
    if (!spec) throw new Error(`Export column not allowed: ${key}`);
    if (spec.sensitive && !input.canExportSensitive) {
      throw new Error(`Export column requires sensitive-data permission: ${key}`);
    }
  }
  return keys;
}
