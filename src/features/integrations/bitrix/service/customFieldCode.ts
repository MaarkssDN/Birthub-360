/**
 * Código de campo customizado do Bitrix24 (`UF_CRM_*`) usado como CHAVE de filtro em
 * `crm.lead.list` / `crm.deal.list`. Vem da query string, então só entra num objeto de filtro se
 * tiver a forma estrita abaixo — isso também exclui `__proto__`, `constructor` e `prototype`
 * (property injection / prototype pollution).
 */
const CUSTOM_FIELD_CODE = /^UF_CRM_[A-Z0-9_]{1,64}$/;

/** Devolve o código normalizado (maiúsculas) ou null se não tiver a forma `UF_CRM_*` estrita. */
export function normalizeCustomFieldCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toUpperCase();
  return CUSTOM_FIELD_CODE.test(code) ? code : null;
}
