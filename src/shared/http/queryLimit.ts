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

/** Teto de página: `skip = (page - 1) * limit` precisa caber no inteiro do Prisma/Postgres. */
const MAX_QUERY_PAGE = 100_000;
/** Teto de offset pelo mesmo motivo do teto de página. */
export const MAX_QUERY_OFFSET = 100_000;

/**
 * Inteiro decimal estrito de query/uso interno, fundindo duas frentes:
 * - FIX-LEADS-48: cópia de PDF/planilha/página traz page/limit em largura
 *   total ou com zero-width (`?page=２&limit=２５`) — NFKC dobra fullwidth/NBSP
 *   para ASCII e zero-width/BOM/hífen suave saem antes do parse.
 * - Backend/contratos (Ciro 20): `parseInt` aceitava prefixos (`"10abc"` → 10,
 *   `"1.5"` → 1, `"1e3"` → 1) e transformava entrada inválida em paginação
 *   silenciosamente diferente da pedida. Depois da limpeza de cópia, só
 *   dígitos ASCII (string) ou inteiro seguro (number, chamadores internos)
 *   são aceitos; sinal, fração, notação científica e array/objeto são
 *   inválidos. Sequências longas de dígitos devolvem um valor acima de
 *   qualquer teto sem passar por float impreciso — o clamp decide o final.
 */
function parseStrictNonNegativeInteger(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 0 ? raw : undefined;
  }
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  if (!/^[0-9]+$/.test(cleaned)) return undefined;
  const significant = cleaned.replace(/^0+/, '');
  if (significant === '') return 0;
  if (significant.length > 15) return Number.MAX_SAFE_INTEGER;
  return Number(significant);
}

export interface QueryLimitOptions {
  defaultLimit?: number;
  maxLimit?: number;
}

/**
 * Interpreta o `limit` de uma query string HTTP (`req.query.limit`, tipicamente
 * `string | string[] | undefined` no Express) e devolve sempre um inteiro positivo, nunca maior
 * que o teto — protege contra custo de query irrestrito (ex.: `?limit=999999`) e
 * contra valores inválidos/ausentes, que caem no padrão. O segundo argumento
 * aceita o `defaultLimit` posicional histórico ou `{ defaultLimit, maxLimit }`
 * para rotas com teto próprio.
 */
export function clampQueryLimit(
  rawLimit: unknown,
  options: number | QueryLimitOptions = {},
): number {
  const opts: QueryLimitOptions = typeof options === 'number' ? { defaultLimit: options } : options;
  const maxLimit = opts.maxLimit ?? MAX_QUERY_LIMIT;
  const defaultLimit = Math.min(opts.defaultLimit ?? DEFAULT_QUERY_LIMIT, maxLimit);
  const parsed = parseStrictNonNegativeInteger(rawLimit);
  if (parsed === undefined || parsed === 0) return defaultLimit;
  return Math.min(parsed, maxLimit);
}

/** Saneia `?page=`: ausente, não inteiro estrito, 0 ou gigante → página válida (1..teto). */
export function clampQueryPage(rawPage: unknown): number {
  const parsed = parseStrictNonNegativeInteger(rawPage);
  if (parsed === undefined || parsed < 1) return 1;
  return Math.min(parsed, MAX_QUERY_PAGE);
}

/** Saneia `?offset=`: ausente ou não inteiro estrito → 0; gigante → teto. */
export function clampQueryOffset(rawOffset: unknown): number {
  const parsed = parseStrictNonNegativeInteger(rawOffset);
  if (parsed === undefined) return 0;
  return Math.min(parsed, MAX_QUERY_OFFSET);
}
