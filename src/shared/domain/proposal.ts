/**
 * Entrega 5 (parte 1) — proposta versionada, com histórico de versões e rastro de quem alterou o
 * quê. `.agents/prompts/17-cadencia-ciclo-receita.md`: "`CrmCommercialDocument`, `CrmProduct` e
 * `CrmDealItem` já existem no schema — comece por eles, não por um modelo novo."
 *
 * Este módulo não recria `CrmCommercialDocument` — assume que ele já existe (dono: schema
 * aprovado pelo Agente 01, hoje sem versionamento) e modela só o que falta: uma versão é uma
 * fotografia imutável do documento em um instante, e `nextVersionNumber` é a única forma
 * permitida de avançar o histórico (nunca sobrescrever uma versão existente).
 *
 * Movido de `src/features/cadence/domain/proposal.ts` para `src/shared/domain/` (dependency-
 * cruiser ITEM-13): módulo puro (zero imports), escrito pelo dono de `cadence` mas consumido só
 * por `crm360` (`PrismaCrm360Repository.ts`) — nunca por `cadence` fora dos testes. Conteúdo
 * idêntico ao original — só a localização mudou.
 */

export interface ProposalLineItem {
  name: string;
  sku: string | null;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  taxPercent: number;
  total: number;
}

/** Espelha os campos monetários/de conteúdo de `CrmCommercialDocument` que fazem sentido versionar — não os campos operacionais (status, publicToken). */
export interface ProposalSnapshot {
  title: string;
  currency: string;
  lineItems: ProposalLineItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  notes: string | null;
  terms: string | null;
}

export interface ProposalVersion {
  id: string;
  documentId: string;
  versionNumber: number;
  snapshot: ProposalSnapshot;
  changedBy: string | null;
  changeReason: string | null;
  createdAt: Date;
}

/** Recalcula o total a partir dos itens — a mesma disciplina de nunca confiar num total "informado" sem recomputar (evita divergência silenciosa entre itens e total exibido). */
export function computeLineItemTotal(
  item: Pick<ProposalLineItem, 'quantity' | 'unitPrice' | 'discountPercent' | 'taxPercent'>,
): number {
  const gross = item.quantity * item.unitPrice;
  const afterDiscount = gross * (1 - item.discountPercent / 100);
  const afterTax = afterDiscount * (1 + item.taxPercent / 100);
  return Math.round(afterTax * 100) / 100;
}

export function computeSnapshotTotals(lineItems: ProposalLineItem[]): {
  subtotal: number;
  total: number;
} {
  const subtotal =
    Math.round(lineItems.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) * 100) /
    100;
  const total =
    Math.round(lineItems.reduce((sum, item) => sum + computeLineItemTotal(item), 0) * 100) / 100;
  return { subtotal, total };
}

/** Próximo número de versão — sempre o maior existente + 1, nunca reaproveitado mesmo se versões intermediárias forem removidas (auditoria não pode ter ambiguidade). */
export function nextVersionNumber(existingVersions: ProposalVersion[]): number {
  if (existingVersions.length === 0) return 1;
  return Math.max(...existingVersions.map((v) => v.versionNumber)) + 1;
}

export interface CreateProposalVersionInput {
  documentId: string;
  snapshot: ProposalSnapshot;
  changedBy: string | null;
  changeReason: string | null;
}

/**
 * FIX-CRM-RECEITA-21: cópia de PDF/planilha/página traz campo máquina/rótulo
 * em largura total ou com zero-width — moeda/SKU/título gravavam incasáveis
 * no histórico imutável da versão (agrupamento por moeda e busca por SKU
 * nunca achavam a proposta) e ator/motivo só-invisível passavam como
 * presentes. NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen
 * suave saem antes de gravar; acento/caixa do rótulo são preservados e
 * só-invisível vale como ausente. Nota/termo são texto livre: grafia
 * preservada, só-invisível vira `null`.
 */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function cleanCopyNullable(value: string | null): string | null {
  // Chamador direto pode omitir o campo (undefined em runtime): vale como ausente.
  if (value === null || value === undefined) return null;
  const clean = cleanCopyText(value);
  return clean === '' ? null : clean;
}

function cleanFreeTextNullable(value: string | null): string | null {
  if (value === null || value === undefined) return null;
  return cleanCopyText(value) === '' ? null : value.trim();
}

function cleanSnapshot(snapshot: ProposalSnapshot): ProposalSnapshot {
  return {
    ...snapshot,
    title: cleanCopyText(snapshot.title),
    currency: cleanCopyText(snapshot.currency),
    lineItems: snapshot.lineItems.map((item) => ({
      ...item,
      name: cleanCopyText(item.name),
      sku: cleanCopyNullable(item.sku),
    })),
    notes: cleanFreeTextNullable(snapshot.notes),
    terms: cleanFreeTextNullable(snapshot.terms),
  };
}

/** Cria a estrutura da próxima versão (sem `id`/`createdAt` — atribuídos pelo repositório real). O histórico nunca é mutado: cada chamada é sempre um novo registro. */
export function draftNextProposalVersion(
  existingVersions: ProposalVersion[],
  input: CreateProposalVersionInput,
): Omit<ProposalVersion, 'id' | 'createdAt'> {
  return {
    documentId: cleanCopyText(input.documentId),
    versionNumber: nextVersionNumber(existingVersions),
    snapshot: cleanSnapshot(input.snapshot),
    changedBy: cleanCopyNullable(input.changedBy),
    changeReason: cleanCopyNullable(input.changeReason),
  };
}

/** Diferença legível entre duas versões — só os campos monetários/de itens, para exibir "o que mudou" no histórico sem reprocessar o snapshot inteiro na UI. */
export interface ProposalVersionDiff {
  totalChanged: boolean;
  previousTotal: number | null;
  newTotal: number;
  itemCountChanged: boolean;
}

export function diffProposalVersions(
  previous: ProposalVersion | null,
  next: ProposalVersion,
): ProposalVersionDiff {
  return {
    totalChanged: previous ? previous.snapshot.total !== next.snapshot.total : true,
    previousTotal: previous?.snapshot.total ?? null,
    newTotal: next.snapshot.total,
    itemCountChanged: previous
      ? previous.snapshot.lineItems.length !== next.snapshot.lineItems.length
      : true,
  };
}
