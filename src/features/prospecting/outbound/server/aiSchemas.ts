// IA & Guardrails (CPI follow-up) — "SAÍDA ESTRUTURADA: Usar schema
// validation. Tratar JSON inválido." Todo provedor de IA usado em
// server/ai.ts é instruído a responder em JSON, mas nenhum deles garante a
// forma da resposta - um LLM pode devolver JSON sintaticamente inválido, ou
// um objeto com o formato errado (chave ausente, tipo errado, array onde
// esperávamos string). Este módulo garante que nenhuma dessas falhas vaze
// como dado real para o usuário: JSON inválido ou fora do formato esperado
// nunca é usado como está - ou é descartado campo a campo (com o texto
// determinístico de fallback no lugar), ou o motor inteiro é tratado como
// indisponível (mesma via de fallback que uma falha de rede já usa).

// Forma "achatada" (não uma union discriminada) de propósito: este tsconfig
// não liga `strict`/`strictNullChecks`, e sem eles o TypeScript não estreita
// (narrow) de forma confiável uma union discriminada por `ok: true/false`
// após um `if (!x.ok)` - `value`/`error` ficariam inacessíveis mesmo dentro
// do branch correto. Manter os dois campos sempre presentes (um deles `null`)
// evita depender desse narrowing.
export interface JsonParseResult {
  ok: boolean;
  value: unknown;
  error: string | null;
}

/**
 * `JSON.parse` que nunca lança - converte uma resposta de LLM sintaticamente
 * inválida em um resultado tipado que o chamador trata explicitamente, em vez
 * de deixar a exceção subir e potencialmente derrubar a rota.
 */
export function safeParseJson(text: string): JsonParseResult {
  try {
    return { ok: true, value: JSON.parse(text), error: null };
  } catch (err: any) {
    // Artefato de cópia na saída da IA: invisível (zero-width/BOM/hífen suave)
    // entre tokens ou estrutura JSON fullwidth (｛＂：｝) reprova o parse e a
    // geração inteira caía no fallback. Tenta de novo sem o invisível e, só
    // quando a estrutura vem fullwidth, com NFKC — JSON normal com valor
    // fullwidth legítimo não é dobrado (o primeiro parse já o aceita).
    const withoutInvisible = cleanInvisible(text);
    const retry = /[｛｝［］＂：，]/.test(withoutInvisible)
      ? withoutInvisible.normalize('NFKC')
      : withoutInvisible;
    if (retry !== text) {
      try {
        return { ok: true, value: JSON.parse(retry), error: null };
      } catch {
        // Inválido real segue inválido, sem inventar objeto.
      }
    }
    return { ok: false, value: null, error: err?.message || 'JSON inválido' };
  }
}

// Zero-width/BOM/hífen suave: `trim()` não os remove, então texto só-invisível
// passava como campo válido e chave com invisível não casava o campo limpo.
function cleanInvisible(value: string): string {
  return value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '');
}

// Chave de objeto em variante (fullwidth/invisível) casa a forma limpa.
function cleanCopyKey(key: string): string {
  return cleanInvisible(key).normalize('NFKC').trim();
}

// Valor por chave limpa; a ocorrência já na forma limpa vence a variante.
function valueByCleanKey(obj: Record<string, unknown>, field: string): unknown {
  if (field in obj) return obj[field];
  for (const [key, value] of Object.entries(obj)) {
    if (cleanCopyKey(key) === field) return value;
  }
  return undefined;
}

function hasCleanKey(obj: Record<string, unknown>, field: string): boolean {
  return Object.keys(obj).some((key) => cleanCopyKey(key) === field);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && cleanInvisible(value).trim().length > 0;
}

// Chaves de texto livre que os prompts de copy pedem ao LLM. Mantido em sync
// manual com OutreachCopies (src/types.ts) - um campo aqui que não exista lá
// simplesmente não é usado por formatParsedCopies, e um campo de
// OutreachCopies fora daqui nunca é populado por resposta de IA (só por
// fallback determinístico).
export const COPIES_STRING_FIELDS = [
  'cold_call',
  'cold_email',
  'whatsapp',
  'linkedin',
  'followup_strategy',
  'objection_matrix',
  'qualification_matrix',
  'ice_breaker',
  'approach_prompt',
] as const;

export type CopiesStringField = (typeof COPIES_STRING_FIELDS)[number];

export interface CopiesShapeValidation {
  // true só quando o valor é um objeto e TODO campo presente nele é uma
  // string não vazia - isto é, nada de errado foi encontrado (campos
  // simplesmente ausentes não contam como erro; a IA não é obrigada a
  // preencher todos os campos, o fallback determinístico cobre o resto).
  valid: boolean;
  // Só os campos que passaram na validação de tipo - nunca um valor bruto
  // não checado. É isto que o chamador deve usar.
  validFields: Partial<Record<CopiesStringField, string>>;
  // Nome dos campos presentes na resposta mas com tipo/forma errada
  // (ex: veio um objeto ou número em vez de string) - descartados, nunca
  // coagidos para string.
  invalidFields: string[];
}

/**
 * Valida a forma de uma resposta de "copies" (cold_call/cold_email/...) vinda
 * de um LLM. Nunca lança - uma resposta com root que não é objeto (ex: array,
 * string solta, null) devolve `valid: false` e `validFields: {}`, deixando o
 * chamador cair no fallback determinístico inteiro.
 */
export function validateCopiesShape(parsed: unknown): CopiesShapeValidation {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { valid: false, validFields: {}, invalidFields: ['<root>'] };
  }

  const obj = parsed as Record<string, unknown>;
  const validFields: Partial<Record<CopiesStringField, string>> = {};
  const invalidFields: string[] = [];

  for (const field of COPIES_STRING_FIELDS) {
    if (!hasCleanKey(obj, field)) continue;
    const value = valueByCleanKey(obj, field);
    if (isNonEmptyString(value)) {
      validFields[field] = cleanInvisible(value);
    } else {
      invalidFields.push(field);
    }
  }

  return { valid: invalidFields.length === 0, validFields, invalidFields };
}

export interface NewsItemShapeResult {
  validItems: Array<{
    title: string;
    source: string;
    date: string;
    snippet: string;
    url?: string;
    relevance: string;
  }>;
  droppedCount: number;
}

/**
 * Cada item de `recent_news` precisa ter pelo menos title/source como string
 * não vazia para ser aceito como notícia real - um item malformado é
 * descartado individualmente (nunca derruba o dossiê inteiro por causa de um
 * item ruim, nem é passado adiante coagido).
 */
export function sanitizeNewsItems(value: unknown): NewsItemShapeResult {
  if (!Array.isArray(value)) {
    return { validItems: [], droppedCount: 0 };
  }
  const validItems: NewsItemShapeResult['validItems'] = [];
  const seen = new Set<string>();
  let droppedCount = 0;
  for (const item of value) {
    // Chaves internas em variante (ｔｉｔｌｅ/ｓｏｕｒｃｅ/…) casam a forma
    // limpa, como as chaves de topo; a ocorrência limpa vence a variante.
    const obj =
      typeof item === 'object' && item !== null && !Array.isArray(item)
        ? (item as Record<string, unknown>)
        : null;
    const rawTitle = obj ? valueByCleanKey(obj, 'title') : undefined;
    const rawSource = obj ? valueByCleanKey(obj, 'source') : undefined;
    if (obj && isNonEmptyString(rawTitle) && isNonEmptyString(rawSource)) {
      const title = cleanInvisible(rawTitle);
      const source = cleanInvisible(rawSource);
      // Mesma notícia nas duas grafias (limpa × variante) conta uma vez.
      const dedupeKey = `${title.normalize('NFKC').toLowerCase()}|${source
        .normalize('NFKC')
        .toLowerCase()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const rawDate = valueByCleanKey(obj, 'date');
      const rawSnippet = valueByCleanKey(obj, 'snippet');
      const rawUrl = valueByCleanKey(obj, 'url');
      const rawRelevance = valueByCleanKey(obj, 'relevance');
      validItems.push({
        title,
        source,
        date: isNonEmptyString(rawDate) ? cleanInvisible(rawDate) : '',
        snippet: isNonEmptyString(rawSnippet) ? cleanInvisible(rawSnippet) : '',
        url: isNonEmptyString(rawUrl) ? cleanInvisible(rawUrl).normalize('NFKC').trim() : undefined,
        relevance: isNonEmptyString(rawRelevance) ? cleanInvisible(rawRelevance) : '',
      });
    } else {
      droppedCount++;
    }
  }
  return { validItems, droppedCount };
}

export interface EnrichmentShapeValidation {
  valid: boolean;
  newsDossier: {
    company_overview: string;
    recent_news: NewsItemShapeResult['validItems'];
    decision_maker_insights: string;
    commercial_hooks: string[];
  } | null;
  copies: CopiesShapeValidation | null;
  errors: string[];
}

/**
 * Valida a forma completa da resposta de `enrichLeadWithPublicNewsAndScripts`
 * (news_dossier + copies). `valid: false` significa "esta resposta não tem a
 * estrutura mínima para ser usada" - o chamador trata isso como falha do
 * motor (mesmo caminho de fallback de uma falha de rede), nunca grava dado
 * parcialmente inválido como se fosse o dossiê real.
 */
export function validateEnrichmentShape(parsed: unknown): EnrichmentShapeValidation {
  const errors: string[] = [];

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      valid: false,
      newsDossier: null,
      copies: null,
      errors: ['resposta não é um objeto JSON'],
    };
  }

  const obj = parsed as Record<string, unknown>;
  const rawDossier = valueByCleanKey(obj, 'news_dossier');
  const rawCopies = valueByCleanKey(obj, 'copies');

  if (typeof rawDossier !== 'object' || rawDossier === null || Array.isArray(rawDossier)) {
    errors.push('news_dossier ausente ou não é objeto');
  }
  if (typeof rawCopies !== 'object' || rawCopies === null || Array.isArray(rawCopies)) {
    errors.push('copies ausente ou não é objeto');
  }

  if (errors.length > 0) {
    return { valid: false, newsDossier: null, copies: null, errors };
  }

  const dossierObj = rawDossier as Record<string, unknown>;
  const { validItems, droppedCount } = sanitizeNewsItems(
    valueByCleanKey(dossierObj, 'recent_news'),
  );
  if (droppedCount > 0) {
    errors.push(
      `news_dossier.recent_news continha ${droppedCount} item(ns) malformado(s), descartado(s)`,
    );
  }

  const rawHooks = valueByCleanKey(dossierObj, 'commercial_hooks');
  const commercialHooks: string[] = [];
  if (Array.isArray(rawHooks)) {
    const seenHooks = new Set<string>();
    for (const hook of rawHooks.filter(isNonEmptyString)) {
      const cleaned = cleanInvisible(hook);
      const dedupeKey = cleaned.normalize('NFKC').toLowerCase();
      if (seenHooks.has(dedupeKey)) continue;
      seenHooks.add(dedupeKey);
      commercialHooks.push(cleaned);
    }
  }
  if (Array.isArray(rawHooks) && commercialHooks.length !== rawHooks.length) {
    errors.push(
      'news_dossier.commercial_hooks continha item(ns) não-string, só-invisível ou duplicado(s), descartado(s)',
    );
  }

  const copiesValidation = validateCopiesShape(rawCopies);
  if (!copiesValidation.valid) {
    errors.push(
      `copies com campo(s) de forma inválida: ${copiesValidation.invalidFields.join(', ')}`,
    );
  }

  return {
    valid: true,
    newsDossier: {
      company_overview: isNonEmptyString(valueByCleanKey(dossierObj, 'company_overview'))
        ? cleanInvisible(valueByCleanKey(dossierObj, 'company_overview') as string)
        : '',
      recent_news: validItems,
      decision_maker_insights: isNonEmptyString(
        valueByCleanKey(dossierObj, 'decision_maker_insights'),
      )
        ? cleanInvisible(valueByCleanKey(dossierObj, 'decision_maker_insights') as string)
        : '',
      commercial_hooks: commercialHooks,
    },
    copies: copiesValidation,
    errors,
  };
}
