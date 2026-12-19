/**
 * Compatibilidade de imports do roteamento CRM (Agente 47 — Dante).
 *
 * Fonte única: `src/shared/domain/leadRouting.ts` (o consumidor de produção
 * em `src/shared/services/` não pode importar de `src/features/**`).
 *
 * As estratégias puras antigas `assignLeadRoundRobinAvailableOnly` e
 * `assignLeadWeightedByScore` foram removidas fisicamente neste lote
 * (decisão do Ravi 40, §4.2): sem chamador de produção, índice em
 * coordenada móvel e peso só por limiar. Estratégia nomeada só volta com
 * dado real de elegibilidade/peso — entregue na Fatia 2 como ciclo expandido
 * determinístico v2 no seletor único, sem ressuscitar estratégia paralela.
 */
export {
  type ExcludedRep,
  isRepLocked,
  isRepOnVacation,
  type RoutingScoreBand,
  type SalesRepCandidate,
  selectTenantRoundRobinDeterministic,
  type TenantRoutingDecision,
} from '../../../shared/domain/leadRouting.js';
