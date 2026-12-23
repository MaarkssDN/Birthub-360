/**
 * FIX-CRM-RECEITA-24 — fronteira do `PrismaCrmDealItemsRepository` (catálogo + itens do
 * negócio) com artefato de cópia: tenant/lead/produto/item em largura total ou com
 * zero-width consultavam fantasma (404 falso / lista vazia / remoção que não remove),
 * nome/SKU/tipo/moeda em variante gravavam incasáveis e só-invisível passava como presente.
 * Harness in-memory no padrão de `dealItemDiscountAuthority.test.ts`.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  interface ProductRow {
    id: string;
    organizationId: string;
    name: string;
    sku: string | null;
    type: string;
    category: string | null;
    unit: string;
    currency: string;
    active: boolean;
    createdAt: Date;
    updatedAt: Date;
    [key: string]: unknown;
  }
  interface ItemRow {
    id: string;
    organizationId: string;
    leadId: string;
    productId: string | null;
    name: string;
    sku: string | null;
    total: number;
    sortOrder: number;
    product: null;
    [key: string]: unknown;
  }
  const state = {
    products: [] as ProductRow[],
    items: [] as ItemRow[],
    leads: new Map<string, { id: string; organizationId: string; amount: number }>(),
    users: new Map<string, { id: string; organizationId: string; role: string }>(),
    settings: [] as Array<{ organizationId: string; userId: string | null; key: string; value: unknown }>,
    seq: 0,
  };

  const leadApi = {
    async findFirst(args: { where: { id: string; organizationId: string } }) {
      const lead = state.leads.get(args.where.id);
      return lead && lead.organizationId === args.where.organizationId ? { id: lead.id } : null;
    },
    async update(args: { where: { id: string; organizationId: string }; data: { amount?: number } }) {
      const lead = state.leads.get(args.where.id);
      if (!lead || lead.organizationId !== args.where.organizationId) {
        const err = new Error('P2025: lead não encontrado') as Error & { code?: string };
        err.code = 'P2025';
        throw err;
      }
      if (args.data.amount !== undefined) lead.amount = args.data.amount;
      return lead;
    },
  };
  const itemApi = {
    async findMany(args: { where: { organizationId: string; leadId: string } }) {
      return state.items.filter(
        (i) => i.organizationId === args.where.organizationId && i.leadId === args.where.leadId,
      );
    },
    async create(args: { data: Record<string, unknown> }) {
      const item = {
        id: `item-${++state.seq}`,
        product: null,
        productId: null,
        sku: null,
        sortOrder: 0,
        ...args.data,
      } as ItemRow;
      state.items.push(item);
      return item;
    },
    async deleteMany(args: { where: { id: string; leadId: string; organizationId: string } }) {
      const before = state.items.length;
      state.items = state.items.filter(
        (i) =>
          !(
            i.id === args.where.id &&
            i.leadId === args.where.leadId &&
            i.organizationId === args.where.organizationId
          ),
      );
      return { count: before - state.items.length };
    },
    async aggregate(args: { where: { organizationId: string; leadId: string } }) {
      const total = state.items
        .filter((i) => i.organizationId === args.where.organizationId && i.leadId === args.where.leadId)
        .reduce((acc, i) => acc + i.total, 0);
      return { _sum: { total } };
    },
  };
  const productApi = {
    async findFirst(args: { where: { id: string; organizationId: string } }) {
      const p = state.products.find(
        (x) => x.id === args.where.id && x.organizationId === args.where.organizationId,
      );
      return p ? { id: p.id } : null;
    },
    async findMany(args: {
      where: {
        organizationId: string;
        active: boolean;
        OR?: Array<Record<string, { contains: string }>>;
      };
    }) {
      return state.products.filter((p) => {
        if (p.organizationId !== args.where.organizationId || p.active !== args.where.active)
          return false;
        if (!args.where.OR) return true;
        return args.where.OR.some((cond) => {
          const [field, filter] = Object.entries(cond)[0];
          const value = p[field];
          return (
            typeof value === 'string' &&
            value.toLowerCase().includes(filter.contains.toLowerCase())
          );
        });
      });
    },
    async create(args: { data: Record<string, unknown> }) {
      const product = {
        id: `prod-${++state.seq}`,
        sku: null,
        category: null,
        active: true,
        createdAt: new Date('2026-12-20T00:00:00Z'),
        updatedAt: new Date('2026-12-20T00:00:00Z'),
        ...args.data,
      } as ProductRow;
      state.products.push(product);
      return product;
    },
  };

  function makeTx() {
    return {
      user: {
        async findFirst(args: { where: { id: string; organizationId: string } }) {
          const u = state.users.get(args.where.id);
          if (!u || u.organizationId !== args.where.organizationId) return null;
          return { role: u.role };
        },
      },
      setting: {
        async findMany(args: { where: { organizationId: string; key: string } }) {
          return state.settings.filter(
            (s) => s.organizationId === args.where.organizationId && s.key === args.where.key,
          );
        },
      },
      crmProduct: productApi,
      crmDealItem: itemApi,
      lead: leadApi,
    };
  }

  return { state, makeTx, prisma: { crmProduct: productApi, crmDealItem: itemApi, lead: leadApi } };
});

vi.mock('../../../../../src/lib/prisma.js', () => ({
  prisma: h.prisma,
  isInActiveTransaction: () => false,
  runInTransaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(h.makeTx()),
}));

const { PrismaCrmDealItemsRepository } = await import(
  '../../../../../src/features/crm360/infra/PrismaCrmDealItemsRepository.js'
);

const ORG = 'org-1';
const LEAD = 'lead-1';
const repo = new PrismaCrmDealItemsRepository();

const productInput = (over: Record<string, unknown> = {}) =>
  ({
    name: 'Consultoria',
    sku: 'SKU-1',
    type: 'Servico',
    category: 'Serviços',
    unit: 'un',
    price: 1000,
    currency: 'BRL',
    taxPercent: 0,
    active: true,
    ...over,
  }) as never;

const itemInput = (over: Record<string, unknown> = {}) =>
  ({
    name: 'Consultoria',
    sku: 'SKU-1',
    quantity: 1,
    unitPrice: 1000,
    discountPercent: 0,
    taxPercent: 0,
    sortOrder: 0,
    ...over,
  }) as never;

beforeEach(() => {
  h.state.products.length = 0;
  h.state.items.length = 0;
  h.state.leads.clear();
  h.state.users.clear();
  h.state.settings.length = 0;
  h.state.seq = 0;
  h.state.leads.set(LEAD, { id: LEAD, organizationId: ORG, amount: 0 });
  h.state.users.set('user-admin', { id: 'user-admin', organizationId: ORG, role: 'ADMIN' });
  h.state.products.push({
    id: 'prod-1',
    organizationId: ORG,
    name: 'Consultoria',
    sku: 'SKU-1',
    type: 'Servico',
    category: 'Serviços',
    unit: 'un',
    currency: 'BRL',
    active: true,
    createdAt: new Date('2026-12-20T00:00:00Z'),
    updatedAt: new Date('2026-12-20T00:00:00Z'),
  });
});

describe('FIX-CRM-RECEITA-24 — itens/catálogo sem id invisível ou fullwidth mascarado', () => {
  it('addDealItem com tenant/lead/produto/nome/SKU/ator em variante grava limpo e soma amount', async () => {
    const item = await repo.addDealItem(
      'ｏｒｇ-１\ufeff',
      'ｌｅａｄ-１\u200b',
      itemInput({ productId: 'ｐｒｏｄ-１', name: 'Ｃｏｎｓｕｌｔｏｒｉａ\u200b', sku: 'ＳＫＵ-１' }),
      'ｕｓｅｒ-ａｄｍｉｎ',
    );

    expect(item).toMatchObject({
      organizationId: ORG,
      leadId: LEAD,
      productId: 'prod-1',
      name: 'Consultoria',
      sku: 'SKU-1',
    });
    expect(h.state.leads.get(LEAD)?.amount).toBe(1000);
  });

  it('addDealItem com tenant ou nome só-invisível é 400 sem gravar; productId/sku só-invisível viram null', async () => {
    await expect(repo.addDealItem('\u200b\ufeff', LEAD, itemInput(), 'user-admin')).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      repo.addDealItem(ORG, LEAD, itemInput({ name: '\u200b\ufeff' }), 'user-admin'),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(h.state.items).toHaveLength(0);

    const item = await repo.addDealItem(
      ORG,
      LEAD,
      itemInput({ productId: '\u200b', sku: '\ufeff' }),
      'user-admin',
    );
    expect(item).toMatchObject({ productId: null, sku: null });
  });

  it('catálogo: busca e criação em variante casam a forma limpa; busca só-invisível não filtra', async () => {
    const found = await repo.listProducts('ｏｒｇ-１', 'ＳＫＵ\u200b-１');
    expect(found.map((p) => p.id)).toEqual(['prod-1']);

    const unfiltered = await repo.listProducts(ORG, '\u200b\ufeff');
    expect(unfiltered.map((p) => p.id)).toEqual(['prod-1']);

    const created = await repo.createProduct(
      'ｏｒｇ-１\u200b',
      productInput({
        name: 'Ｉｍｐｌａｎｔａｃａｏ',
        sku: 'ＳＫＵ-２',
        type: 'Ｓｅｒｖｉｃｏ',
        category: 'Ｓｅｒｖｉｃｏｓ',
        unit: 'ｈ',
        currency: 'ｂｒｌ',
      }),
    );
    expect(created).toMatchObject({
      organizationId: ORG,
      name: 'Implantacao',
      sku: 'SKU-2',
      type: 'Servico',
      category: 'Servicos',
      unit: 'h',
      currency: 'BRL',
    });

    await expect(repo.listProducts('\u200b')).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      repo.createProduct(ORG, productInput({ name: '\u200b\ufeff' })),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('getDealItems/removeDealItem em variante acham o item e recalculam amount', async () => {
    await repo.addDealItem(ORG, LEAD, itemInput(), 'user-admin');
    const itemId = h.state.items[0].id;

    const listed = await repo.getDealItems('ｏｒｇ-１', 'ｌｅａｄ-１\u200b');
    expect(listed.map((i) => i.id)).toEqual([itemId]);

    const fullwidthItemId = itemId.replace(/[a-z0-9]/g, (c) =>
      String.fromCharCode(c.charCodeAt(0) + 0xfee0),
    );
    await repo.removeDealItem('ｏｒｇ-１\ufeff', 'ｌｅａｄ-１', `${fullwidthItemId}\u200b`);
    expect(h.state.items).toHaveLength(0);
    expect(h.state.leads.get(LEAD)?.amount).toBe(0);

    await expect(repo.removeDealItem(ORG, LEAD, '\u200b\ufeff')).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});
