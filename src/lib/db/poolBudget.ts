/**
 * C37 (10 Mara) — orçamento de conexões (pool budget) cruzado.
 *
 * Por que este módulo existe, se o PR #1503 já valida DB_POOL_MAX e
 * CHECKPOINTER_POOL_MAX no env? Porque validar cada variável isolada não
 * prova que a SOMA cabe no teto do pooler. Estado real lido no código:
 *
 * - src/lib/prisma.ts: pool do Prisma, default 10 em produção (25 em test),
 *   com comentário de que o pooler em modo "session" tem pool_size 15 e de
 *   que 20 já derrubou tudo com EMAXCONNSESSION.
 * - src/lib/ai/checkpointer.ts: pool dedicado do LangGraph, max 5 fixo.
 * - src/lib/queue/checkpointerPrune.worker.ts: `new Pool({...})` SEM max —
 *   cai no default do pg (10) e nunca entrou em conta nenhuma.
 *
 * 10 + 5 = 15: um único processo já consome o teto inteiro do pooler, sem
 * reserva para auth/migração/admin e sem contar o prune nem uma segunda
 * réplica/processo (api + worker). Este validador é a conta que faltava:
 * soma de todos os pools × réplicas, contra o teto declarado do pooler,
 * com reserva explícita. Módulo puro, sem imports e sem ler env — quem
 * chama (boot/readiness, handoff 11 Pietro/94 Tess) passa os números já
 * validados pelo env (#1503) e decide falhar fechado com o resultado.
 *
 * Pool é por PROCESSO, não por tenant: tenant compartilha o pool do Prisma
 * (isolamento por RLS/tenant-scoping). "Por tenant" aqui é só a cota justa
 * de concorrência informativa — um pool por tenant explodiria o teto.
 */

export type PoolEnvironment = 'production' | 'staging' | 'development' | 'test';

export interface AuxPoolBudget {
  /** Nome do pool auxiliar (ex.: 'checkpointer-prune'). */
  name: string;
  /**
   * Teto explícito do pool. `undefined` = sem max no código = default do
   * driver (pg: 10) fora da conta — erro em production/staging.
   */
  max?: number;
}

export interface ProcessPoolBudget {
  /** Nome do processo (ex.: 'api', 'worker'). */
  name: string;
  /** Réplicas deste processo rodando ao mesmo tempo (>= 1). */
  replicas: number;
  /** max do pool do Prisma neste processo. */
  prismaMax: number;
  /** max do pool do checkpointer neste processo (0 = processo sem IA). */
  checkpointerMax: number;
  /** Pools auxiliares (prune, scripts longos etc.). */
  auxPools?: AuxPoolBudget[];
}

export interface PoolBudgetInput {
  environment: PoolEnvironment;
  /**
   * Teto do pooler/banco em conexões simultâneas (ex.: pool_size 15 do
   * modo session em produção). `null` = sem teto declarado (dev/test local):
   * a soma não é conferida e isso vira aviso, nunca silêncio.
   */
  poolerLimit: number | null;
  /**
   * Conexões reservadas fora do orçamento do app (auth, migração, admin,
   * outro serviço). Default: production/staging = max(2, 10% do teto);
   * development/test = 0.
   */
  reserve?: number;
  processes: ProcessPoolBudget[];
  /** Tenants ativos simultâneos esperados (só cota justa informativa). */
  activeTenants?: number;
}

export interface PoolBudgetResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  totals: {
    /** Soma de todos os pools de todas as réplicas. */
    fleet: number;
    /** Por processo: soma de uma réplica. */
    perProcess: Record<string, number>;
    reserve: number;
    /** poolerLimit - reserve - fleet (null sem teto declarado). */
    headroom: number | null;
    /** fleet / (poolerLimit - reserve), 0..>1 (null sem teto). */
    utilization: number | null;
    /**
     * Cota justa informativa: quantas conexões simultâneas cada tenant
     * ativo teria no pool do Prisma do processo mais apertado
     * (null sem activeTenants). Não é trava — é dimensionamento.
     */
    maxConcurrentPerTenant: number | null;
  };
}

function isPositiveInt(value: number): boolean {
  return Number.isInteger(value) && value >= 1;
}

function defaultReserve(environment: PoolEnvironment, poolerLimit: number | null): number {
  if (poolerLimit === null) return 0;
  if (environment === 'production' || environment === 'staging') {
    return Math.max(2, Math.ceil(poolerLimit * 0.1));
  }
  return 0;
}

export function validatePoolBudget(input: PoolBudgetInput): PoolBudgetResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const perProcess: Record<string, number> = {};
  let fleet = 0;

  if (!Array.isArray(input.processes) || input.processes.length === 0) {
    errors.push('processes vazio: orçamento sem nenhum processo não prova nada.');
  }

  if (input.poolerLimit !== null && !isPositiveInt(input.poolerLimit)) {
    errors.push(
      `poolerLimit inválido (${String(input.poolerLimit)}): esperado inteiro >= 1 ou null (sem teto declarado).`,
    );
  }

  const reserve = input.reserve ?? defaultReserve(input.environment, input.poolerLimit);
  if (!Number.isInteger(reserve) || reserve < 0) {
    errors.push(`reserve inválida (${String(input.reserve)}): esperado inteiro >= 0.`);
  }
  if (
    input.poolerLimit !== null &&
    isPositiveInt(input.poolerLimit) &&
    Number.isInteger(reserve) &&
    reserve >= input.poolerLimit
  ) {
    errors.push(
      `reserve (${reserve}) consome o teto inteiro do pooler (${input.poolerLimit}): orçamento do app seria zero.`,
    );
  }

  const seenNames = new Set<string>();
  let tightestPrismaMax: number | null = null;

  for (const proc of input.processes ?? []) {
    if (seenNames.has(proc.name)) {
      errors.push(`processo duplicado no orçamento: "${proc.name}" (some as réplicas num item só).`);
    }
    seenNames.add(proc.name);

    if (!isPositiveInt(proc.replicas)) {
      errors.push(`[${proc.name}] replicas inválido (${String(proc.replicas)}): esperado inteiro >= 1.`);
    }
    if (!isPositiveInt(proc.prismaMax)) {
      errors.push(
        `[${proc.name}] prismaMax inválido (${String(proc.prismaMax)}): esperado inteiro >= 1 ` +
          '(0/negativo/NaN/fracionário vindos de parse de env derrubam ou furam o pool).',
      );
    }
    if (!Number.isInteger(proc.checkpointerMax) || proc.checkpointerMax < 0) {
      errors.push(
        `[${proc.name}] checkpointerMax inválido (${String(proc.checkpointerMax)}): esperado inteiro >= 0.`,
      );
    }
    if (
      isPositiveInt(proc.prismaMax) &&
      Number.isInteger(proc.checkpointerMax) &&
      proc.checkpointerMax > proc.prismaMax
    ) {
      warnings.push(
        `[${proc.name}] checkpointerMax (${proc.checkpointerMax}) maior que prismaMax (${proc.prismaMax}): ` +
          'IA com mais conexão que o caminho principal — conferir se é intencional.',
      );
    }

    let auxSum = 0;
    for (const aux of proc.auxPools ?? []) {
      if (aux.max === undefined) {
        const message =
          `[${proc.name}] pool auxiliar "${aux.name}" sem max explícito: cai no default do driver ` +
          '(pg: 10) e fica fora da conta do pooler. Declare o teto no código e aqui.';
        if (input.environment === 'production' || input.environment === 'staging') {
          errors.push(message);
        } else {
          warnings.push(message);
        }
        // Conta o default conhecido do pg para a soma não mentir para baixo.
        auxSum += 10;
      } else if (!isPositiveInt(aux.max)) {
        errors.push(`[${proc.name}] pool auxiliar "${aux.name}" com max inválido (${String(aux.max)}).`);
      } else {
        auxSum += aux.max;
      }
    }

    const oneReplica =
      (isPositiveInt(proc.prismaMax) ? proc.prismaMax : 0) +
      (Number.isInteger(proc.checkpointerMax) && proc.checkpointerMax > 0 ? proc.checkpointerMax : 0) +
      auxSum;
    perProcess[proc.name] = oneReplica;
    fleet += oneReplica * (isPositiveInt(proc.replicas) ? proc.replicas : 0);

    if (isPositiveInt(proc.prismaMax)) {
      tightestPrismaMax =
        tightestPrismaMax === null ? proc.prismaMax : Math.min(tightestPrismaMax, proc.prismaMax);
    }
  }

  let headroom: number | null = null;
  let utilization: number | null = null;
  if (input.poolerLimit === null) {
    warnings.push(
      'poolerLimit null: soma da frota não conferida contra teto nenhum. ' +
        'Aceitável em dev/test local; em production/staging declare o pool_size real.',
    );
    if (input.environment === 'production' || input.environment === 'staging') {
      errors.push(
        `environment=${input.environment} sem poolerLimit declarado: orçamento não verificável, falha fechado.`,
      );
    }
  } else if (isPositiveInt(input.poolerLimit) && Number.isInteger(reserve) && reserve >= 0) {
    const budget = input.poolerLimit - reserve;
    headroom = budget - fleet;
    utilization = budget > 0 ? fleet / budget : null;
    if (fleet > budget) {
      errors.push(
        `frota pede ${fleet} conexões, orçamento é ${budget} ` +
          `(poolerLimit ${input.poolerLimit} - reserva ${reserve}): estoura o pooler ` +
          '(EMAXCONNSESSION em modo session). Reduza max/réplicas ou suba o teto/mude o modo do pooler.',
      );
    } else if (headroom === 0) {
      warnings.push(
        'frota consome 100% do orçamento (headroom 0): qualquer processo/réplica a mais estoura o pooler.',
      );
    }
  }

  let maxConcurrentPerTenant: number | null = null;
  if (input.activeTenants !== undefined) {
    if (!isPositiveInt(input.activeTenants)) {
      errors.push(`activeTenants inválido (${String(input.activeTenants)}): esperado inteiro >= 1.`);
    } else if (tightestPrismaMax !== null) {
      maxConcurrentPerTenant = Math.max(1, Math.floor(tightestPrismaMax / input.activeTenants));
      if (input.activeTenants > tightestPrismaMax) {
        warnings.push(
          `${input.activeTenants} tenants ativos para prismaMax ${tightestPrismaMax} no processo mais apertado: ` +
            'fila de espera no pool é esperada (pool compartilhado, sem pool por tenant); ' +
            'se a espera sustentada aparecer na métrica pg_pool_waiting_requests, o teto do pooler é o gargalo, não o max local.',
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    totals: { fleet, perProcess, reserve, headroom, utilization, maxConcurrentPerTenant },
  };
}

export interface PoolBudgetRecommendation {
  feasible: boolean;
  /** Por processo (todos iguais nesta recomendação simples). */
  prismaMax: number;
  checkpointerMax: number;
  auxMax: number;
  reserve: number;
  /** Soma da frota com a recomendação aplicada. */
  fleet: number;
  reason: string;
}

/**
 * Dimensionamento recomendado a partir do teto do pooler: reserva primeiro,
 * depois divide o restante entre os processos; dentro de cada processo,
 * aux fixo 1 (prune e afins), checkpointer ~25% do resto, Prisma fica com
 * o restante (caminho principal + auth reusam esse pool).
 *
 * Ex.: pooler 15, 1 processo -> reserva 2, prisma 9, checkpointer 3, aux 1
 * (frota 13). 2 processos -> prisma 4, checkpointer 1, aux 1 por processo
 * (frota 12). Abaixo de 3 por processo é inviável: subir o pool_size,
 * migrar o pooler para modo transaction ou reduzir processos — não é
 * questão de apertar max até 1 e fingir que cabe.
 */
export function recommendPoolBudget(params: {
  poolerLimit: number;
  processCount: number;
  environment?: PoolEnvironment;
  reserve?: number;
  includeAuxPerProcess?: boolean;
}): PoolBudgetRecommendation {
  const environment = params.environment ?? 'production';
  const reserve = params.reserve ?? defaultReserve(environment, params.poolerLimit);
  const infeasible = (reason: string): PoolBudgetRecommendation => ({
    feasible: false,
    prismaMax: 0,
    checkpointerMax: 0,
    auxMax: 0,
    reserve,
    fleet: 0,
    reason,
  });

  if (!isPositiveInt(params.poolerLimit)) {
    return infeasible(`poolerLimit inválido (${String(params.poolerLimit)}).`);
  }
  if (!isPositiveInt(params.processCount)) {
    return infeasible(`processCount inválido (${String(params.processCount)}).`);
  }

  const budget = params.poolerLimit - reserve;
  const perProcessBudget = Math.floor(budget / params.processCount);
  const auxMax = params.includeAuxPerProcess === false ? 0 : 1;
  const rest = perProcessBudget - auxMax;
  if (rest < 2) {
    return infeasible(
      `orçamento por processo (${perProcessBudget}) não comporta prisma+checkpointer+aux: ` +
        `pooler ${params.poolerLimit}, reserva ${reserve}, ${params.processCount} processo(s). ` +
        'Suba o pool_size, migre o pooler para modo transaction ou reduza processos/réplicas.',
    );
  }

  const checkpointerMax = Math.max(1, Math.floor(rest * 0.25));
  const prismaMax = rest - checkpointerMax;
  return {
    feasible: true,
    prismaMax,
    checkpointerMax,
    auxMax,
    reserve,
    fleet: perProcessBudget * params.processCount,
    reason:
      `pooler ${params.poolerLimit} - reserva ${reserve} = ${budget} para ${params.processCount} processo(s): ` +
      `${perProcessBudget}/processo (prisma ${prismaMax} + checkpointer ${checkpointerMax} + aux ${auxMax}).`,
  };
}
