import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * DEC-09 (dossiê CPI, onda 42, opção B): teto REAL por organização em `assertAiBudgetNotExceeded`
 * (src/lib/ai/budget.ts), além do teto global de plataforma (AI-011) já coberto por
 * src/lib/ai/__tests__/gateway.test.ts (que só faz spy na função inteira, sem exercitar a lógica
 * interna). Este arquivo cobre o CONTRATO da checagem por organização diretamente, sem depender de
 * `Organization.monthlyAiBudgetUsd` existir de verdade no banco (o campo ainda não foi migrado —
 * ver .agents/handoffs/onda-42/03-para-00-campo-orcamento-organization.md) — `prisma` é mockado.
 */

const aggregateMock = vi.fn();
const findUniqueMock = vi.fn();

vi.mock('../../prisma.js', () => ({
  prisma: {
    aILog: {
      aggregate: (...args: unknown[]) => aggregateMock(...args),
    },
    organization: {
      findUnique: (...args: unknown[]) => findUniqueMock(...args),
    },
  },
}));

vi.mock('../../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

// Redis sempre indisponível nestes testes — força cada checagem a passar pelo fallback em memória
// (resetado a cada teste via __resetOrgAiBudgetCacheForTests), sem depender de um Redis real nem
// mascarar o comportamento por trás de um mock de cache "sempre acerta".
vi.mock('../../queue/redis.js', () => ({
  redisConfigured: true,
  cacheConnection: {
    get: vi.fn().mockRejectedValue(new Error('Redis indisponível (teste)')),
    set: vi.fn().mockRejectedValue(new Error('Redis indisponível (teste)')),
    del: vi.fn().mockResolvedValue(1),
  },
}));

// Teto global de plataforma desligado por padrão nestes testes — isola a checagem por organização
// (env.AI_MONTHLY_BUDGET_USD indefinida = mesmo "sem teto" que a suíte de gateway.test.ts já
// cobre para o caminho global). `vi.hoisted` garante que `mockEnv` exista antes do factory de
// `vi.mock` rodar (vi.mock é hoisted para o topo do arquivo, acima de qualquer `const` comum).
const { mockEnv } = vi.hoisted(() => ({
  mockEnv: {
    AI_MONTHLY_BUDGET_USD: undefined as number | undefined,
    AI_DEFAULT_MONTHLY_BUDGET_USD: undefined as number | undefined,
    AI_DEFAULT_ORG_MONTHLY_BUDGET_USD: undefined as number | undefined,
  },
}));
vi.mock('../../../config/env.js', () => ({ env: mockEnv }));

import { requestContext } from '../../async-context.js';
import {
  __resetAiBudgetCacheForTests,
  __resetOrgAiBudgetCacheForTests,
  AiBudgetExceededError,
  AiOrgBudgetExceededError,
  assertAiBudgetNotExceeded,
  FALLBACK_GLOBAL_MONTHLY_BUDGET_USD,
  FALLBACK_ORG_MONTHLY_BUDGET_USD,
} from '../budget.js';

function mockOrgBudget(byOrgId: Record<string, number | null>): void {
  findUniqueMock.mockImplementation(async ({ where }: { where: { id: string } }) => {
    if (!(where.id in byOrgId)) return null;
    return { monthlyAiBudgetUsd: byOrgId[where.id] };
  });
}

function mockOrgMonthCost(byOrgId: Record<string, number>): void {
  aggregateMock.mockImplementation(async ({ where }: { where: { organizationId: string } }) => ({
    _sum: { cost: byOrgId[where.organizationId] ?? 0 },
  }));
}

async function runAs<T>(organizationId: string | undefined, fn: () => Promise<T>): Promise<T> {
  if (organizationId === undefined) return fn();
  return requestContext.run({ tenantId: organizationId }, fn);
}

describe('assertAiBudgetNotExceeded — teto por organização (DEC-09)', () => {
  beforeEach(() => {
    __resetOrgAiBudgetCacheForTests();
    aggregateMock.mockReset();
    findUniqueMock.mockReset();
    mockEnv.AI_MONTHLY_BUDGET_USD = undefined;
    mockEnv.AI_DEFAULT_MONTHLY_BUDGET_USD = undefined;
    mockEnv.AI_DEFAULT_ORG_MONTHLY_BUDGET_USD = undefined;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('permite a chamada quando o gasto do mês está abaixo do teto configurado', async () => {
    mockOrgBudget({ 'org-abaixo': 10 });
    mockOrgMonthCost({ 'org-abaixo': 5 });

    await expect(runAs('org-abaixo', () => assertAiBudgetNotExceeded())).resolves.toBeUndefined();
  });

  it('bloqueia a chamada com AiOrgBudgetExceededError (429) quando o gasto do mês atinge o teto', async () => {
    mockOrgBudget({ 'org-no-teto': 10 });
    mockOrgMonthCost({ 'org-no-teto': 10 });

    await expect(runAs('org-no-teto', () => assertAiBudgetNotExceeded())).rejects.toBeInstanceOf(
      AiOrgBudgetExceededError,
    );
  });

  it('bloqueia a chamada quando o gasto do mês excede o teto', async () => {
    mockOrgBudget({ 'org-excedeu': 10 });
    mockOrgMonthCost({ 'org-excedeu': 25 });

    const error = await runAs('org-excedeu', () => assertAiBudgetNotExceeded()).catch((e) => e);
    expect(error).toBeInstanceOf(AiOrgBudgetExceededError);
    expect((error as AiOrgBudgetExceededError).statusCode).toBe(429);
    expect((error as AiOrgBudgetExceededError).monthCostUsd).toBe(25);
    expect((error as AiOrgBudgetExceededError).budgetUsd).toBe(10);
    expect(error.message).toContain('Orçamento mensal de IA desta organização foi atingido');
  });

  it('organização com teto NULO usa o teto padrão (nunca "sem limite"): abaixo do padrão passa', async () => {
    mockOrgBudget({ 'org-sem-teto': null });
    mockOrgMonthCost({ 'org-sem-teto': FALLBACK_ORG_MONTHLY_BUDGET_USD - 1 });

    await expect(runAs('org-sem-teto', () => assertAiBudgetNotExceeded())).resolves.toBeUndefined();
  });

  it('organização com teto NULO é bloqueada ao atingir o teto padrão, com erro observável 429', async () => {
    mockOrgBudget({ 'org-sem-teto': null });
    mockOrgMonthCost({ 'org-sem-teto': FALLBACK_ORG_MONTHLY_BUDGET_USD });

    const error = await runAs('org-sem-teto', () => assertAiBudgetNotExceeded()).catch((e) => e);

    expect(error).toBeInstanceOf(AiOrgBudgetExceededError);
    expect(error.statusCode).toBe(429);
    expect(error.budgetUsd).toBe(FALLBACK_ORG_MONTHLY_BUDGET_USD);
  });

  it('o padrão por organização é configurável por env (AI_DEFAULT_ORG_MONTHLY_BUDGET_USD)', async () => {
    mockEnv.AI_DEFAULT_ORG_MONTHLY_BUDGET_USD = 5;
    mockOrgBudget({ 'org-sem-teto': null });
    mockOrgMonthCost({ 'org-sem-teto': 5 });

    await expect(runAs('org-sem-teto', () => assertAiBudgetNotExceeded())).rejects.toBeInstanceOf(
      AiOrgBudgetExceededError,
    );
  });

  it('teto explícito da organização prevalece sobre o padrão', async () => {
    mockOrgBudget({ 'org-grande': 100_000 });
    mockOrgMonthCost({ 'org-grande': FALLBACK_ORG_MONTHLY_BUDGET_USD * 10 });

    await expect(runAs('org-grande', () => assertAiBudgetNotExceeded())).resolves.toBeUndefined();
  });

  it('falha ao ler o teto da organização aplica o padrão (não vira "sem limite")', async () => {
    findUniqueMock.mockRejectedValue(new Error('db down'));
    mockOrgMonthCost({ 'org-x': FALLBACK_ORG_MONTHLY_BUDGET_USD });

    await expect(runAs('org-x', () => assertAiBudgetNotExceeded())).rejects.toBeInstanceOf(
      AiOrgBudgetExceededError,
    );
  });

  it('sem organização conhecida no requestContext (worker/script), nunca bloqueia e nem consulta o banco', async () => {
    await expect(assertAiBudgetNotExceeded()).resolves.toBeUndefined();
    expect(findUniqueMock).not.toHaveBeenCalled();
    expect(aggregateMock).not.toHaveBeenCalled();
  });

  it('escopa a leitura de gasto pela organização certa — não vaza custo de outro tenant', async () => {
    mockOrgBudget({ 'org-a': 10, 'org-b': 10 });
    // org-a estourou o teto (custo 50), org-b está bem abaixo (custo 1) — se a checagem
    // vazasse o custo de uma organização para a outra, org-b também seria bloqueada.
    mockOrgMonthCost({ 'org-a': 50, 'org-b': 1 });

    await expect(runAs('org-a', () => assertAiBudgetNotExceeded())).rejects.toBeInstanceOf(
      AiOrgBudgetExceededError,
    );
    await expect(runAs('org-b', () => assertAiBudgetNotExceeded())).resolves.toBeUndefined();

    expect(aggregateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-a' }),
      }),
    );
    expect(aggregateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-b' }),
      }),
    );
  });

  it('escopa a leitura de gasto pelo mês corrente — nunca soma createdAt de antes do início do mês', async () => {
    mockOrgBudget({ 'org-mes': 10 });
    mockOrgMonthCost({ 'org-mes': 1 });

    await runAs('org-mes', () => assertAiBudgetNotExceeded());

    expect(aggregateMock).toHaveBeenCalledTimes(1);
    const [args] = aggregateMock.mock.calls[0] as [{ where: { createdAt: { gte: Date } } }];
    const gte = args.where.createdAt.gte;

    const now = new Date();
    expect(gte.getFullYear()).toBe(now.getFullYear());
    expect(gte.getMonth()).toBe(now.getMonth());
    expect(gte.getDate()).toBe(1);
    expect(gte.getHours()).toBe(0);
    expect(gte.getMinutes()).toBe(0);
    expect(gte.getSeconds()).toBe(0);
  });

  it('consulta o teto usando o id da organização certo, via prisma.organization.findUnique', async () => {
    mockOrgBudget({ 'org-consulta': 5 });
    mockOrgMonthCost({ 'org-consulta': 1 });

    await runAs('org-consulta', () => assertAiBudgetNotExceeded());

    expect(findUniqueMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'org-consulta' },
      }),
    );
  });
});

describe('assertAiBudgetNotExceeded — teto GLOBAL com padrão seguro', () => {
  beforeEach(() => {
    __resetOrgAiBudgetCacheForTests();
    aggregateMock.mockReset();
    findUniqueMock.mockReset();
    mockEnv.AI_MONTHLY_BUDGET_USD = undefined;
    mockEnv.AI_DEFAULT_MONTHLY_BUDGET_USD = undefined;
    mockEnv.AI_DEFAULT_ORG_MONTHLY_BUDGET_USD = undefined;
  });

  // Sem organização no contexto só a checagem global roda; o aggregate global não filtra por org.
  function mockGlobalCost(cost: number): void {
    aggregateMock.mockResolvedValue({ _sum: { cost } });
  }

  it('sem AI_MONTHLY_BUDGET_USD aplica o padrão global: abaixo passa, no padrão bloqueia (429)', async () => {
    mockGlobalCost(FALLBACK_GLOBAL_MONTHLY_BUDGET_USD - 1);
    await expect(assertAiBudgetNotExceeded()).resolves.toBeUndefined();

    await __resetAiBudgetCacheForTests();
    mockGlobalCost(FALLBACK_GLOBAL_MONTHLY_BUDGET_USD);
    const error = await assertAiBudgetNotExceeded().catch((e) => e);
    expect(error).toBeInstanceOf(AiBudgetExceededError);
    expect(error.statusCode).toBe(429);
    expect(error.budgetUsd).toBe(FALLBACK_GLOBAL_MONTHLY_BUDGET_USD);
  });

  it('AI_MONTHLY_BUDGET_USD explícita prevalece sobre o padrão', async () => {
    mockEnv.AI_MONTHLY_BUDGET_USD = 50;
    await __resetAiBudgetCacheForTests();
    mockGlobalCost(50);

    await expect(assertAiBudgetNotExceeded()).rejects.toBeInstanceOf(AiBudgetExceededError);
  });

  it('o padrão global é configurável por env (AI_DEFAULT_MONTHLY_BUDGET_USD)', async () => {
    mockEnv.AI_DEFAULT_MONTHLY_BUDGET_USD = 20;
    await __resetAiBudgetCacheForTests();
    mockGlobalCost(20);

    await expect(assertAiBudgetNotExceeded()).rejects.toBeInstanceOf(AiBudgetExceededError);
  });
});
