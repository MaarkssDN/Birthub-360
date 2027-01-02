/**
 * Agente 49 · Malu — N99 Relatório semanal automático ao cliente (Squad 40).
 *
 * Construtor puro do corpo em texto do relatório de sexta-feira. Antes, o
 * worker montava o texto inline a partir de `analyticsService.dashboard(org, 1)`
 * — dado DO MÊS rotulado como semanal, sem receita, sem funil e sem alertas.
 * Este módulo recebe a janela semanal real (`AnalyticsService.weeklySummary`,
 * 7 dias × 7 dias anteriores) mais o retrato atual de funil/alertas e monta o
 * resumo prometido no item N99: receita, funil e alertas, em pt-BR.
 *
 * Regras de honestidade (§25):
 * - Nenhum número é fabricado: valor ausente vira "não disponível", nunca 0
 *   disfarçado (receita sem negócio ganho com valor é `null`, não R$ 0).
 * - Variação sem base na semana anterior é `null` ("sem base de comparação"),
 *   nunca Infinity nem percentual inventado.
 * - Organização sem nenhum dado recebe o estado vazio explícito, não um
 *   relatório cheio de zeros.
 */

import type {
  FunnelStage,
  WeeklySummary,
} from '../../analytics/analytics.service.js';

export type { WeeklySummary };

export type WeeklyReportFunnelStage = FunnelStage;

export interface WeeklyReportInput {
  weekly: WeeklySummary;
  funnel: WeeklyReportFunnelStage[];
  /** Retrato atual (não é da semana): atividades pendentes e vencidas. */
  pendingActivities: number;
  overdueActivities: number;
  /** Pipeline aberto atual; `null` quando nenhum lead aberto tem valor. */
  pipelineValue: number | null;
  /** Principais motivos de perda (histórico da organização). */
  topLostReasons: Array<{ label: string; count: number }>;
  performanceReport: Array<{ agent: string; isAi: boolean; leadsQualified: number }>;
  /** True quando a organização não tem nenhum dado comercial ainda. */
  isEmpty: boolean;
}

/** Variação percentual atual × anterior; `null` sem base (anterior 0/ausente). */
export function weeklyDeltaPercent(
  current: number | null,
  previous: number | null,
): number | null {
  if (current == null || previous == null || previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const dayMonth = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'America/Sao_Paulo',
});

function money(value: number | null): string {
  return value == null ? 'não disponível (sem valor registrado)' : brl.format(value);
}

function deltaSuffix(current: number | null, previous: number | null): string {
  const delta = weeklyDeltaPercent(current, previous);
  if (delta == null) return ' (sem base de comparação na semana anterior)';
  const sign = delta > 0 ? '+' : '';
  return ` (${sign}${delta.toFixed(1).replace('.', ',')}% vs. semana anterior)`;
}

export function buildWeeklyReportText(input: WeeklyReportInput): string {
  const { weekly } = input;
  const period = `${dayMonth.format(new Date(weekly.periodStart))} a ${dayMonth.format(
    new Date(weekly.periodEnd),
  )}`;

  if (input.isEmpty) {
    return [
      `Relatório Semanal de Vendas (${period})`,
      '',
      'Ainda não há dados comerciais registrados nesta organização: nenhum lead,',
      'empresa ou atividade. Assim que os primeiros leads entrarem no funil,',
      'este relatório passa a trazer receita, funil e alertas da semana.',
    ].join('\n');
  }

  const cur = weekly.current;
  const prev = weekly.previous;

  const lines = [
    `Relatório Semanal de Vendas (${period})`,
    '',
    'Receita e resultado da semana',
    `- Receita ganha: ${money(cur.wonRevenue)}${deltaSuffix(cur.wonRevenue, prev.wonRevenue)}`,
    `- Negócios ganhos: ${cur.wonCount}${deltaSuffix(cur.wonCount, prev.wonCount)}`,
    `- Negócios perdidos: ${cur.lostCount}${deltaSuffix(cur.lostCount, prev.lostCount)}`,
    `- Novos leads: ${cur.newLeads}${deltaSuffix(cur.newLeads, prev.newLeads)}`,
    `- Pipeline aberto hoje: ${money(input.pipelineValue)}`,
    '',
    'Funil atual',
    ...(input.funnel.length > 0
      ? input.funnel.map((stage) => {
          const conversion =
            stage.conversionFromPrevious == null
              ? ''
              : ` — conversão da etapa anterior: ${stage.conversionFromPrevious
                  .toFixed(1)
                  .replace('.', ',')}%`;
          return `- ${stage.label}: ${stage.count}${conversion}`;
        })
      : ['- Funil sem etapas registradas.']),
    '',
    'Alertas',
    `- Atividades vencidas aguardando ação: ${input.overdueActivities}`,
    `- Atividades pendentes no total: ${input.pendingActivities}`,
    ...(input.topLostReasons.length > 0
      ? [
          '- Principais motivos de perda (histórico):',
          ...input.topLostReasons
            .slice(0, 3)
            .map((reason) => `  - ${reason.label}: ${reason.count}`),
        ]
      : ['- Nenhum motivo de perda registrado até aqui.']),
    '',
    'Performance de agentes',
    ...(input.performanceReport.length > 0
      ? input.performanceReport
          .slice(0, 5)
          .map(
            (a) => `- ${a.agent} (${a.isAi ? 'IA' : 'Humano'}): ${a.leadsQualified} qualificados`,
          )
      : ['- Sem agentes com leads atribuídos.']),
  ];

  return lines.join('\n');
}
