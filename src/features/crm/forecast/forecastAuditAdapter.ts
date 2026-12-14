import {
  buildForecastAuditEnvelope,
  type ForecastAuditEnvelope,
  type ForecastAuditParams,
} from './forecastAudit.js';

/**
 * Agente 46 · Sofia — Adapter canônico do envelope auditável (shadow).
 *
 * Definição adotada por Ravi 40 / Malu 49 (preparacao/46-49-semantica-new-mrr.md):
 * `Lead.amount` é o MRR mensal novo que o deal adiciona se ganho (BRL/mês), e a
 * meta `NEW_MRR` é a soma mensal alvo disso — a semântica que o dicionário de
 * métricas já declarava ("Fechado (MRR realizado)") sem ninguém impô-la.
 *
 * Este adapter é quem declara as unidades no caminho canônico: sem declaração
 * explícita do chamador, `goalMetric` e `amountUnit` saem como 'NEW_MRR' e o
 * envelope fica sem `semanticWarnings`. Declaração explícita divergente ou
 * `null` (não declarado) NUNCA é sobrescrita em silêncio — passa direto e o
 * envelope emite o aviso semântico, como antes.
 *
 * Shadow: nenhum número muda. Totais, attainment e contribuições são os mesmos
 * do envelope direto; só a declaração (e o `inputHash`, que a registra) muda.
 * Redefinir `amount` como TCV, separar renovação do novo ou mudar número
 * exibido é decisão do Marcelo, fora daqui.
 */
export const FORECAST_GOAL_METRIC = 'NEW_MRR';
export const FORECAST_AMOUNT_UNIT = 'NEW_MRR';

export function buildCanonicalForecastAuditEnvelope(
  params: ForecastAuditParams,
): ForecastAuditEnvelope {
  return buildForecastAuditEnvelope({
    ...params,
    goalMetric: params.goalMetric === undefined ? FORECAST_GOAL_METRIC : params.goalMetric,
    amountUnit: params.amountUnit === undefined ? FORECAST_AMOUNT_UNIT : params.amountUnit,
  });
}
