export interface PlanEntitlements {
  tenantId: string;
  planCode: 'STARTER' | 'PRO' | 'ENTERPRISE';
  maxSeats: number;
  maxMonthlyAiTokens: number;
}

export interface EntitlementCachePort {
  get(key: string): Promise<PlanEntitlements | null>;
  set(key: string, value: PlanEntitlements, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
}

const PLAN_CODES = new Set<PlanEntitlements['planCode']>(['STARTER', 'PRO', 'ENTERPRISE']);

/**
 * Cópia de PDF/planilha/painel traz identidade em largura total ou com zero-width:
 * sem limpar, o tenant em variante consulta/invalida uma chave fantasma e o plano
 * antigo segue valendo no cache limpo após o upgrade (FIX-CRM-RECEITA-29).
 */
function cleanCopyText(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    : '';
}

function requireTenantId(tenantId: string): string {
  const cleaned = cleanCopyText(tenantId);
  if (!cleaned) {
    throw new Error('tenantId é obrigatório para verificação de entitlements.');
  }
  return cleaned;
}

function normalizeLimit(value: unknown, field: string): number {
  const numeric =
    typeof value === 'string' ? Number(cleanCopyText(value).replace(/\s/g, '')) : value;
  if (typeof numeric !== 'number' || !Number.isFinite(numeric) || numeric < 0) {
    throw new Error(`${field} inválido para verificação de entitlements.`);
  }
  return numeric;
}

/**
 * Entitlements na forma limpa, ou `null` quando o registro não pertence ao tenant
 * pedido (cache legado de outro tenant não é confiável) ou o plano está fora do domínio.
 */
function normalizeEntitlements(
  value: PlanEntitlements,
  expectedTenantId: string,
): PlanEntitlements | null {
  const tenantId = cleanCopyText(value?.tenantId) || expectedTenantId;
  if (tenantId !== expectedTenantId) return null;
  const planCode = cleanCopyText(value?.planCode).toUpperCase() as PlanEntitlements['planCode'];
  if (!PLAN_CODES.has(planCode)) return null;
  return {
    tenantId,
    planCode,
    maxSeats: normalizeLimit(value.maxSeats, 'maxSeats'),
    maxMonthlyAiTokens: normalizeLimit(value.maxMonthlyAiTokens, 'maxMonthlyAiTokens'),
  };
}

export class EntitlementPlanCacheChecker {
  constructor(
    private readonly cache: EntitlementCachePort,
    private readonly loader: (tenantId: string) => Promise<PlanEntitlements>,
    private readonly ttlSeconds: number = 300,
  ) {}

  buildCacheKey(tenantId: string): string {
    return `${requireTenantId(tenantId)}:billing:entitlements`;
  }

  async getEntitlements(tenantId: string): Promise<PlanEntitlements> {
    const cleanTenantId = requireTenantId(tenantId);
    const key = this.buildCacheKey(cleanTenantId);
    const cached = await this.cache.get(key);
    if (cached) {
      const normalized = normalizeEntitlements(cached, cleanTenantId);
      if (normalized) return normalized;
    }

    const fresh = normalizeEntitlements(await this.loader(cleanTenantId), cleanTenantId);
    if (!fresh) {
      throw new Error('Entitlements carregados não pertencem ao tenant solicitado.');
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
    const cleanTenantId = requireTenantId(tenantId);
    const provided = upgradedEntitlements
      ? normalizeEntitlements(upgradedEntitlements, cleanTenantId)
      : null;
    if (upgradedEntitlements && !provided) {
      throw new Error('Entitlements de upgrade não pertencem ao tenant solicitado.');
    }
    const key = this.buildCacheKey(cleanTenantId);
    await this.cache.del(key);
    const next = provided ?? normalizeEntitlements(await this.loader(cleanTenantId), cleanTenantId);
    if (!next) {
      throw new Error('Entitlements carregados não pertencem ao tenant solicitado.');
    }
    await this.cache.set(key, next, this.ttlSeconds);
    return next;
  }
}
