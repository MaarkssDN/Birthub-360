/**
 * Minimização de PII no EnrichmentLog.rawData (LGPD): o payload bruto do provider
 * (BrasilAPI/Apollo/Hunter) contém QSA com nomes, e-mails e telefones de pessoas.
 * O log de auditoria precisa provar O QUE foi consultado e o resultado, não guardar
 * cópia integral de dado pessoal em JSON puro. Chaves sensíveis viram contagem/
 * máscara; escalares cadastrais da empresa (razão social, CNAE, cidade) permanecem.
 */
const SENSITIVE_KEY =
  /^(qsa|socios?|nome_socio|emails?|phones?|telefones?|whatsapp|celular|contacts?|decisores|people|person|name|nome|linkedin(_url)?|cpf|rg)$/i;

function redactValue(key: string, value: unknown, depth: number): unknown {
  if (SENSITIVE_KEY.test(key)) {
    if (Array.isArray(value)) return { redacted: true, count: value.length };
    if (value == null) return value;
    return { redacted: true };
  }
  if (depth > 6) return { redacted: true, reason: 'depth' };
  if (Array.isArray(value)) return value.map((item) => redactValue('', item, depth + 1));
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(k, v, depth + 1);
    }
    return out;
  }
  return value;
}

export function redactEnrichmentRawData<T>(rawData: T): T {
  if (rawData == null) return rawData;
  return redactValue('', rawData, 0) as T;
}
