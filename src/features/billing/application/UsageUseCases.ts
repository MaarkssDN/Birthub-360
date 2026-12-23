import type {
  UsageByModel,
  UsageByPrompt,
  UsagePoint,
  UsageRepository,
  UsageSummary,
} from '../domain/Usage.js';

/**
 * Cópia de PDF/planilha/painel traz artefato de cópia: largura total (fullwidth) e
 * caracteres invisíveis (zero-width/BOM/hífen suave). NFKC dobra fullwidth/NBSP para
 * ASCII e os invisíveis saem — a variante casa a forma limpa gravada.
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

const UNIDENTIFIED = 'Não identificado';

/** Mesmo modelo/prompt legado nas duas grafias entra uma vez só, somado. */
function mergeByModel(rows: UsageByModel[]): UsageByModel[] {
  const merged = new Map<string, UsageByModel & { latencySum: number }>();
  for (const row of rows) {
    const model = cleanCopyText(row.model) || UNIDENTIFIED;
    const current = merged.get(model) ?? {
      model,
      tokens: 0,
      cost: 0,
      calls: 0,
      avgLatencyMs: 0,
      latencySum: 0,
    };
    current.tokens += row.tokens;
    current.cost += row.cost;
    current.calls += row.calls;
    current.latencySum += row.avgLatencyMs * row.calls;
    merged.set(model, current);
  }
  return [...merged.values()]
    .map(({ latencySum, ...row }) => ({
      ...row,
      avgLatencyMs: row.calls > 0 ? Math.round(latencySum / row.calls) : 0,
    }))
    .sort((a, b) => b.cost - a.cost);
}

function mergeByPrompt(rows: UsageByPrompt[]): UsageByPrompt[] {
  const merged = new Map<string, UsageByPrompt>();
  for (const row of rows) {
    // Chamadas sem prompt registrado (fluxo antigo ou chamada avulsa) viram "Não identificado"
    // em vez de somem do relatório — mesmo raciocínio de `unattributedCalls` abaixo.
    const promptId = cleanCopyText(row.promptId) || UNIDENTIFIED;
    const current = merged.get(promptId) ?? { promptId, tokens: 0, cost: 0, calls: 0 };
    current.tokens += row.tokens;
    current.cost += row.cost;
    current.calls += row.calls;
    merged.set(promptId, current);
  }
  return [...merged.values()].sort((a, b) => b.cost - a.cost);
}

function startOfDayUtcOffsetDays(days: number): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d;
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Consumo de IA por organização.
 *
 * Deliberadamente NÃO é um módulo de faturamento: não existe no sistema plano, assinatura, fatura
 * nem provedor de pagamento. O que existe de verdade é o AILog — tokens, custo estimado, latência
 * e modelo de cada chamada. Esta tela mostra isso, e o custo é rotulado como estimativa porque vem
 * de uma tabela de preços por 1M de tokens no gateway, não de uma cobrança real.
 */
export class UsageUseCases {
  constructor(private usageRepository: UsageRepository) {}

  async summary(rawOrganizationId: string, days = 30): Promise<UsageSummary> {
    const organizationId = cleanCopyText(rawOrganizationId);
    if (!organizationId) {
      // Tenant só-invisível consultaria fantasma e o custo sumiria como "sem consumo".
      throw new Error('organizationId ausente');
    }
    const since = startOfDayUtcOffsetDays(days - 1);
    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const hasSqlGroupByDay = typeof this.usageRepository.groupByDay === 'function';

    const [dailyRows, logs, byModelRows, byPromptRows, costThisMonth] = await Promise.all([
      hasSqlGroupByDay
        ? this.usageRepository.groupByDay!(organizationId, since)
        : Promise.resolve(null),
      hasSqlGroupByDay
        ? Promise.resolve([])
        : this.usageRepository.findLogsSince(organizationId, since, 5_000),
      this.usageRepository.groupByModel(organizationId, since),
      this.usageRepository.groupByPrompt(organizationId, since),
      this.usageRepository.sumCostSince(organizationId, monthStart),
    ]);

    // Pré-popula os dias para o gráfico não ter buracos onde não houve chamada.
    const buckets = new Map<string, UsagePoint>();
    for (let i = days - 1; i >= 0; i--) {
      const key = dayKey(startOfDayUtcOffsetDays(i));
      buckets.set(key, { day: key, tokens: 0, cost: 0, calls: 0 });
    }

    let totalTokens = 0;
    let totalCost = 0;
    let totalCalls = 0;
    let weightedLatencySum = 0;

    if (dailyRows !== null) {
      for (const point of dailyRows) {
        const bucket = buckets.get(cleanCopyText(point.day));
        if (bucket) {
          bucket.tokens += point.tokens;
          bucket.cost += point.cost;
          bucket.calls += point.calls;
        }
      }
      for (const row of byModelRows) {
        totalTokens += row.tokens;
        totalCost += row.cost;
        totalCalls += row.calls;
        weightedLatencySum += row.avgLatencyMs * row.calls;
      }
    } else {
      for (const log of logs) {
        totalTokens += log.tokens;
        totalCost += log.cost;
        totalCalls += 1;
        weightedLatencySum += log.latencyMs;

        const bucket = buckets.get(dayKey(log.createdAt));
        if (bucket) {
          bucket.tokens += log.tokens;
          bucket.cost += log.cost;
          bucket.calls += 1;
        }
      }
    }

    const byModel = mergeByModel(byModelRows);

    const byPrompt = byPromptRows
      .map((row) => ({
        // Chamadas sem prompt registrado (fluxo antigo ou chamada avulsa) viram "Não identificado"
        // em vez de sumirem do relatório.
        promptId: row.promptId ?? 'Não identificado',
        tokens: row.tokens,
        cost: row.cost,
        calls: row.calls,
      }))
      .sort((a, b) => b.cost - a.cost);
    const byPrompt = mergeByPrompt(
      byPromptRows.map((row) => ({ ...row, promptId: row.promptId ?? '' })),
    );

    return {
      totalTokens,
      totalCost,
      totalCalls,
      avgLatencyMs: totalCalls > 0 ? Math.round(weightedLatencySum / totalCalls) : 0,
      costThisMonth,
      byModel,
      byPrompt,
      daily: [...buckets.values()],
      isEmpty: totalCalls === 0,
    };
  }
}
