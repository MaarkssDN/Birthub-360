/**
 * FIX-CRM-RECEITA-22 — a trava transacional de alçada (RN-CRM-02) recebia
 * tenant/ator crus: cópia de PDF/planilha/página ou chamador interno/IA com
 * `organizationId`/`actorUserId` em largura total ou com zero-width consultava
 * tenant/ator fantasma, caía nos thresholds default (possivelmente mais
 * frouxos que os da org) e na menor alçada — desconto acima da governança
 * configurada passava, e GESTOR legítimo era bloqueado em falso. Tenant
 * só-invisível ainda liberava pelo default. A fronteira limpa os ids, a
 * linha organizacional de thresholds com `userId` só-invisível vale como
 * org-wide e tenant sem forma real é erro visível sem consultar.
 */
import { describe, expect, it } from 'vitest';
import { assertDiscountAuthorityWithinTransaction } from '../../../../../src/features/crm360/infra/PrismaDiscountAuthorityGuard.js';

const ORG = 'org-1';
const item = (discountPercent: number) => [{ quantity: 1, unitPrice: 1000, discountPercent }];

function makeTx() {
  const calls = {
    user: [] as Array<{ id: string; organizationId: string }>,
    setting: [] as Array<{ organizationId: string; key: string }>,
  };
  const users = new Map([
    ['user-gestor', { id: 'user-gestor', organizationId: ORG, role: 'GESTOR' }],
    ['user-closer', { id: 'user-closer', organizationId: ORG, role: 'CLOSER' }],
  ]);
  const settings: Array<{
    organizationId: string;
    userId: string | null;
    key: string;
    value: unknown;
  }> = [];
  const tx = {
    user: {
      async findFirst(args: { where: { id: string; organizationId: string } }) {
        calls.user.push(args.where);
        const user = users.get(args.where.id);
        return user && user.organizationId === args.where.organizationId
          ? { role: user.role }
          : null;
      },
    },
    setting: {
      async findMany(args: { where: { organizationId: string; key: string } }) {
        calls.setting.push(args.where);
        return settings.filter(
          (s) => s.organizationId === args.where.organizationId && s.key === args.where.key,
        );
      },
    },
  };
  return { tx: tx as never, calls, settings };
}

describe('FIX-CRM-RECEITA-22 — trava de alçada sem tenant/ator invisível ou fullwidth', () => {
  it('tenant copiado consulta thresholds da org real, não o default frouxo', async () => {
    const { tx, calls, settings } = makeTx();
    settings.push({
      organizationId: ORG,
      userId: null,
      key: 'approval_thresholds',
      value: { closerMaxPercent: 5, managerMaxPercent: 8 },
    });

    await expect(
      assertDiscountAuthorityWithinTransaction(tx, {
        organizationId: 'ｏｒｇ-１\ufeff',
        actorUserId: 'user-gestor',
        lineItems: item(9),
      }),
    ).rejects.toMatchObject({ statusCode: 403, details: { limitPercent: 8 } });
    expect(calls.user).toEqual([{ id: 'user-gestor', organizationId: ORG }]);
    expect(calls.setting).toEqual([{ organizationId: ORG, key: 'approval_thresholds' }]);
  });

  it('ator copiado casa o GESTOR real e usa a alçada dele', async () => {
    const { tx, calls } = makeTx();

    await expect(
      assertDiscountAuthorityWithinTransaction(tx, {
        organizationId: ORG,
        actorUserId: 'ｕｓｅｒ-ｇｅｓｔｏｒ\u200b',
        lineItems: item(15),
      }),
    ).resolves.toBeUndefined();
    expect(calls.user).toEqual([{ id: 'user-gestor', organizationId: ORG }]);
  });

  it('tenant só-invisível é erro visível sem consultar nem liberar pelo default', async () => {
    const { tx, calls } = makeTx();

    await expect(
      assertDiscountAuthorityWithinTransaction(tx, {
        organizationId: '\u200b\ufeff',
        lineItems: item(8),
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(calls.user).toHaveLength(0);
    expect(calls.setting).toHaveLength(0);
  });

  it('ator só-invisível não consulta fantasma e cai na menor alçada', async () => {
    const { tx, calls } = makeTx();

    await expect(
      assertDiscountAuthorityWithinTransaction(tx, {
        organizationId: ORG,
        actorUserId: '\u200b\ufeff',
        lineItems: item(15),
      }),
    ).rejects.toMatchObject({ statusCode: 403, details: { limitPercent: 10 } });
    expect(calls.user).toHaveLength(0);
  });

  it('linha de thresholds com userId só-invisível vale como organizacional', async () => {
    const { tx, settings } = makeTx();
    settings.push(
      {
        organizationId: ORG,
        userId: 'user-gestor',
        key: 'approval_thresholds',
        value: { closerMaxPercent: 50, managerMaxPercent: 50 },
      },
      {
        organizationId: ORG,
        userId: '\u200b\ufeff',
        key: 'approval_thresholds',
        value: { closerMaxPercent: 5, managerMaxPercent: 8 },
      },
    );

    await expect(
      assertDiscountAuthorityWithinTransaction(tx, {
        organizationId: ORG,
        actorUserId: 'user-gestor',
        lineItems: item(9),
      }),
    ).rejects.toMatchObject({ statusCode: 403, details: { limitPercent: 8 } });
  });
});
