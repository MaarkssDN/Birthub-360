import { Prisma } from '@prisma/client';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { CrmDealItemInput, CrmProductInput } from '../crm360.schema.js';
import type { CrmDealItem, CrmProduct } from '../crm360.types.js';
import { calculateItem, roundMoney } from './crm360Calculations.js';
import { assertDiscountAuthorityWithinTransaction } from './PrismaDiscountAuthorityGuard.js';

/**
 * Sub-repositório de catálogo e itens de negócio do CRM360, extraído de
 * `PrismaCrm360Repository.ts` na refatoração de hotspot (Onda 3, handoff 00→04).
 * Agrupa `listProducts`/`createProduct` (catálogo `CrmProduct`) e
 * `getDealItems`/`addDealItem`/`removeDealItem` (itens `CrmDealItem` + recomposição de
 * `Lead.amount`), incluindo a trava transacional de alçada de desconto (RN-CRM-02).
 * `PrismaCrm360Repository` delega para cá — nenhum comportamento foi alterado.
 */
/** Mesmo teto de `leadSchema.amount` (src/lib/zod.ts) e de LeadInput.amount no OpenAPI. */
const MAX_DEAL_AMOUNT = 1e15;

/**
 * FIX-CRM-RECEITA-24 — artefato de cópia (PDF/planilha/página) traz identificador/rótulo em
 * largura total ou com zero-width: NFKC dobra fullwidth/NBSP para ASCII e zero-width/BOM/hífen
 * suave saem, então a variante casa a forma limpa; só-invisível vale como ausente. Sem isso,
 * tenant/lead/produto/item em variante consultavam fantasma (404 falso, lista vazia, remoção
 * que não remove e `Lead.amount` recalculado sobre o nada) e nome/SKU/tipo/moeda em variante
 * gravavam incasáveis no catálogo e nos itens que alimentam `Lead.amount`.
 */
function cleanCopyText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
    .trim();
}

function requireCopyText(value: unknown, label: string): string {
  const cleaned = cleanCopyText(value);
  if (!cleaned) throw new AppError(`${label} é obrigatório e inválido.`, 400);
  return cleaned;
}

function cleanOptionalCopyText(value: unknown): string | null {
  const cleaned = cleanCopyText(value);
  return cleaned || null;
}

/** Texto livre: grafia (inclusive fullwidth) preservada, só o invisível sai. */
function cleanFreeText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u200b-\u200d\ufeff\u00ad]/g, '').trim();
  return cleaned || null;
}

function cleanCustomFieldKeys(
  customFields: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!customFields) return null;
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(customFields)) {
    const cleanKey = cleanCopyText(key);
    if (cleanKey && !(cleanKey in cleaned)) cleaned[cleanKey] = value;
  }
  return cleaned;
}

/**
 * FIX-CRM-RECEITA-42 — soft-delete fora de catálogo/itens: produto excluído seguia
 * listável/vinculável e item excluído seguia somando no aggregate que alimenta
 * `Lead.amount`; lead excluído ainda recebia item e amount novo. Toda
 * consulta/aggregate/escrita filtra `deletedAt: null`.
 */
export class PrismaCrmDealItemsRepository {
  async listProducts(organizationId: string, search?: string): Promise<CrmProduct[]> {
    const orgId = requireCopyText(organizationId, 'organizationId');
    const cleanSearch = cleanCopyText(search);
    const products = await prisma.crmProduct.findMany({
      where: {
        organizationId: orgId,
        active: true,
        deletedAt: null,
        ...(cleanSearch
          ? {
              OR: [
                { name: { contains: cleanSearch, mode: 'insensitive' } },
                { sku: { contains: cleanSearch, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { name: 'asc' },
    });
    return products.map((p) => ({
      ...p,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
    })) as unknown as CrmProduct[];
  }

  async createProduct(organizationId: string, data: CrmProductInput): Promise<CrmProduct> {
    const orgId = requireCopyText(organizationId, 'organizationId');
    const { customFields, currency, name, sku, type, category, unit, description, ...restData } =
      data;
    const cleanType = cleanCopyText(type);
    if (cleanType !== 'Produto' && cleanType !== 'Servico') {
      throw new AppError('type é obrigatório e inválido.', 400);
    }
    const cleanCurrency = cleanCopyText(currency).toUpperCase();
    if (!/^[A-Z]{3}$/.test(cleanCurrency)) {
      throw new AppError('currency é obrigatório e inválido.', 400);
    }
    const cleanCustomFields = cleanCustomFieldKeys(customFields);
    const product = await prisma.crmProduct.create({
      data: {
        ...restData,
        name: requireCopyText(name, 'name'),
        description: cleanFreeText(description),
        sku: cleanOptionalCopyText(sku),
        type: cleanType,
        category: cleanOptionalCopyText(category),
        unit: requireCopyText(unit, 'unit'),
        currency: cleanCurrency,
        organizationId: orgId,
        customFields: cleanCustomFields
          ? (cleanCustomFields as Prisma.InputJsonValue)
          : Prisma.JsonNull,
      },
    });
    return {
      ...product,
      createdAt: product.createdAt.toISOString(),
      updatedAt: product.updatedAt.toISOString(),
    } as unknown as CrmProduct;
  }

  async getDealItems(organizationId: string, leadId: string): Promise<CrmDealItem[]> {
    const items = await prisma.crmDealItem.findMany({
      where: {
        organizationId: requireCopyText(organizationId, 'organizationId'),
        leadId: requireCopyText(leadId, 'leadId'),
        deletedAt: null,
      },
      include: { product: true },
      orderBy: { sortOrder: 'asc' },
    });
    return items as unknown as CrmDealItem[];
  }

  async addDealItem(
    organizationId: string,
    leadId: string,
    input: CrmDealItemInput,
    actorUserId?: string,
  ): Promise<CrmDealItem> {
    const orgId = requireCopyText(organizationId, 'organizationId');
    const cleanLeadId = requireCopyText(leadId, 'leadId');
    const cleanActorUserId = actorUserId ? cleanCopyText(actorUserId) || undefined : undefined;
    const calculated = calculateItem({
      ...input,
      productId: cleanOptionalCopyText(input.productId),
      name: requireCopyText(input.name, 'name'),
      sku: cleanOptionalCopyText(input.sku),
    });

    // RN-CRM-02 (trava transacional da alçada de desconto — continuação do handoff
    // `.agents/handoffs/onda-00/04-para-00-alcada-desconto-deal-items.md`): `CrmDealItem` tem
    // `discountPercent` por item e persiste o valor que alimenta `Lead.amount`, então um CLOSER
    // podia conceder desconto arbitrário fora da alçada. A mesma guarda dos documentos comerciais
    // é reutilizada aqui, avaliando o item isolado: como cada item só pode ser criado (não há
    // update de item) e o desconto efetivo do negócio é a média ponderada dos itens, um teto por
    // item já impede que adições sucessivas produzam desconto agregado acima da alçada — itens
    // acima dela só podem nascer de papéis com alçada maior (GESTOR/ADMIN). Tudo dentro de UM
    // `runInTransaction`: ou a trava reprova (403, nada persiste) ou item + soma de `Lead.amount`
    // comitam juntos.
    return runInTransaction(
      async (tx) => {
        // Tenancy (handoff 01A→04, onda-paralela-8): `productId` vinha do body sem checar se o
        // CrmProduct pertence ao tenant — o item gravava um vínculo cross-tenant e o
        // `include: { product: true }` devolvia o produto estrangeiro na resposta. O `leadId` já
        // é coberto pelo `tx.lead.update({ where: { id, organizationId } })` abaixo (P2025
        // reverte a transação inteira), mas o produto não tinha nenhuma checagem.
        // Lead inexistente/de outra organização: sem esta checagem o `create` abaixo violava a FK
        // (P2003 → 500) antes de o `lead.update` poder responder 404. Filtro por tenant mantido.
        const lead = await tx.lead.findFirst({
          where: { id: cleanLeadId, organizationId: orgId, deletedAt: null },
          where: { id: cleanLeadId, organizationId: orgId },
          select: { id: true },
        });
        if (!lead) throw new AppError('Negócio não encontrado.', 404);

        if (calculated.productId) {
          const product = await tx.crmProduct.findFirst({
            where: { id: calculated.productId, organizationId: orgId, deletedAt: null },
            where: { id: calculated.productId, organizationId: orgId },
            select: { id: true },
          });
          if (!product) throw new AppError('Produto vinculado não encontrado.', 404);
        }

        await assertDiscountAuthorityWithinTransaction(tx, {
          organizationId: orgId,
          actorUserId: cleanActorUserId,
          lineItems: [calculated],
        });

        const item = await tx.crmDealItem.create({
          data: { ...calculated, organizationId: orgId, leadId: cleanLeadId },
          include: { product: true },
        });

        const aggregate = await tx.crmDealItem.aggregate({
          where: { organizationId: orgId, leadId: cleanLeadId, deletedAt: null },
          where: { organizationId: orgId, leadId: cleanLeadId },
          _sum: { total: true },
        });
        // Lead.amount é o total do negócio e precisa respeitar o teto do contrato (LeadInput.amount ≤
        // 1e15): itens somados acima disso gravavam um amount fora do OpenAPI. Lança dentro da
        // transação → o item não persiste.
        const newAmount = roundMoney(aggregate._sum.total ?? 0);
        if (!Number.isFinite(newAmount) || newAmount > MAX_DEAL_AMOUNT) {
          throw new AppError('O total do negócio excede o limite permitido.', 400);
        }
        await tx.lead.update({
          where: { id: cleanLeadId, organizationId: orgId, deletedAt: null },
          where: { id: cleanLeadId, organizationId: orgId },
          data: { amount: newAmount },
        });

        return item as unknown as CrmDealItem;
      },
      { organizationId: orgId },
    );
  }

  async removeDealItem(organizationId: string, leadId: string, itemId: string): Promise<void> {
    const orgId = requireCopyText(organizationId, 'organizationId');
    const cleanLeadId = requireCopyText(leadId, 'leadId');
    const cleanItemId = requireCopyText(itemId, 'itemId');
    await prisma.crmDealItem.deleteMany({
      where: { id: cleanItemId, leadId: cleanLeadId, organizationId: orgId },
    });

    const aggregate = await prisma.crmDealItem.aggregate({
      where: { organizationId: orgId, leadId: cleanLeadId, deletedAt: null },
      _sum: { total: true },
    });
    await prisma.lead.update({
      where: { id: cleanLeadId, organizationId: orgId, deletedAt: null },
      where: { organizationId: orgId, leadId: cleanLeadId },
      where: { id: cleanLeadId, organizationId: orgId },
      data: { amount: roundMoney(aggregate._sum.total ?? 0) },
    });
  }
}
