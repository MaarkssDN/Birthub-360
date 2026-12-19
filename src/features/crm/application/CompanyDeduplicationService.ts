import { requestContext } from '../../../lib/async-context.js';
import { AuditService } from '../../../lib/audit/audit.service.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';

/**
 * Item 13 (Inteligência de Dados & Enriquecimento) — de-duplicação de `Company`, mesmo padrão de
 * `LeadDeduplicationService.ts` (ver o comentário grande lá para o raciocínio de RLS/soft-delete
 * já compartilhado). Duas fontes reais de duplicata aqui, não fuzzy matching por nome:
 *
 * 1. CNPJ igual (normalizado, dígitos puros — `@@unique([organizationId, cnpj])` no schema já
 *    impede duplicata NOVA por este campo desde a Onda 43, mas não corrige dado legado gravado
 *    antes dessa constraint existir).
 * 2. `tradeName` idêntico (trim + lowercase) quando AMBAS as linhas têm `cnpj` nulo — o caso real
 *    mais comum na prática: importação do Bitrix24 (`leads.ts`/`deals.ts`) nunca traz CNPJ, então
 *    o mesmo cliente entrando duas vezes (uma vez manual, outra via import, ou duas importações
 *    do mesmo Negócio) não cai na constraint de CNPJ. Comparação por igualdade exata, não fuzzy —
 *    mesmo rigor do agrupamento por `contactId` do LeadDeduplicationService.
 *
 * Sobrevivente: a empresa com enriquecimento mais completo (`enrichmentStatus === 'Enriquecido'`)
 * ganha; empate resolvido pela mais antiga (`createdAt` menor — mais histórico de relações reais
 * acumulado). Isso é diferente do critério de Lead (maior `amount`) porque aqui o que importa é
 * qual registro tem mais dado de enriquecimento carregado, não valor comercial.
 *
 * Relações mescladas (reatribuídas para o sobrevivente ANTES do soft-delete): `Contact`, `Lead`,
 * `Note`, `Attachment`, `EnrichmentLog`, `CrmCommercialDocument`, `CopilotoConversation` e
 * `Prospect` (FIX-DEDUP-COMPANY-20261215: o schema atual já tem `Prospect.organizationId`
 * NOT NULL e o merge de Lead já reatribui Prospect com organizationId explícito — a exclusão
 * antiga não se sustenta; o `@@unique([organizationId, cnpj])` de Prospect não envolve
 * `companyId`, então a reatribuição não colide).
 *
 * A cadeia de Account Intelligence da empresa duplicada (`AccountIntelligenceSnapshot`,
 * `AccountSignal`, `DecisionMaker`, `IntelligenceEvidence`, `AccountScore`,
 * `AccountRecommendation`, `EconomicRelationship`) NÃO é reatribuída — é dado derivado/calculado
 * pro id específico da empresa (várias FKs compostas amarram `companyId` ao mesmo tempo em que uma
 * `snapshot` também é referenciada por esse `companyId`; re-chavear isso peça por peça arrisca
 * violar a própria FK composta). Em vez de re-chavear, essas linhas são apagadas (delete real —
 * nenhum desses models está em `auditableModels`, então não há soft-delete pra eles; é dado
 * recalculável, não conteúdo autoral) antes do merge — o scheduler existente
 * (`accountIntelligenceScheduler.worker.ts`) gera um snapshot novo pro sobrevivente no próximo
 * ciclo. `DecisionMaker` precisa ser apagado ANTES de mover `Contact.companyId`: ele referencia
 * `Contact.[id, companyId, organizationId]` numa FK composta — mover o `companyId` do Contact sem
 * limpar o `DecisionMaker` da empresa antiga quebraria essa constraint (o valor de
 * `DecisionMaker.companyId` teria que casar com o novo `Contact.companyId`, mas
 * `DecisionMaker.snapshotId` ainda apontaria pro snapshot da empresa antiga).
 *
 * Ordem de delete respeita as FKs `Restrict` que apontam para `AccountIntelligenceSnapshot`
 * (filhos antes do pai).
 *
 * FIX-DEDUP-COMPANY-20261215 (Jade 48 — Company não tinha sido auditado no lote 4; mesmo padrão
 * da correção de Lead da Helena 102, sem duplicá-la): três lacunas corrigidas, sem migration:
 * 1. ATOMICIDADE/ROLLBACK: cada grupo mescla dentro de UMA `runInTransaction` — limpeza de
 *    Account Intelligence (hard-delete!), reatribuições, preenchimento escalar, soft-delete e
 *    trilha commitam ou sofrem rollback juntos. Antes, uma falha no meio deixava a inteligência
 *    apagada e o merge parcial de pé. Dentro da transação o grupo é REVALIDADO com dado fresco
 *    (mesmos IDs vivos, mesma org, mesma chave de agrupamento); grupo que mudou desde a leitura
 *    inicial é pulado com log, sem apagar/reatribuir/auditar (anti-TOCTOU preview→merge).
 * 2. CAMPOS ESCALARES: antes só as FKs eram reatribuídas e endereço/telefones/enriquecimento
 *    etc. da duplicada sumiam no soft-delete. Agora `planCompanyScalarMerge` preenche no
 *    sobrevivente apenas campos VAZIOS, une arrays (phones/emails/tags/technologies/keywords),
 *    completa chaves ausentes de `customFields` e registra conflitos sem sobrescrever.
 *    `cnpj`/`bitrixCompanyId`/`legalName`/`tradeName`/`status`/`enrichmentStatus` nunca são
 *    copiados (identidade/unique/estado — divergência vai para a trilha). `profileEmbedding`
 *    (vetor derivado) fica fora do merge e do snapshot.
 * 3. AUDITORIA: cada merge grava, na MESMA transação, um `AuditLog` `COMPANY_MERGE` via
 *    `AuditService` (sanitiza PII; dentro de transação, falha relança — sem trilha, sem merge)
 *    com ator preservado do requestContext, chave/motivo do agrupamento, sobrevivente, IDs
 *    duplicados, snapshots escalares, campos preenchidos, conflitos e contagens por relação
 *    (incluindo as linhas de Account Intelligence apagadas). Unmerge automático completo ainda
 *    exige tabela de merge com IDs por linha (migration — fora deste escopo).
 * `deletedAt: null` explícito na busca: empresa soft-deletada não agrupa nem vira sobrevivente.
 * FIX-DEDUP-COMPANY-2-20261215 (2ª frente, sobre a anterior): advisory lock transacional
 * por organização serializando merges concorrentes; chave de CNPJ normalizada só-dígitos
 * (legado formatado casa com o normalizado); agrupamento transitivo union-find
 * (`groupDuplicateCompanies`) ligando empresa sem CNPJ à homônima com CNPJ, com guarda
 * dura de nunca unir dois CNPJs distintos no mesmo componente.
 */

type CompanyRecord = Record<string, unknown> & { id: string };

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

/** Select completo (menos o vetor derivado) só para revalidação/merge/snapshot do grupo. */
const COMPANY_SELECT = {
  id: true,
  legalName: true,
  tradeName: true,
  cnpj: true,
  stateRegistration: true,
  segment: true,
  cnae: true,
  size: true,
  employeeCount: true,
  estimatedRevenue: true,
  website: true,
  linkedin: true,
  instagram: true,
  twitter: true,
  facebook: true,
  phones: true,
  emails: true,
  address: true,
  city: true,
  state: true,
  zipCode: true,
  status: true,
  tags: true,
  observations: true,
  customFields: true,
  situacaoCadastral: true,
  naturezaJuridica: true,
  capitalSocial: true,
  dataAbertura: true,
  qsa: true,
  enrichmentStatus: true,
  enrichmentSource: true,
  enrichedAt: true,
  googleRating: true,
  googleReviewsCount: true,
  businessHours: true,
  technologies: true,
  keywords: true,
  logoUrl: true,
  apolloOrgId: true,
  newsMentions: true,
  lookalikeScore: true,
  lookalikeTopMatches: true,
  bitrixCompanyId: true,
  createdAt: true,
  updatedAt: true,
} as const;

/**
 * Select mínimo de agrupamento (FIX-DEDUP-9): findGroups varre TODAS as empresas vivas
 * da organização — carregar o select completo (telefones, e-mails, endereço, QSA,
 * customFields...) de cada uma é memória e exposição de PII sem uso: agrupar só precisa
 * de id/nome/CNPJ, preview só exibe legalName/tradeName/cnpj/enrichmentStatus/createdAt
 * e o merge relê o grupo inteiro com COMPANY_SELECT sob lock na revalidação.
 */
const COMPANY_GROUPING_SELECT = {
  id: true,
  legalName: true,
  tradeName: true,
  cnpj: true,
  enrichmentStatus: true,
  createdAt: true,
} as const;

function isEmptyScalar(value: unknown): boolean {
  return value === null || value === undefined || value === '';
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

function snapshotCompany(company: CompanyRecord): Record<string, unknown> {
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

  for (const field of SCALAR_FILL_FIELDS) {
    if (isEmptyScalar(survivor[field])) {
      const donor = duplicates.find((dup) => !isEmptyScalar(dup[field]));
      if (donor) fill(field, donor[field]);
    } else {
      for (const dup of duplicates) {
        if (!isEmptyScalar(dup[field]) && valuesDiffer(survivor[field], dup[field])) {
          conflicts.push({
            field,
            duplicateId: dup.id,
            survivorValue: survivor[field],
            duplicateValue: dup[field],
          });
        }
      }
    }
  }

  for (const field of CONFLICT_ONLY_FIELDS) {
    for (const dup of duplicates) {
      if (!isEmptyScalar(dup[field]) && valuesDiffer(survivor[field], dup[field])) {
        conflicts.push({
          field,
          duplicateId: dup.id,
          survivorValue: survivor[field] ?? null,
          duplicateValue: dup[field],
        });
      }
    }
  }

  for (const field of ARRAY_UNION_FIELDS) {
    const survivorValues = Array.isArray(survivor[field]) ? (survivor[field] as unknown[]) : [];
    const merged = [...survivorValues];
    for (const dup of duplicates) {
      if (!Array.isArray(dup[field])) continue;
      for (const value of dup[field] as unknown[]) {
        if (!merged.includes(value)) merged.push(value);
      }
    }
    if (merged.length > survivorValues.length) fill(field, merged);
  }

  const survivorCustom = isPlainObject(survivor.customFields) ? survivor.customFields : {};
  const mergedCustom: Record<string, unknown> = { ...survivorCustom };
  let customChanged = false;
  for (const dup of duplicates) {
    if (!isPlainObject(dup.customFields)) continue;
    for (const [key, value] of Object.entries(dup.customFields)) {
      if (!(key in mergedCustom) || isEmptyScalar(mergedCustom[key])) {
        if (!isEmptyScalar(value)) {
          mergedCustom[key] = value;
          customChanged = true;
        }
      } else if (!isEmptyScalar(value) && valuesDiffer(mergedCustom[key], value)) {
        conflicts.push({
          field: `customFields.${key}`,
          duplicateId: dup.id,
          survivorValue: mergedCustom[key],
          duplicateValue: value,
        });
      }
    }
  }
  if (customChanged) fill('customFields', mergedCustom);

  return { data, filledFields, conflicts };
}

function sortBySurvivorCriteria<T extends { enrichmentStatus: string; createdAt: Date }>(
  companies: T[],
): T[] {
  return [...companies].sort((a, b) => {
    const aEnriched = a.enrichmentStatus === 'Enriquecido' ? 1 : 0;
    const bEnriched = b.enrichmentStatus === 'Enriquecido' ? 1 : 0;
    if (aEnriched !== bEnriched) return bEnriched - aEnriched;
    return a.createdAt.getTime() - b.createdAt.getTime();
  });
}

export type CompanyGroup = {
  key: string;
  matchedBy: 'cnpj' | 'tradeName' | 'mixed';
  companies: CompanyRecord[];
};

/** CNPJ só dígitos — legado formatado ("11.222.333/0001-81") casa com o normalizado. */
export function normalizeCnpjKey(cnpj: unknown): string | null {
  if (typeof cnpj !== 'string') return null;
  const digits = cnpj.replace(/\D+/g, '');
  return digits.length > 0 ? digits : null;
}

function tradeNameKey(company: CompanyRecord): string | null {
  const key = String(company.tradeName ?? '')
    .trim()
    .toLowerCase();
  return key.length > 0 ? key : null;
}

/**
 * Agrupamento transitivo seguro (FIX-DEDUP-COMPANY-2-20261215), função pura exportada
 * para teste: arestas por CNPJ normalizado (dígitos) e por tradeName exato, via
 * union-find — empresa sem CNPJ importada do Bitrix entra no grupo da homônima com CNPJ
 * (antes só agrupava se TODAS tivessem CNPJ nulo, e o caso misto nunca mesclava).
 * Guarda dura: um componente nunca contém dois CNPJs distintos — tradeName igual com
 * CNPJs diferentes são entidades/filiais distintas e a união é recusada, inclusive
 * transitivamente via empresa sem CNPJ ligando os dois lados.
 */
export function groupDuplicateCompanies(companies: CompanyRecord[]): CompanyGroup[] {
  const parent = new Map<string, string>(companies.map((c) => [c.id, c.id]));
  const componentCnpjs = new Map<string, Set<string>>();
  for (const c of companies) {
    const cnpj = normalizeCnpjKey(c.cnpj);
    componentCnpjs.set(c.id, new Set(cnpj ? [cnpj] : []));
  }
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) root = parent.get(root) as string;
    return root;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra === rb) return;
    const combined = new Set([
      ...(componentCnpjs.get(ra) ?? []),
      ...(componentCnpjs.get(rb) ?? []),
    ]);
    if (combined.size > 1) return; // dois CNPJs distintos: nunca mesclar
    parent.set(rb, ra);
    componentCnpjs.set(ra, combined);
  };
  const unionByKey = (keyOf: (c: CompanyRecord) => string | null) => {
    const byKey = new Map<string, CompanyRecord[]>();
    for (const c of companies) {
      const key = keyOf(c);
      if (key) byKey.set(key, [...(byKey.get(key) ?? []), c]);
    }
    for (const group of byKey.values()) {
      for (let i = 1; i < group.length; i++) union(group[0].id, group[i].id);
    }
  };
  unionByKey((c) => normalizeCnpjKey(c.cnpj));
  unionByKey(tradeNameKey);

  const components = new Map<string, CompanyRecord[]>();
  for (const c of companies) {
    const root = find(c.id);
    components.set(root, [...(components.get(root) ?? []), c]);
  }
  const groups: CompanyGroup[] = [];
  for (const group of components.values()) {
    if (group.length <= 1) continue;
    const cnpjs = new Set(
      group.map((c) => normalizeCnpjKey(c.cnpj)).filter((cnpj): cnpj is string => Boolean(cnpj)),
    );
    const hasCnpj = cnpjs.size === 1;
    const allHaveCnpj = group.every((c) => normalizeCnpjKey(c.cnpj));
    groups.push({
      key: hasCnpj ? [...cnpjs][0] : (tradeNameKey(group[0]) as string),
      matchedBy: !hasCnpj ? 'tradeName' : allHaveCnpj ? 'cnpj' : 'mixed',
      companies: group,
    });
  }
  return groups;
}

export interface CompanyDedupConfirmedGroup {
  survivorId: string;
  duplicateIds: string[];
}

export interface CompanyDeduplicationOptions {
  /**
   * FIX-CODIGO-6-20261215 (paridade com Lead FIX-CODIGO-3): grupos confirmados no
   * preview. Quando presente, só mescla grupo cujo sobrevivente + conjunto de
   * duplicados sejam idênticos ao confirmado; alterado/sumido nunca mescla e conta
   * como `groupsSkippedStale`. Lista vazia não mescla nada.
   */
  confirmedGroups?: CompanyDedupConfirmedGroup[];
  /** Teto de grupos por rodada (default 100, clamp 1..500); restante retoma chamando de novo. */
  maxGroups?: number;
}

export interface CompanyDeduplicationResult {
  merged: number;
  groups: number;
  groupsProcessed: number;
  groupsSkippedStale: number;
  groupsRemaining: number;
}

export const COMPANY_DEDUP_DEFAULT_MAX_GROUPS = 100;
const COMPANY_DEDUP_HARD_MAX_GROUPS = 500;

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

/** Note/EnrichmentLog não têm organizationId próprio (escopadas pelo pai). */
export const COMPANY_DEDUP_UNSCOPED_RELATIONS = new Set(['note', 'enrichmentLog']);

export interface CompanyUnmergePlan {
  survivorId: string;
  duplicateIds: string[];
  reassignedIds: Record<string, Record<string, string[]>>;
  reassignedIdsTruncated: boolean;
}

/**
 * FIX-CODIGO-8-20261215 (paridade com Lead FIX-CODIGO-7): plano de unmerge a partir da
 * trilha COMPANY_MERGE. Rejeita trilha truncada e formato antigo plano (IDs sem
 * duplicado de origem). Account Intelligence apagada no merge NÃO volta — foi delete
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
  if (!after || typeof after.survivorId !== 'string' || !Array.isArray(after.duplicateIds)) {
    throw new Error('planCompanyUnmerge: trilha COMPANY_MERGE incompleta');
  }
  if (after.reassignedIdsTruncated) {
    throw new Error('planCompanyUnmerge: trilha truncada (teto de IDs) — reversão manual');
  }
  const reassignedIds = after.reassignedIds ?? {};
  for (const [relation, byDuplicate] of Object.entries(reassignedIds)) {
    if (Array.isArray(byDuplicate) || typeof byDuplicate !== 'object' || byDuplicate === null) {
      throw new Error(
        `planCompanyUnmerge: trilha antiga sem IDs por duplicado em ${relation} — reversão manual`,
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

export class CompanyDeduplicationService {
  private async clearAccountIntelligence(
    organizationId: string,
    companyIds: string[],
  ): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    if (companyIds.length === 0) return counts;
    const where = { organizationId, companyId: { in: companyIds } };
    const deletions: Array<[string, () => Promise<{ count: number }>]> = [
      ['accountRecommendation', () => prisma.accountRecommendation.deleteMany({ where })],
      ['accountScore', () => prisma.accountScore.deleteMany({ where })],
      ['intelligenceEvidence', () => prisma.intelligenceEvidence.deleteMany({ where })],
      ['accountSignal', () => prisma.accountSignal.deleteMany({ where })],
      ['decisionMaker', () => prisma.decisionMaker.deleteMany({ where })],
      [
        'economicRelationship',
        () =>
          prisma.economicRelationship.deleteMany({
            where: {
              organizationId,
              OR: [
                { sourceCompanyId: { in: companyIds } },
                { targetCompanyId: { in: companyIds } },
              ],
            },
          }),
      ],
      [
        'accountIntelligenceSnapshot',
        () => prisma.accountIntelligenceSnapshot.deleteMany({ where }),
      ],
    ];
    for (const [relation, clear] of deletions) {
      const result = await clear();
      counts[relation] = result?.count ?? 0;
    }
    return counts;
  }

  private async mergeGroup(
    organizationId: string,
    group: CompanyGroup,
    actor: { userId?: string; role?: string },
  ): Promise<number> {
    if (group.companies.length <= 1) return 0;
    const groupIds = group.companies.map((c) => c.id);

    // Grupo atômico: limpeza de inteligência + reatribuições + escalares + soft-delete +
    // trilha COMPANY_MERGE commitam juntos ou sofrem rollback juntos.
    const merged = await runInTransaction(
      async (tx) => {
        // Serializa merges concorrentes da mesma organização (lock transacional, libera
        // no commit/rollback; mesmo padrão do merge de Lead). Sem ele, duas rodadas
        // simultâneas liam o mesmo grupo e a segunda mesclava sobre estado alterado.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`company-dedup:${organizationId}`}))`;

        // Revalidação anti-TOCTOU com dado fresco sob o lock: mesmos IDs, vivos, mesma
        // org e ainda formando UM grupo pelas regras atuais — senão pula o grupo inteiro.
        const fresh = (await prisma.company.findMany({
          where: { id: { in: groupIds }, organizationId, deletedAt: null },
          select: COMPANY_SELECT,
        })) as unknown as CompanyRecord[];
        const freshGroups = groupDuplicateCompanies(fresh);
        if (
          fresh.length !== groupIds.length ||
          freshGroups.length !== 1 ||
          freshGroups[0].companies.length !== groupIds.length
        ) {
          logger.warn(
            { organizationId, groupIds, matchedBy: group.matchedBy },
            'Grupo de empresas mudou desde a leitura inicial — merge pulado (anti-TOCTOU)',
          );
          return 0;
        }

        const [survivor, ...duplicates] = sortBySurvivorCriteria(
          fresh as Array<CompanyRecord & { enrichmentStatus: string; createdAt: Date }>,
        );
        const duplicateIds = duplicates.map((c) => c.id);
        const scalarPlan = planCompanyScalarMerge(survivor, duplicates);

        // Limpa a cadeia de Account Intelligence ANTES de mover Contact — ver doc da classe.
        const counts: Record<string, number> = {
          ...(await this.clearAccountIntelligence(organizationId, duplicateIds)),
        };

        // FIX-CODIGO-6/8-20261215: IDs das linhas por duplicado de origem (unmerge)
        // reatribuídas por relação na trilha COMPANY_MERGE, teto total de 5000 com flag
        // de truncamento — reconstrução/unmerge manual enquanto não existe MergeLog.
        // Note e EnrichmentLog não têm coluna organizationId própria (escopadas pelo pai).
        const MAX_REASSIGNED_IDS_IN_AUDIT = 5000;
        const delegates = companyRelationDelegates();
        const UNSCOPED_RELATIONS = COMPANY_DEDUP_UNSCOPED_RELATIONS;
        const reassignedIds: Record<string, Record<string, string[]>> = {};
        let reassignedIdsTotal = 0;
        let reassignedIdsTruncated = false;
        for (const [relation, delegate] of Object.entries(delegates)) {
          const where = UNSCOPED_RELATIONS.has(relation)
            ? { companyId: { in: duplicateIds } }
            : { companyId: { in: duplicateIds }, organizationId };
          if (!reassignedIdsTruncated) {
            const remaining = MAX_REASSIGNED_IDS_IN_AUDIT - reassignedIdsTotal;
            const rows = await delegate.findMany({
              where,
              select: { id: true, companyId: true },
              take: remaining + 1,
            });
            if (rows.length > remaining) reassignedIdsTruncated = true;
            const kept = rows.slice(0, remaining);
            for (const row of kept) {
              if (!row.companyId) continue;
              if (!reassignedIds[relation]) reassignedIds[relation] = {};
              if (!reassignedIds[relation][row.companyId]) {
                reassignedIds[relation][row.companyId] = [];
              }
              reassignedIds[relation][row.companyId].push(row.id);
            }
            reassignedIdsTotal += kept.length;
          }
          const result = await delegate.updateMany({
            where,
            data: { companyId: survivor.id },
          });
          counts[relation] = result?.count ?? 0;
        }
        if (Object.keys(scalarPlan.data).length > 0) {
          await prisma.company.update({
            where: { id: survivor.id },
            data: scalarPlan.data,
          });
        }

        // Soft-delete (Company está em auditableModels — deleteMany vira updateMany com
        // deletedAt/deletedBy/deleteReason + trilha em AuditLog, nunca remoção física).
        await prisma.company.deleteMany({
          where: { id: { in: duplicateIds }, organizationId },
        });

        // Trilha do merge na mesma transação: se ela falhar, o merge inteiro volta.
        await AuditService.log({
          action: 'COMPANY_MERGE',
          entity: 'Company',
          entityId: survivor.id,
          actorId: actor.userId,
          tenantId: organizationId,
          beforeState: {
            reason: 'company_deduplication',
            matchedBy: group.matchedBy,
            groupKey: group.key,
            survivor: snapshotCompany(survivor),
            duplicates: duplicates.map(snapshotCompany),
          },
          afterState: {
            survivorId: survivor.id,
            duplicateIds,
            filledFields: scalarPlan.filledFields,
            conflicts: scalarPlan.conflicts as unknown as Record<string, unknown>[],
            reassignmentCounts: counts,
            reassignedIds,
            reassignedIdsTruncated,
          },
        });

        logger.info(
          {
            organizationId,
            survivorId: survivor.id,
            duplicateIds,
            matchedBy: group.matchedBy,
            filledFields: scalarPlan.filledFields,
            conflictCount: scalarPlan.conflicts.length,
            reassignmentCounts: counts,
          },
          `Deduplicated ${duplicateIds.length} companies into survivor ${survivor.id} (org ${organizationId})`,
        );
        return duplicateIds.length;
      },
      { organizationId },
    );
    return merged;
  }

  private async findGroups(organizationId: string): Promise<CompanyGroup[]> {
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        const companies = (await prisma.company.findMany({
          where: { organizationId, deletedAt: null },
          select: COMPANY_GROUPING_SELECT,
        })) as unknown as CompanyRecord[];

        return groupDuplicateCompanies(companies);
      },
    );
  }

  /**
   * FIX-CODIGO-8-20261215: desfaz merge de Company a partir da trilha COMPANY_MERGE,
   * mesma transação/lock do merge. Guardas abortam sem escrever: trilha existe no
   * tenant, sem COMPANY_UNMERGE anterior, sobrevivente vivo, duplicados ainda
   * soft-deletados, trilha não truncada/com IDs por duplicado. Linhas que já não
   * apontam para o sobrevivente não são tocadas. NÃO restaura Account Intelligence
   * apagada no merge nem escalares preenchidos — declarado na trilha/retorno.
   */
  async executeCompanyUnmerge(
    organizationId: string,
    mergeAuditLogId: string,
  ): Promise<{
    survivorId: string;
    restoredDuplicateIds: string[];
    reassignmentCounts: Record<string, number>;
    accountIntelligenceRestored: false;
    scalarReverted: false;
  }> {
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        const mergeLog = await prisma.auditLog.findFirst({
          where: {
            id: mergeAuditLogId,
            tenantId: organizationId,
            action: 'COMPANY_MERGE',
            entity: 'Company',
          },
          select: { id: true, details: true },
        });
        if (!mergeLog) {
          throw new Error(
            `executeCompanyUnmerge: trilha COMPANY_MERGE ${mergeAuditLogId} não encontrada`,
          );
        }
        const plan = planCompanyUnmerge(mergeLog.details);

        return runInTransaction(
          async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`company-dedup:${organizationId}`}))`;

            const priorUnmerge = await prisma.auditLog.findFirst({
              where: {
                tenantId: organizationId,
                action: 'COMPANY_UNMERGE',
                entity: 'Company',
                details: { contains: mergeAuditLogId },
              },
              select: { id: true },
            });
            if (priorUnmerge) throw new Error('executeCompanyUnmerge: merge já desfeito');

            const companies = await prisma.company.findMany({
              where: { id: { in: [plan.survivorId, ...plan.duplicateIds] }, organizationId },
              select: { id: true, deletedAt: true },
            });
            const byId = new Map(companies.map((c) => [c.id, c]));
            if (!byId.get(plan.survivorId) || byId.get(plan.survivorId)?.deletedAt) {
              throw new Error('executeCompanyUnmerge: sobrevivente ausente ou deletado');
            }
            for (const duplicateId of plan.duplicateIds) {
              if (!byId.get(duplicateId)?.deletedAt) {
                throw new Error(
                  `executeCompanyUnmerge: duplicado ${duplicateId} ausente ou já restaurado`,
                );
              }
            }

            const counts: Record<string, number> = {};
            const delegates = companyRelationDelegates();
            for (const [relation, byDuplicate] of Object.entries(plan.reassignedIds)) {
              const delegate = delegates[relation];
              if (!delegate) continue;
              let relationCount = 0;
              for (const [duplicateId, ids] of Object.entries(byDuplicate)) {
                if (ids.length === 0) continue;
                const where = COMPANY_DEDUP_UNSCOPED_RELATIONS.has(relation)
                  ? { id: { in: ids }, companyId: plan.survivorId }
                  : { id: { in: ids }, companyId: plan.survivorId, organizationId };
                const result = await delegate.updateMany({
                  where,
                  data: { companyId: duplicateId },
                });
                relationCount += result?.count ?? 0;
              }
              counts[relation] = relationCount;
            }

            await prisma.company.updateMany({
              where: { id: { in: plan.duplicateIds }, organizationId },
              data: { deletedAt: null, deletedBy: null, deleteReason: null },
            });

            await AuditService.log({
              action: 'COMPANY_UNMERGE',
              entity: 'Company',
              entityId: plan.survivorId,
              actorId: priorContext?.userId,
              tenantId: organizationId,
              beforeState: { mergeAuditLogId },
              afterState: {
                mergeAuditLogId,
                survivorId: plan.survivorId,
                restoredDuplicateIds: plan.duplicateIds,
                reassignmentCounts: counts,
                accountIntelligenceRestored: false,
                scalarReverted: false,
              },
            });

            return {
              survivorId: plan.survivorId,
              restoredDuplicateIds: plan.duplicateIds,
              reassignmentCounts: counts,
              accountIntelligenceRestored: false as const,
              scalarReverted: false as const,
            };
          },
          { organizationId },
        );
      },
    );
  }

  /** Mesmo agrupamento do merge, só leitura — usado pela UI antes da confirmação. */
  async previewDuplicates(
    organizationId: string,
    options: { maxGroups?: number } = {},
  ): Promise<{
    /** Total de grupos duplicados encontrados (antes do teto de exibição). */
    totalGroups: number;
    /** Grupos além do teto — mesclar os exibidos e recarregar mostra os próximos. */
    groupsRemaining: number;
    groups: Array<{
      key: string;
      matchedBy: 'cnpj' | 'tradeName' | 'mixed';
      survivorId: string;
      duplicateIds: string[];
      companies: Array<{
        id: string;
        legalName: string;
        tradeName: string;
        cnpj: string | null;
        enrichmentStatus: string;
        createdAt: Date;
      }>;
    }>;
  }> {
    // Teto de exibição do preview (paridade Lead FIX-CODIGO-9): default 100, clamp
    // 1..500, mesmo teto do merge. Base muito suja não devolve payload ilimitado; o
    // merge confirmado só processa os grupos exibidos de qualquer forma.
    const maxGroups = Math.min(
      COMPANY_DEDUP_HARD_MAX_GROUPS,
      Math.max(1, Math.floor(options.maxGroups ?? COMPANY_DEDUP_DEFAULT_MAX_GROUPS)),
    );
    const rawGroups = await this.findGroups(organizationId);
    const totalGroups = rawGroups.length;
    const groups = rawGroups.slice(0, maxGroups).map((g) => {
      const [survivor] = sortBySurvivorCriteria(
        g.companies as Array<CompanyRecord & { enrichmentStatus: string; createdAt: Date }>,
      );
      return {
        key: g.key,
        matchedBy: g.matchedBy,
        survivorId: survivor.id,
        duplicateIds: g.companies.filter((c) => c.id !== survivor.id).map((c) => c.id),
        companies: g.companies as Array<{
          id: string;
          legalName: string;
          tradeName: string;
          cnpj: string | null;
          enrichmentStatus: string;
          createdAt: Date;
        }>,
      };
    });
    return { groups, totalGroups, groupsRemaining: totalGroups - groups.length };
  }

  /** Executa o merge dos grupos encontrados (confirmados/teto quando informados). Destrutivo (soft-delete) — chame depois de preview. */
  async deduplicate(
    organizationId: string,
    options: CompanyDeduplicationOptions = {},
  ): Promise<CompanyDeduplicationResult> {
    const priorContext = requestContext.getStore();
    return requestContext.run(
      { tenantId: organizationId, userId: priorContext?.userId, role: priorContext?.role },
      async () => {
        try {
          if (options.confirmedGroups && options.confirmedGroups.length === 0) {
            return {
              merged: 0,
              groups: 0,
              groupsProcessed: 0,
              groupsSkippedStale: 0,
              groupsRemaining: 0,
            };
          }
          const maxGroups = Math.min(
            COMPANY_DEDUP_HARD_MAX_GROUPS,
            Math.max(1, Math.floor(options.maxGroups ?? COMPANY_DEDUP_DEFAULT_MAX_GROUPS)),
          );
          const allGroups = await this.findGroups(organizationId);

          let groupsSkippedStale = 0;
          let eligible = allGroups;
          if (options.confirmedGroups) {
            const confirmedKey = (survivorId: string, duplicateIds: string[]) =>
              `${survivorId}|${[...duplicateIds].sort().join(',')}`;
            const confirmedKeys = new Set(
              options.confirmedGroups.map((g) => confirmedKey(g.survivorId, g.duplicateIds)),
            );
            eligible = allGroups.filter((group) => {
              const [survivor] = sortBySurvivorCriteria(
                group.companies as Array<
                  CompanyRecord & { enrichmentStatus: string; createdAt: Date }
                >,
              );
              const duplicateIds = group.companies
                .filter((c) => c.id !== survivor.id)
                .map((c) => c.id);
              return confirmedKeys.has(confirmedKey(survivor.id, duplicateIds));
            });
            groupsSkippedStale = options.confirmedGroups.length - eligible.length;
          }

          const batch = eligible.slice(0, maxGroups);
          const groupsRemaining = eligible.length - batch.length;
          let merged = 0;
          let groupsProcessed = 0;
          for (const group of batch) {
            const groupMerged = await this.mergeGroup(organizationId, group, {
              userId: priorContext?.userId,
              role: priorContext?.role,
            });
            merged += groupMerged;
            if (groupMerged > 0) groupsProcessed += 1;
            else groupsSkippedStale += 1;
          }
          return {
            merged,
            groups: batch.length,
            groupsProcessed,
            groupsSkippedStale,
            groupsRemaining,
          };
        } catch (error: any) {
          logger.error({ err: error, organizationId }, 'Falha na deduplicação de empresas');
          throw error;
        }
      },
    );
  }
}
