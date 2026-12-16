export interface CrmContactCandidate {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  /**
   * FIX-CODIGO-5-20261215: quando presente, escopa todas as chaves do detector legado
   * por tenant — mesmo e-mail/telefone/nome em organizações diferentes nunca casa.
   * Ausente mantém o comportamento histórico (caller garante lista de um tenant só);
   * código novo deve usar `detectScoredDuplicates`, onde é obrigatório.
   */
  organizationId?: string;
}

/**
 * SQUAD40-48-DEDUP — estende o candidato puro com os campos que a detecção pontuada e o
 * planejador de merge precisam. `organizationId` é OBRIGATÓRIO aqui de propósito: toda
 * comparação/fusão é escopada por tenant — dois contatos de organizações diferentes com o
 * mesmo e-mail são clientes distintos, nunca duplicata (mesmo princípio documentado em
 * `deduplication.worker.ts`). `document` aceita CPF (11 dígitos) ou CNPJ (14 dígitos) em
 * qualquer máscara; `normalizeDocument` extrai só os dígitos.
 */
export interface ScoredCrmContact extends CrmContactCandidate {
  organizationId: string;
  document?: string | null;
}

export type DuplicateMatchReason =
  'EMAIL' | 'PHONE_E164' | 'DOCUMENT' | 'PHONETIC_NAME' | 'FUZZY_NAME';

export interface ScoredDuplicateMatch {
  primaryId: string;
  duplicateId: string;
  organizationId: string;
  /** Score de similaridade 0..1 — match exato de chave forte fica >= 0.9; fuzzy usa Jaro-Winkler. */
  score: number;
  reasons: DuplicateMatchReason[];
  /**
   * FIX-CODIGO-4-20261215: false quando a única evidência é nome (fonético/fuzzy) —
   * homônimo nunca é elegível a auto-merge, só a revisão humana. Chave forte
   * (e-mail/telefone/documento válido) torna o par elegível.
   */
  autoMergeEligible: boolean;
}

/** Scores fixos por tipo de evidência — quanto mais forte a chave, maior o score. */
const EXACT_MATCH_SCORES: Record<Exclude<DuplicateMatchReason, 'FUZZY_NAME'>, number> = {
  EMAIL: 1,
  DOCUMENT: 0.98,
  PHONE_E164: 0.95,
  PHONETIC_NAME: 0.9,
};

/** Limiar default para casar nomes "parecidos" (ex.: acento/grafia divergente). */
export const DEFAULT_FUZZY_NAME_THRESHOLD = 0.92;

/**
 * FIX-CODIGO-11-20261215: e-mail só é chave forte se tiver formato plausível.
 * Bases importadas trazem placeholder compartilhado ("sem-email", "nao-tem",
 * "teste") que, sem validação, casava pessoas distintas com score 1 e
 * autoMergeEligible — mesmo defeito do documento sem dígito verificador.
 */
export function normalizeEmailKey(rawEmail: string | null | undefined): string | null {
  const clean = rawEmail?.trim().toLowerCase();
  if (!clean) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) ? clean : null;
}

export function normalizePhoneToE164(
  rawPhone: string | null | undefined,
  defaultCountryCode: string = '55',
): string | null {
  if (!rawPhone) return null;
  const digits = rawPhone.replace(/\D+/g, '');
  // FIX-CODIGO-11-20261215: placeholder de importação (99999999999, 0000000000)
  // compartilhado por cadastros distintos não é telefone de ninguém — sem esta
  // guarda virava chave forte 0.95 e autoMergeEligible entre estranhos.
  if (/^(\d)\1+$/.test(digits)) return null;
  // FIX-CODIGO-4-20261215: '+' explícito é E.164 como veio (8..15 dígitos, padrão ITU).
  if (rawPhone.trim().startsWith('+')) {
    return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  }
  // Nacional BR: DDD (2) + número (8/9) = 10/11 dígitos — inclusive DDD 55, que antes
  // recebia o DDI duplicado (+55 55 9xxxx virava +55559xxxx e nunca casava com o E.164).
  if (digits.length === 10 || digits.length === 11) {
    return `+${defaultCountryCode}${digits}`;
  }
  // Já com DDI e sem '+': DDI + DDD + número = 12/13 dígitos começando pelo DDI.
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith(defaultCountryCode)) {
    return `+${digits}`;
  }
  // Qualquer outro comprimento é ambíguo/inválido — null em vez de inventar um número.
  return null;
}

export function computePhoneticKeyPtBr(rawName: string): string {
  return rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/PH/g, 'F')
    .replace(/Y/g, 'I')
    .replace(/W/g, 'V')
    .replace(/Z/g, 'S')
    .replace(/([A-Z])\1+/g, '$1')
    .replace(/[^A-Z0-9 ]/g, '')
    .trim();
}

export function detectDuplicateCrmContacts(
  contacts: readonly CrmContactCandidate[],
): { primaryId: string; duplicateId: string; reason: 'EMAIL' | 'PHONE_E164' | 'PHONETIC_NAME' }[] {
  const duplicates: {
    primaryId: string;
    duplicateId: string;
    reason: 'EMAIL' | 'PHONE_E164' | 'PHONETIC_NAME';
  }[] = [];

  const byEmail = new Map<string, string>();
  const byPhone = new Map<string, string>();
  const byPhonetic = new Map<string, string>();
  const scoped = (c: CrmContactCandidate, value: string) =>
    c.organizationId ? `${c.organizationId}|${value}` : value;

  for (const c of contacts) {
    const cleanEmail = normalizeEmailKey(c.email);
    const e164 = normalizePhoneToE164(c.phone);
    const phonetic = computePhoneticKeyPtBr(c.name);

    const emailHit = cleanEmail ? byEmail.get(scoped(c, cleanEmail)) : undefined;
    const phoneHit = e164 ? byPhone.get(scoped(c, e164)) : undefined;
    const phoneticHit = phonetic ? byPhonetic.get(scoped(c, phonetic)) : undefined;

    if (emailHit) {
      duplicates.push({ primaryId: emailHit, duplicateId: c.id, reason: 'EMAIL' });
    } else if (phoneHit) {
      duplicates.push({ primaryId: phoneHit, duplicateId: c.id, reason: 'PHONE_E164' });
    } else if (phoneticHit) {
      duplicates.push({ primaryId: phoneticHit, duplicateId: c.id, reason: 'PHONETIC_NAME' });
    }

    // Indexa sempre (primeiro portador vence), mesmo de quem casou — sem isso o
    // transitivo A(email)-B(email+telefone)-C(telefone) perdia o C.
    if (cleanEmail && !byEmail.has(scoped(c, cleanEmail))) {
      byEmail.set(scoped(c, cleanEmail), c.id);
    }
    if (e164 && !byPhone.has(scoped(c, e164))) byPhone.set(scoped(c, e164), c.id);
    if (phonetic && !byPhonetic.has(scoped(c, phonetic))) {
      byPhonetic.set(scoped(c, phonetic), c.id);
    }
  }

  return duplicates;
}

function hasValidCheckDigits(digits: string, weightsFor: (length: number) => number[]): boolean {
  if (/^(\d)\1+$/.test(digits)) return false; // 111.111.111-11 etc. passam na conta, não são documento
  for (const length of [digits.length - 2, digits.length - 1]) {
    const weights = weightsFor(length);
    const sum = weights.reduce((acc, weight, i) => acc + Number(digits[i]) * weight, 0);
    const rest = sum % 11;
    const expected = digits.length === 11 ? ((sum * 10) % 11) % 10 : rest < 2 ? 0 : 11 - rest;
    if (expected !== Number(digits[length])) return false;
  }
  return true;
}

export function isValidCpf(digits: string): boolean {
  return (
    digits.length === 11 &&
    hasValidCheckDigits(digits, (length) => Array.from({ length }, (_, i) => length + 1 - i))
  );
}

export function isValidCnpj(digits: string): boolean {
  return (
    digits.length === 14 &&
    hasValidCheckDigits(digits, (length) =>
      Array.from({ length }, (_, i) => {
        const weight = length + 1 - i;
        return weight > 9 ? weight - 8 : weight;
      }),
    )
  );
}

/**
 * Normaliza CPF/CNPJ para dígitos puros SOMENTE se o dígito verificador conferir
 * (FIX-CODIGO-4-20261215). Antes, qualquer sequência de 11/14 dígitos virava chave forte
 * com score 0.98 — um CPF inválido compartilhado (ex.: placeholder digitado igual em dois
 * cadastros) casava como se fosse identidade comprovada. Documento inválido retorna
 * `null` e simplesmente não participa da detecção como chave.
 */
export function normalizeDocument(rawDocument: string | null | undefined): string | null {
  if (!rawDocument) return null;
  const digits = rawDocument.replace(/\D+/g, '');
  if (digits.length === 11) return isValidCpf(digits) ? digits : null;
  if (digits.length === 14) return isValidCnpj(digits) ? digits : null;
  return null;
}

/** Normalização para comparação fuzzy de nomes: minúsculas, sem acento, só [a-z0-9 ]. */
function normalizeNameForSimilarity(rawName: string): string {
  return rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Similaridade de Jaro-Winkler (0..1) sobre strings já normalizadas. Usada só como sinal
 * fraco de detecção — nunca como critério único de merge automático.
 */
export function jaroWinklerSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length === 0 || b.length === 0) return 0;

  const matchDistance = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aMatches = new Array<boolean>(a.length).fill(false);
  const bMatches = new Array<boolean>(b.length).fill(false);

  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const start = Math.max(0, i - matchDistance);
    const end = Math.min(i + matchDistance + 1, b.length);
    for (let j = start; j < end; j++) {
      if (bMatches[j] || a[i] !== b[j]) continue;
      aMatches[i] = true;
      bMatches[j] = true;
      matches++;
      break;
    }
  }
  if (matches === 0) return 0;

  let transpositions = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aMatches[i]) continue;
    while (!bMatches[k]) k++;
    if (a[i] !== b[k]) transpositions++;
    k++;
  }
  transpositions /= 2;

  const jaro = (matches / a.length + matches / b.length + (matches - transpositions) / matches) / 3;

  // Prefixo comum até 4 caracteres recebe boost (Winkler).
  let prefix = 0;
  const maxPrefix = Math.min(4, a.length, b.length);
  while (prefix < maxPrefix && a[prefix] === b[prefix]) prefix++;

  return jaro + prefix * 0.1 * (1 - jaro);
}

/**
 * Detecta pares de contatos duplicados DENTRO de um mesmo tenant, com score e razões.
 *
 * Diferenças em relação a `detectDuplicateCrmContacts` (mantida intacta por compatibilidade):
 * - exige `organizationId` em cada candidato e NUNCA cruza tenants (as chaves dos mapas são
 *   prefixadas por tenant);
 * - adiciona `document` (CPF/CNPJ normalizado) como chave forte;
 * - adiciona match fuzzy de nome via Jaro-Winkler quando nenhuma chave exata bate
 *   (`FUZZY_NAME`, só reportado se `score >= fuzzyNameThreshold`);
 * - cada par carrega `score` + `reasons` para priorização/auditoria na UI de merge;
 * - agrupamento é transitivo (union-find): A–B por e-mail e B–C por telefone colocam
 *   A, B e C no mesmo grupo, mesmo que A e C não compartilhem chave direta.
 *
 * Complexidade: chaves exatas são O(n); o fuzzy é O(n²) limitado por bucket de inicial do
 * nome normalizado por tenant — aceitável para lotes de preview/varredura de higiene.
 */
export function detectScoredDuplicates(
  contacts: readonly ScoredCrmContact[],
  options?: { fuzzyNameThreshold?: number },
): ScoredDuplicateMatch[] {
  const fuzzyThreshold = options?.fuzzyNameThreshold ?? DEFAULT_FUZZY_NAME_THRESHOLD;

  // FIX-CODIGO-4-20261215: union-find sobre os contatos. Antes, quem casava era
  // descartado sem indexar suas chaves — o transitivo A(email)–B(email+telefone)–C(telefone)
  // perdia o C, e quando e-mail e telefone apontavam para primários diferentes só o
  // primeiro vínculo era reportado. Agora toda chave de todo contato é indexada, cada
  // evidência une os dois registros e o componente inteiro vira um grupo: primário é o
  // primeiro na ordem de entrada, os demais são duplicados com suas razões.
  const parent = contacts.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    while (parent[i] !== root) {
      const next = parent[i];
      parent[i] = root;
      i = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const [ra, rb] = [find(a), find(b)];
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const reasonsByIndex = contacts.map(() => new Set<DuplicateMatchReason>());
  const fuzzyScoreByIndex = contacts.map(() => 0);
  const link = (a: number, b: number, reason: DuplicateMatchReason, fuzzyScore = 0) => {
    union(a, b);
    reasonsByIndex[a].add(reason);
    reasonsByIndex[b].add(reason);
    if (fuzzyScore > 0) {
      fuzzyScoreByIndex[a] = Math.max(fuzzyScoreByIndex[a], fuzzyScore);
      fuzzyScoreByIndex[b] = Math.max(fuzzyScoreByIndex[b], fuzzyScore);
    }
  };

  const byEmail = new Map<string, number>();
  const byPhone = new Map<string, number>();
  const byDocument = new Map<string, number>();
  const byPhonetic = new Map<string, number>();
  const fuzzyBuckets = new Map<string, number[]>();

  const tenantKey = (org: string, value: string) => `${org}${value}`;
  const fuzzyBucketKey = (org: string, normalizedName: string) =>
    `${org}|${normalizedName.charAt(0)}`;

  contacts.forEach((c, index) => {
    const cleanEmail = normalizeEmailKey(c.email);
    const e164 = normalizePhoneToE164(c.phone);
    const document = normalizeDocument(c.document);
    const phonetic = computePhoneticKeyPtBr(c.name);
    const normalizedName = normalizeNameForSimilarity(c.name);

    const exactKeys: Array<[Map<string, number>, string | null, DuplicateMatchReason]> = [
      [byEmail, cleanEmail, 'EMAIL'],
      [byPhone, e164, 'PHONE_E164'],
      [byDocument, document, 'DOCUMENT'],
      [byPhonetic, phonetic || null, 'PHONETIC_NAME'],
    ];
    let hasExactMatch = false;
    for (const [map, value, reason] of exactKeys) {
      if (!value) continue;
      const hit = map.get(tenantKey(c.organizationId, value));
      if (hit !== undefined) {
        link(index, hit, reason);
        hasExactMatch = true;
      }
    }

    if (!hasExactMatch && normalizedName.length >= 4 && phonetic) {
      const bucket = fuzzyBuckets.get(fuzzyBucketKey(c.organizationId, normalizedName)) ?? [];
      let bestIndex: number | undefined;
      let bestScore = 0;
      for (const seenIndex of bucket) {
        const sim = jaroWinklerSimilarity(
          normalizedName,
          normalizeNameForSimilarity(contacts[seenIndex].name),
        );
        if (sim >= fuzzyThreshold && sim > bestScore) {
          bestScore = sim;
          bestIndex = seenIndex;
        }
      }
      if (bestIndex !== undefined) link(index, bestIndex, 'FUZZY_NAME', bestScore);
    }

    // Indexa TODAS as chaves (primeiro portador vence), tenha casado ou não — é isso que
    // fecha o transitivo para quem vier depois.
    for (const [map, value] of exactKeys) {
      if (!value) continue;
      const key = tenantKey(c.organizationId, value);
      if (!map.has(key)) map.set(key, index);
    }
    if (normalizedName.length >= 4) {
      const key = fuzzyBucketKey(c.organizationId, normalizedName);
      const bucket = fuzzyBuckets.get(key);
      if (bucket) bucket.push(index);
      else fuzzyBuckets.set(key, [index]);
    }
  });

  const REASON_ORDER: DuplicateMatchReason[] = [
    'EMAIL',
    'PHONE_E164',
    'DOCUMENT',
    'PHONETIC_NAME',
    'FUZZY_NAME',
  ];
  const STRONG_REASONS: DuplicateMatchReason[] = ['EMAIL', 'PHONE_E164', 'DOCUMENT'];

  const matches: ScoredDuplicateMatch[] = [];
  contacts.forEach((c, index) => {
    const root = find(index);
    if (root === index) return; // primário do componente (primeiro na entrada)
    const reasons = REASON_ORDER.filter((reason) => reasonsByIndex[index].has(reason));
    if (reasons.length === 0) return;
    const exactScore = Math.max(
      0,
      ...reasons
        .filter((reason) => reason !== 'FUZZY_NAME')
        .map((reason) => EXACT_MATCH_SCORES[reason as Exclude<DuplicateMatchReason, 'FUZZY_NAME'>]),
    );
    matches.push({
      primaryId: contacts[root].id,
      duplicateId: c.id,
      organizationId: c.organizationId,
      score: Math.max(exactScore, fuzzyScoreByIndex[index]),
      reasons,
      autoMergeEligible: reasons.some((reason) => STRONG_REASONS.includes(reason)),
    });
  });

  return matches;
}

/* ------------------------------------------------------------------------- */
/* Planejador de merge (dry-run) — função pura, sem I/O, sem delete físico.   */
/* ------------------------------------------------------------------------- */

export interface MergeableContactSnapshot {
  id: string;
  organizationId: string;
  /** Campos escalares candidatos a mesclagem (name, email, phone, document, ...). */
  fields: Record<string, string | null | undefined>;
}

export interface PlannedMergedField {
  field: string;
  /** Valor resultante no registro sobrevivente após o merge. */
  value: string | null;
  /** Origem do valor: campo do sobrevivente, resgatado do duplicado, ou ambos vazios. */
  source: 'primary' | 'duplicate' | 'empty';
  /** true quando ambos tinham valores diferentes — o do sobrevivente vence e o conflito é auditado. */
  conflict: boolean;
}

export interface ContactMergePlan {
  survivorId: string;
  duplicateId: string;
  organizationId: string;
  /** Campos mesclados em ordem alfabética determinística. */
  fields: PlannedMergedField[];
  /** Nomes dos campos que entraram em conflito (ambos preenchidos, valores divergentes). */
  conflicts: string[];
  /** Payload pronto para trilha de auditoria — o executor real deve persistir isto. */
  audit: {
    action: 'CRM_CONTACT_MERGE_PLAN';
    organizationId: string;
    survivorId: string;
    duplicateId: string;
    conflictCount: number;
    filledFromDuplicate: string[];
    /** Valores em conflito que NÃO foram aplicados (sobrevivente venceu) — revisão humana. */
    discardedConflicts: Array<{
      field: string;
      survivorValue: string;
      duplicateValue: string;
    }>;
  };
}

const isBlank = (v: string | null | undefined): v is null | undefined | '' =>
  v === null || v === undefined || v.trim() === '';

/**
 * Planeja a fusão segura de um par de contatos duplicados — SOMENTE dry-run: nenhum dado é
 * escrito e nenhum registro é apagado. Regras de resolução de campo (nunca perda silenciosa):
 *
 * 1. Ambos vazios → resultado vazio (`source: 'empty'`).
 * 2. Só o duplicado tem valor → valor resgatado (`source: 'duplicate'`) — dado nunca se perde.
 * 3. Ambos têm valor igual (após trim) → mantém o do sobrevivente, sem conflito.
 * 4. Ambos têm valor divergente → CONFLITO: o valor do sobrevivente vence
 *    (`source: 'primary'`, `conflict: true`) e o campo entra em `conflicts`/`audit` para
 *    revisão humana — a decisão de sobrescrever nunca é silenciosa.
 *
 * Guarda de tenancy: `primary` e `duplicate` precisam pertencer ao mesmo `organizationId`;
 * caso contrário lança erro — fusão cross-tenant é proibida.
 */
export function planContactMerge(
  primary: MergeableContactSnapshot,
  duplicate: MergeableContactSnapshot,
): ContactMergePlan {
  if (primary.organizationId !== duplicate.organizationId) {
    throw new Error(
      `planContactMerge: cross-tenant merge blocked (primary org ${primary.organizationId}, duplicate org ${duplicate.organizationId})`,
    );
  }
  if (primary.id === duplicate.id) {
    throw new Error('planContactMerge: cannot merge a contact into itself');
  }

  const fieldNames = Array.from(
    new Set([...Object.keys(primary.fields), ...Object.keys(duplicate.fields)]),
  ).sort();

  const fields: PlannedMergedField[] = [];
  const conflicts: string[] = [];
  const filledFromDuplicate: string[] = [];
  const discardedConflicts: ContactMergePlan['audit']['discardedConflicts'] = [];

  for (const field of fieldNames) {
    const primaryValue = primary.fields[field];
    const duplicateValue = duplicate.fields[field];
    // Trim único por campo: blank (null/undefined/vazio/espaços) vira null aqui.
    const pTrim = isBlank(primaryValue) ? null : primaryValue.trim();
    const dTrim = isBlank(duplicateValue) ? null : duplicateValue.trim();

    if (pTrim === null && dTrim === null) {
      fields.push({ field, value: null, source: 'empty', conflict: false });
    } else if (pTrim === null) {
      fields.push({ field, value: dTrim, source: 'duplicate', conflict: false });
      filledFromDuplicate.push(field);
    } else if (dTrim === null || pTrim === dTrim) {
      fields.push({ field, value: pTrim, source: 'primary', conflict: false });
    } else {
      fields.push({ field, value: pTrim, source: 'primary', conflict: true });
      conflicts.push(field);
      discardedConflicts.push({ field, survivorValue: pTrim, duplicateValue: dTrim });
    }
  }

  return {
    survivorId: primary.id,
    duplicateId: duplicate.id,
    organizationId: primary.organizationId,
    fields,
    conflicts,
    audit: {
      action: 'CRM_CONTACT_MERGE_PLAN',
      organizationId: primary.organizationId,
      survivorId: primary.id,
      duplicateId: duplicate.id,
      conflictCount: conflicts.length,
      filledFromDuplicate,
      discardedConflicts,
    },
  };
}
