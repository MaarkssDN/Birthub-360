import { prisma } from '../../../lib/prisma.js';
import {
  cleanDedupCopyText,
  normalizeEmailKey,
  normalizePhoneToE164,
} from '../deduplication/dedup.service.js';

/**
 * Planos puros de merge/unmerge de Company + delegates de relação, extraídos
 * de `CompanyDeduplicationService.ts` sem mudança de comportamento: o serviço
 * cruzou o limite duro de 1000 linhas do gate `check:hotspots` (ITEM-13) com
 * o unmerge do PR #1448, e a modularização é a correção — sem exceção/waiver
 * em HOTSPOT_EXCEPTIONS.md. A API pública segue re-exportada pelo serviço.
 */

export type CompanyRecord = Record<string, unknown> & { id: string };

export interface CompanyScalarConflict {
  field: string;
  duplicateId: string;
  survivorValue: unknown;
  duplicateValue: unknown;
}

export interface CompanyScalarMergePlan {
  data: Record<string, unknown>;
  filledFields: string[];
  conflicts: CompanyScalarConflict[];
}

/** Campos anuláveis preenchidos no sobrevivente quando vazios nele. */
const SCALAR_FILL_FIELDS = [
  'stateRegistration',
  'segment',
  'cnae',
  'size',
  'employeeCount',
  'estimatedRevenue',
  'website',
  'linkedin',
  'instagram',
  'twitter',
  'facebook',
  'address',
  'city',
  'state',
  'zipCode',
  'observations',
  'situacaoCadastral',
  'naturezaJuridica',
  'capitalSocial',
  'dataAbertura',
  'qsa',
  'enrichmentSource',
  'enrichedAt',
  'googleRating',
  'googleReviewsCount',
  'businessHours',
  'logoUrl',
  'apolloOrgId',
  'newsMentions',
  'lookalikeScore',
  'lookalikeTopMatches',
] as const;

/** Arrays unidos (sobrevivente primeiro, sem duplicar). */
const ARRAY_UNION_FIELDS = ['phones', 'emails', 'tags', 'technologies', 'keywords'] as const;

/** Nunca preenchidos/sobrescritos automaticamente; divergência vira conflito na trilha. */
const CONFLICT_ONLY_FIELDS = [
  'legalName',
  'tradeName',
  'cnpj',
  'status',
  'enrichmentStatus',
  'bitrixCompanyId',
] as const;

const SNAPSHOT_FIELDS = [
  ...SCALAR_FILL_FIELDS,
  ...ARRAY_UNION_FIELDS,
  ...CONFLICT_ONLY_FIELDS,
  'customFields',
  'createdAt',
  'updatedAt',
] as const;

function isEmptyScalar(value: unknown): boolean {
  // FIX-DEDUP-32: escalar só-branco/só-invisível de cópia é vazio — antes só ''
  // contava, então website ' \u200B' do sobrevivente bloqueava o preenchimento
  // pelo doador real e doador só-invisível preenchia/conflitava como dado.
  return (
    value === null ||
    value === undefined ||
    (typeof value === 'string' && value.replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '').trim() === '')
  );
}

function normalizeForCompare(value: unknown): unknown {
  return value instanceof Date ? value.toISOString() : value;
}

function valuesDiffer(a: unknown, b: unknown): boolean {
  return JSON.stringify(normalizeForCompare(a)) !== JSON.stringify(normalizeForCompare(b));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date)
  );
}

export function snapshotCompany(company: CompanyRecord): Record<string, unknown> {
  const snapshot: Record<string, unknown> = { id: company.id };
  for (const field of SNAPSHOT_FIELDS) {
    if (company[field] !== undefined) snapshot[field] = company[field];
  }
  return snapshot;
}

/**
 * Plano puro (sem banco) do merge escalar de Company: preenche só vazios do sobrevivente,
 * une arrays, completa `customFields` por chave ausente e registra conflitos sem
 * sobrescrever. Exportado para teste unitário.
 */
export function planCompanyScalarMerge(
  survivor: CompanyRecord,
  duplicates: CompanyRecord[],
): CompanyScalarMergePlan {
  const data: Record<string, unknown> = {};
  const filledFields: string[] = [];
  const conflicts: CompanyScalarConflict[] = [];

  const fill = (field: string, value: unknown) => {
    data[field] = value;
    if (!filledFields.includes(field)) filledFields.push(field);
  };

  // FIX-DEDUP-35: escalar/conflict-only eram comparados e copiados crus —
  // sobrevivente fullwidth/invisível de cópia ('ｈｔｔｐｓ：／／…', 'Ａｃｍｅ\u200B
  // Ｌｔｄａ') conflitava em falso com o doador limpo igual e seguia quebrado,
  // e doador fullwidth preenchia o vazio já incasável ('Ｓãｏ\u200B Ｐａｕｌｏ').
  // Valor string (recursivo em objeto/array JSON) é limpo — NFKC dobra
  // fullwidth/NBSP para ASCII, zero-width/BOM/hífen suave fora, trim; acento
  // preservado. Sobrevivente variante é regravado limpo, doador entra limpo,
  // variante igual não conflita e divergente real conflita com valor limpo.
  const cleanCopyText = (value: string): string =>
    value
      .normalize('NFKC')
      .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
      .trim();
  const cleanCopyValue = (value: unknown): unknown => {
    if (typeof value === 'string') return cleanCopyText(value);
    if (Array.isArray(value)) {
      return value.map(cleanCopyValue).filter((item) => !(typeof item === 'string' && item === ''));
    }
    if (isPlainObject(value)) {
      const cleaned: Record<string, unknown> = {};
      for (const [key, item] of Object.entries(value)) {
        const cleanKey = cleanCopyText(key);
        if (cleanKey === '' || cleanKey in cleaned) continue;
        const cleanItem = cleanCopyValue(item);
        if (typeof cleanItem === 'string' && cleanItem === '') continue;
        cleaned[cleanKey] = cleanItem;
      }
      return cleaned;
    }
    return value;
  };

  for (const field of SCALAR_FILL_FIELDS) {
    const survivorClean = cleanCopyValue(survivor[field]);
    if (isEmptyScalar(survivor[field])) {
      const donor = duplicates.find((dup) => !isEmptyScalar(dup[field]));
      if (donor) fill(field, cleanCopyValue(donor[field]));
    } else {
      if (valuesDiffer(survivorClean, survivor[field])) fill(field, survivorClean);
      for (const dup of duplicates) {
        const duplicateClean = cleanCopyValue(dup[field]);
        if (!isEmptyScalar(dup[field]) && valuesDiffer(survivorClean, duplicateClean)) {
          conflicts.push({
            field,
            duplicateId: cleanDedupCopyText(dup.id),
            survivorValue: survivorClean,
            duplicateValue: duplicateClean,
          });
        }
      }
    }
  }

  for (const field of CONFLICT_ONLY_FIELDS) {
    const survivorClean = cleanCopyValue(survivor[field]);
    for (const dup of duplicates) {
      const duplicateClean = cleanCopyValue(dup[field]);
      if (!isEmptyScalar(dup[field]) && valuesDiffer(survivorClean, duplicateClean)) {
        conflicts.push({
          field,
          duplicateId: cleanDedupCopyText(dup.id),
          survivorValue: survivorClean ?? null,
          duplicateValue: duplicateClean,
        });
      }
    }
  }

  for (const field of ARRAY_UNION_FIELDS) {
    // FIX-DEDUP-33: a união era por igualdade estrita — item só-invisível de
    // cópia ('\u200B\uFEFF' em phones) era persistido como dado, e a variante
    // fullwidth/invisível do mesmo telefone/e-mail/tag ('（１１） ９８７６５-４３２１',
    // 'ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ', ' vip\u200B ') entrava duplicada ao lado da forma
    // limpa. Item é limpo (NFKC + zero-width/BOM/hífen suave fora + trim),
    // só-invisível é vazio (FIX-DEDUP-32) e a dedupe é semântica por campo:
    // e-mail pela chave EMAIL, telefone por E.164, demais por forma limpa
    // minúscula. A primeira ocorrência (sobrevivente primeiro) vence.
    const survivorValues = Array.isArray(survivor[field]) ? (survivor[field] as unknown[]) : [];
    const merged: unknown[] = [];
    const seenKeys = new Set<string>();
    const pushValue = (value: unknown) => {
      if (typeof value !== 'string') {
        const key = `raw:${JSON.stringify(value)}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          merged.push(value);
        }
        return;
      }
      const clean = value
        .normalize('NFKC')
        .replace(/[\u00AD\u200B-\u200D\uFEFF]/g, '')
        .trim();
      if (clean === '') return;
      const key =
        field === 'emails'
          ? `email:${normalizeEmailKey(clean) ?? clean.toLowerCase()}`
          : field === 'phones'
            ? `phone:${normalizePhoneToE164(clean) ?? clean.toLowerCase()}`
            : `text:${clean.toLowerCase()}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        merged.push(clean);
      }
    };
    for (const value of survivorValues) pushValue(value);
    for (const dup of duplicates) {
      if (!Array.isArray(dup[field])) continue;
      for (const value of dup[field] as unknown[]) pushValue(value);
    }
    if (JSON.stringify(merged) !== JSON.stringify(survivorValues)) fill(field, merged);
  }

  // FIX-DEDUP-34: customFields era mesclado por chave/valor crus — chave
  // fullwidth/invisível de cópia ('ｏｒｉｇｅｍ', 'ｃａｎａｌ\u200B') virava campo
  // distinto do limpo (dado duplicado, conflito real escondido), chave
  // só-invisível persistia como campo fantasma e valor fullwidth do doador
  // entrava sem casar o do sobrevivente. Chave e valor string são limpos
  // (NFKC + zero-width/BOM/hífen suave fora + trim, recursivo em objeto/
  // array aninhado); só-invisível é vazio (FIX-DEDUP-32) e sai; a primeira
  // ocorrência (sobrevivente primeiro) vence e divergente real conflita
  // uma vez, na chave limpa.
  const survivorCustom = isPlainObject(survivor.customFields) ? survivor.customFields : {};
  const mergedCustom = cleanCopyValue(survivorCustom) as Record<string, unknown>;
  let customChanged =
    isPlainObject(survivor.customFields) && valuesDiffer(mergedCustom, survivorCustom);
  for (const dup of duplicates) {
    if (!isPlainObject(dup.customFields)) continue;
    for (const [rawKey, rawValue] of Object.entries(dup.customFields)) {
      const key = cleanCopyText(rawKey);
      if (key === '') continue;
      const value = cleanCopyValue(rawValue);
      if (!(key in mergedCustom) || isEmptyScalar(mergedCustom[key])) {
        if (!isEmptyScalar(value)) {
          mergedCustom[key] = value;
          customChanged = true;
        }
      } else if (!isEmptyScalar(value) && valuesDiffer(mergedCustom[key], value)) {
        conflicts.push({
          field: `customFields.${key}`,
          duplicateId: cleanDedupCopyText(dup.id),
          survivorValue: mergedCustom[key],
          duplicateValue: value,
        });
      }
    }
  }
  if (customChanged) fill('customFields', mergedCustom);

  return { data, filledFields, conflicts };
}

/** Relações com companyId reatribuídas no merge (8) — compartilhado merge/unmerge. */
export type CompanyRelationDelegate = {
  findMany: (args: unknown) => Promise<Array<{ id: string; companyId?: string | null }>>;
  updateMany: (args: unknown) => Promise<{ count: number }>;
};

export function companyRelationDelegates(): Record<string, CompanyRelationDelegate> {
  return {
    contact: prisma.contact,
    lead: prisma.lead,
    note: prisma.note,
    enrichmentLog: prisma.enrichmentLog,
    attachment: prisma.attachment,
    crmCommercialDocument: prisma.crmCommercialDocument,
    copilotoConversation: prisma.copilotoConversation,
    prospect: prisma.prospect,
  } as unknown as Record<string, CompanyRelationDelegate>;
}

/**
 * Note/EnrichmentLog não têm organizationId próprio: o escopo de tenant é pelo pai
 * (`company: { organizationId }`, FIX-LEADS-TENANT-5 da main). O PR #1127 filtrava só
 * `companyId` nessas relações — regressão de tenant descartada neste porte.
 */
export const COMPANY_DEDUP_PARENT_SCOPED_RELATIONS = new Set(['note', 'enrichmentLog']);

export interface CompanyUnmergePlan {
  survivorId: string;
  duplicateIds: string[];
  reassignedIds: Record<string, Record<string, string[]>>;
  reassignedIdsTruncated: boolean;
}

/**
 * FIX-CODIGO-8-20261215 (paridade com Lead FIX-CODIGO-7): plano de unmerge a partir da
 * trilha COMPANY_MERGE. Rejeita trilha truncada, formato antigo plano (IDs sem
 * duplicado de origem) e trilha da main sem `reassignedIds` (só contagens).
 * Account Intelligence apagada no merge NÃO volta — foi delete
 * físico da cadeia, declarado no retorno do executor.
 */
export function planCompanyUnmerge(detailsJson: string | null | undefined): CompanyUnmergePlan {
  if (!detailsJson) throw new Error('planCompanyUnmerge: trilha sem details');
  let parsed: any;
  try {
    parsed = JSON.parse(detailsJson);
  } catch {
    throw new Error('planCompanyUnmerge: details não é JSON válido');
  }
  const after = parsed?.afterState;
  if (
    !after ||
    typeof after.survivorId !== 'string' ||
    after.survivorId.length === 0 ||
    !Array.isArray(after.duplicateIds) ||
    after.duplicateIds.length === 0 ||
    !after.duplicateIds.every((id: unknown) => typeof id === 'string' && id.length > 0) ||
    new Set(after.duplicateIds).size !== after.duplicateIds.length ||
    after.duplicateIds.includes(after.survivorId)
  ) {
    throw new Error('planCompanyUnmerge: trilha COMPANY_MERGE incompleta');
  }
  if (after.reassignedIdsTruncated) {
    throw new Error('planCompanyUnmerge: trilha truncada (teto de IDs) — reversão manual');
  }
  // B1 (G4 #1445): a main gravava COMPANY_MERGE só com `reassignmentCounts`,
  // sem `reassignedIds`. Ausência do campo NÃO é plano vazio válido: o merge
  // novo sempre grava o campo (mesmo `{}` sem linhas) e desfazer trilha antiga
  // restauraria duplicados vazios, queimando a reversão. Rejeita sem escrever.
  if (!Object.hasOwn(after, 'reassignedIds')) {
    throw new Error('planCompanyUnmerge: trilha antiga sem reassignedIds — reversão manual');
  }
  const reassignedIds = after.reassignedIds;
  if (typeof reassignedIds !== 'object' || reassignedIds === null || Array.isArray(reassignedIds)) {
    throw new Error('planCompanyUnmerge: trilha COMPANY_MERGE incompleta');
  }
  for (const [relation, byDuplicate] of Object.entries(reassignedIds)) {
    if (Array.isArray(byDuplicate) || typeof byDuplicate !== 'object' || byDuplicate === null) {
      throw new Error(
        `planCompanyUnmerge: trilha antiga sem IDs por duplicado em ${relation} — reversão manual`,
      );
    }
    for (const [duplicateId, ids] of Object.entries(byDuplicate as Record<string, unknown>)) {
      if (
        !after.duplicateIds.includes(duplicateId) ||
        !Array.isArray(ids) ||
        !ids.every((id) => typeof id === 'string' && id.length > 0)
      ) {
        throw new Error(
          `planCompanyUnmerge: trilha COMPANY_MERGE incompleta em ${relation} — reversão manual`,
        );
      }
    }
  }
  // B1 (G4 #1445), incoerência: contagens de reatribuição > 0 sem NENHUM ID
  // capturado é indistinguível de trilha com IDs removidos — e também cobre o
  // caso extremo da ressalva R2 (todas as linhas soft-deletadas). Só contam as
  // relações de reatribuição: as chaves de Account Intelligence em
  // `reassignmentCounts` são deleções físicas do merge, não linhas devolvidas,
  // então merge só com limpeza de intelligence e `reassignedIds: {}` continua
  // legítimo. Captura parcial segue aceita (R2 declarada).
  const capturedIds = Object.values(reassignedIds as Record<string, Record<string, string[]>>)
    .flatMap((byDuplicate) => Object.values(byDuplicate))
    .reduce((total, ids) => total + ids.length, 0);
  const counts = after.reassignmentCounts;
  if (capturedIds === 0 && counts && typeof counts === 'object' && !Array.isArray(counts)) {
    const relationNames = new Set(Object.keys(companyRelationDelegates()));
    const countedReassignments = Object.entries(counts as Record<string, unknown>)
      .filter(([relation]) => relationNames.has(relation))
      .reduce(
        (total, [, count]) => total + (typeof count === 'number' && count > 0 ? count : 0),
        0,
      );
    if (countedReassignments > 0) {
      throw new Error(
        'planCompanyUnmerge: trilha incoerente (reassignmentCounts > 0 sem reassignedIds) — reversão manual',
      );
    }
  }
  return {
    survivorId: after.survivorId,
    duplicateIds: after.duplicateIds,
    reassignedIds,
    reassignedIdsTruncated: false,
  };
}
