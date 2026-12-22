import type { SalesRepCandidate } from '../../../shared/domain/leadRouting.js';

export {
  selectTenantRoundRobinDeterministic,
  type SalesRepCandidate,
  type TenantRoutingDecision,
} from '../../../shared/domain/leadRouting.js';

export interface WeightedSalesRepCandidate extends SalesRepCandidate {
  /**
   * Peso de conversão ou performance (1 a 5, default 1).
   * Vendedores seniores ou com maior taxa de conversão recebem peso maior para leads quentes.
   */
  performanceWeight?: number;
}

/**
 * @deprecated Sem chamador de produção (Fatia 1 do roteamento, Agente 47):
 * a produção usa `selectTenantRoundRobinDeterministic` via
 * `src/shared/services/leadAssignment.service.ts`. Mantida só até a decisão
 * do coordenador (Ravi 40) de aposentar ou nomear como estratégia; não ligar
 * em caminho novo. O índice retornado indexa a lista filtrada de disponíveis,
 * então muda de significado quando a disponibilidade muda.
 */
export function assignLeadRoundRobinAvailableOnly(params: {
  candidates: readonly SalesRepCandidate[];
  lastAssignedIndex: number;
}): { assignedRep: SalesRepCandidate; nextIndex: number } {
  const available = params.candidates.filter((c) => c.active && !c.onVacation);
  if (available.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }
  const nextIndex = (params.lastAssignedIndex + 1) % available.length;
  return {
    assignedRep: available[nextIndex],
    nextIndex,
  };
}

/**
 * @deprecated Sem chamador de produção (Fatia 1 do roteamento, Agente 47):
 * peso/score reais dependem de schema + ficha C2 (Fatia 2). Mantida só até a
 * decisão do coordenador (Ravi 40); não ligar em caminho novo.
 *
 * Trilha C.2 (Squad 40 — CRM & Pipeline / Agentes 44 Lola & 47 Dante).
 * Distribuição inteligente de leads com base no score/temperatura do lead em tempo real:
 * - Leads quentes (score >= 75) são distribuídos em round-robin entre os closers de alta performance (peso >= 2).
 * - Caso não haja top performers disponíveis ou o lead tenha score padrão, distribui entre todos os closers disponíveis.
 */
export function assignLeadWeightedByScore(params: {
  candidates: readonly WeightedSalesRepCandidate[];
  leadScore: number;
  lastAssignedIndex: number;
}): { assignedRep: WeightedSalesRepCandidate; nextIndex: number } {
  const available = params.candidates.filter((c) => c.active && !c.onVacation);
  if (available.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }

  if (params.leadScore >= 75) {
    const topPerformers = available.filter((c) => (c.performanceWeight ?? 1) >= 2);
    if (topPerformers.length > 0) {
      const nextIndex = (params.lastAssignedIndex + 1) % topPerformers.length;
      return {
        assignedRep: topPerformers[nextIndex],
        nextIndex,
      };
    }
  }

  const nextIndex = (params.lastAssignedIndex + 1) % available.length;
  return {
    assignedRep: available[nextIndex],
    nextIndex,
  };
}
