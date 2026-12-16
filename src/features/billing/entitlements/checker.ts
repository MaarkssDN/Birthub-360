export interface PlanEntitlements {
  tenantId: string;
  planCode: 'STARTER' | 'PRO' | 'ENTERPRISE';
  maxSeats: number;
  maxMonthlyAiTokens: number;
}

export const PLAN_CODES = ['STARTER', 'PRO', 'ENTERPRISE'] as const;

/**
 * Validação fail-closed de entitlements: qualquer dado ausente, de outro tenant, com plano
 * desconhecido ou limite não positivo/não finito é INVÁLIDO e nunca pode liberar uso.
 * Limite zero/negativo não significa "ilimitado" — significa dado quebrado, e dado quebrado
 * nega. (Valores comerciais de cada plano são decisão de negócio e não vivem aqui.)
 */
export function isValidPlanEntitlements(
  value: PlanEntitlements | null | undefined,
  expectedTenantId: string,
): value is PlanEntitlements {
  if (!value) return false;
  if (value.tenantId !== expectedTenantId.trim()) return false;
  if (!(PLAN_CODES as readonly string[]).includes(value.planCode)) return false;
  if (!Number.isFinite(value.maxSeats) || value.maxSeats <= 0) return false;
  if (!Number.isFinite(value.maxMonthlyAiTokens) || value.maxMonthlyAiTokens <= 0) return false;
  return true;
}

export interface PlanLimitDecision {
  allowed: boolean;
  reason: 'ok' | 'entitlements_invalidos' | 'uso_invalido' | 'limite_atingido';
  limit: number | null;
  used: number | null;
}

function checkLimit(
  entitlements: PlanEntitlements | null | undefined,
  tenantId: string,
  limit: number | undefined,
  used: number,
): PlanLimitDecision {
  if (!isValidPlanEntitlements(entitlements, tenantId) || limit === undefined) {
    return { allowed: false, reason: 'entitlements_invalidos', limit: null, used: null };
  }
  if (!Number.isFinite(used) || used < 0) {
    return { allowed: false, reason: 'uso_invalido', limit, used: null };
  }
  if (used >= limit) {
    return { allowed: false, reason: 'limite_atingido', limit, used };
  }
  return { allowed: true, reason: 'ok', limit, used };
}

/** Pode adicionar mais um seat? Fail-closed: sem entitlement válido do tenant, nega. */
export function checkSeatLimit(
  entitlements: PlanEntitlements | null | undefined,
  tenantId: string,
  currentSeats: number,
): PlanLimitDecision {
  return checkLimit(entitlements, tenantId, entitlements?.maxSeats, currentSeats);
}

/** Pode consumir mais tokens de IA no mês? Fail-closed: sem entitlement válido, nega. */
export function checkMonthlyAiTokenLimit(
  entitlements: PlanEntitlements | null | undefined,
  tenantId: string,
  usedTokensThisMonth: number,
): PlanLimitDecision {
  return checkLimit(
    entitlements,
    tenantId,
    entitlements?.maxMonthlyAiTokens,
    usedTokensThisMonth,
  );
}

export interface EntitlementCachePort {
  get(key: string): Promise<PlanEntitlements | null>;
  set(key: string, value: PlanEntitlements, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

export class EntitlementPlanCacheChecker {
  constructor(
    private readonly cache: EntitlementCachePort,
    private readonly loader: (tenantId: string) => Promise<PlanEntitlements>,
    private readonly ttlSeconds: number = 300,
  ) {}

  buildCacheKey(tenantId: string): string {
    if (!tenantId?.trim()) {
      throw new Error('tenantId é obrigatório para verificação de entitlements.');
    }
    return `${tenantId.trim()}:billing:entitlements`;
  }

  async getEntitlements(tenantId: string): Promise<PlanEntitlements> {
    const key = this.buildCacheKey(tenantId);
    const cached = await this.cache.get(key);
    // Cache de outro tenant ou com limite quebrado nunca é servido: descarta e recarrega.
    if (isValidPlanEntitlements(cached, tenantId)) return cached;
    if (cached) await this.cache.del(key);

    const fresh = await this.loader(tenantId);
    if (!isValidPlanEntitlements(fresh, tenantId)) {
      throw new Error(
        'Entitlements inválidos para o tenant (fail-closed): plano/limites não confiáveis.',
      );
    }
    await this.cache.set(key, fresh, this.ttlSeconds);
    return fresh;
  }

  /**
   * Invalida imediatamente o cache de plano após confirmação de upgrade via webhook financeiro
   * e opcionalmente pré-aquece os novos limites do plano.
   */
  async invalidateAndRefreshOnPlanUpgrade(
    tenantId: string,
    upgradedEntitlements?: PlanEntitlements,
  ): Promise<PlanEntitlements> {
    const key = this.buildCacheKey(tenantId);
    await this.cache.del(key);
    const next = upgradedEntitlements ?? (await this.loader(tenantId));
    if (!isValidPlanEntitlements(next, tenantId)) {
      throw new Error(
        'Entitlements inválidos para o tenant (fail-closed): upgrade não aplicado ao cache.',
      );
    }
    await this.cache.set(key, next, this.ttlSeconds);
    return next;
  }
}
