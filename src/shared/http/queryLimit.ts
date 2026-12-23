/**
 * CRM-010: `GET /api/leads`, `/api/contacts` e `/api/companies` aceitavam (e cada um limitava) o
 * `limit` de paginação de forma ad hoc e duplicada — mesmo tendo hoje convergido para o mesmo
 * valor (`Math.min(parseInt(...) || 50, 200)` repetido em `LeadController`, `ContactController` e
 * `CompanyController`), a duplicação por si só é a classe de bug: nada garante que os três
 * continuem em sincronia na próxima mudança. Este helper centraliza o cap para que os três
 * call sites fiquem literalmente idênticos.
 *
 * Evidência: docs/audits/repository-debt-audit/agents/CRM.md (CRM-010).
 */
export const MAX_QUERY_LIMIT = 200;
export const DEFAULT_QUERY_LIMIT = 50;

/**
 * FIX-LEADS-48: cópia de PDF/planilha/página traz page/limit em largura
 * total ou com zero-width (`?page=２&limit=２５`) — `parseInt` cru devolvia
 * NaN e a listagem caía no padrão em silêncio (página 1, limite 50),
 * mostrando a página errada. NFKC dobra fullwidth/NBSP para ASCII e
 * zero-width/BOM/hífen suave saem antes do parse; só-invisível vira vazio
 * e segue o caminho de ausente/não numérico (padrão).
 */
function parseCopyInt(raw: unknown): number {
  if (typeof raw !== 'string') return NaN;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned === '' ? NaN : parseInt(cleaned, 10);
}

/**
 * Interpreta o `limit` de uma query string HTTP (`req.query.limit`, tipicamente
 * `string | string[] | undefined` no Express) e devolve sempre um inteiro positivo, nunca maior
 * que `MAX_QUERY_LIMIT` — protege contra custo de query irrestrito (ex.: `?limit=999999`) e
 * contra valores inválidos/ausentes, que caem no padrão `DEFAULT_QUERY_LIMIT`.
 */
export function clampQueryLimit(
  rawLimit: unknown,
  defaultLimit: number = DEFAULT_QUERY_LIMIT,
): number {
  const parsed = parseCopyInt(rawLimit);
  const withDefault = Number.isFinite(parsed) && parsed > 0 ? parsed : defaultLimit;
  return Math.min(withDefault, MAX_QUERY_LIMIT);
}

/** Teto de página: `skip = (page - 1) * limit` precisa caber no inteiro do Prisma/Postgres. */
const MAX_QUERY_PAGE = 100_000;

/** Saneia `?page=`: ausente, não numérico, ≤ 0 (ex.: `-656`) ou gigante → página válida (1..teto). */
export function clampQueryPage(rawPage: unknown): number {
  const parsed = parseCopyInt(rawPage);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(parsed, MAX_QUERY_PAGE);
}
