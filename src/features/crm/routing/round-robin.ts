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
 * Candidatos elegíveis sem duplicidade: o mesmo `id` repetido (ex.: join que
 * duplica linhas, retry que remonta a lista) não pode ocupar duas posições do
 * rodízio nem receber o dobro de leads. Id vazio é erro observável —
 * candidato sem identidade não é atribuível.
 *
 * Duas armadilhas da deduplicação ingênua (primeira ocorrência vence):
 * - Ocorrência inelegível primeiro (linha velha inativa/de férias do join)
 *   bloqueava a ocorrência elegível do mesmo id: vendedor disponível nunca
 *   recebia lead — ou a função lançava "nenhum vendedor" havendo um. A
 *   elegibilidade é do id: basta uma ocorrência ativa e fora de férias.
 * - Id com espaços de borda (' rep-1 ') não casava com 'rep-1': ocupava
 *   posição extra no rodízio e, se sorteado, devolvia id fantasma que não
 *   é o vendedor para posse/contagem/histórico. Id normalizado com trim.
 * A ordem é a da primeira aparição do id; os dados são os da primeira
 * ocorrência elegível.
 */
function availableCandidates<T extends SalesRepCandidate>(candidates: readonly T[]): T[] {
  const order: string[] = [];
  const eligibleById = new Map<string, T>();
  for (const candidate of candidates) {
    const id = candidate.id.trim();
    if (id.length === 0) {
      throw new Error('Candidato de round-robin sem id válido.');
    }
    if (!order.includes(id)) order.push(id);
    if (candidate.active && !candidate.onVacation && !eligibleById.has(id)) {
      eligibleById.set(id, id === candidate.id ? candidate : { ...candidate, id });
    }
  }
  const available: T[] = [];
  for (const id of order) {
    const candidate = eligibleById.get(id);
    if (candidate) available.push(candidate);
  }
  return available;
}

/**
 * `lastAssignedIndex` vem de estado persistido pelo chamador (Redis/DB); valor
 * corrompido (NaN, fracionário, < -1) gerava índice negativo/NaN e
 * `assignedRep: undefined` silencioso. Falha explícita em vez de atribuição
 * fantasma: -1 = nenhuma atribuição ainda, >= 0 = última posição usada.
 */
function assertValidLastAssignedIndex(lastAssignedIndex: number): void {
  if (!Number.isSafeInteger(lastAssignedIndex) || lastAssignedIndex < -1) {
    throw new Error(`lastAssignedIndex inválido: ${lastAssignedIndex} (esperado inteiro >= -1).`);
  }
}

function nextIndexFrom(lastAssignedIndex: number, total: number): number {
  assertValidLastAssignedIndex(lastAssignedIndex);
  return (lastAssignedIndex + 1) % total;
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
  const available = availableCandidates(params.candidates);
  if (available.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }
  const nextIndex = nextIndexFrom(params.lastAssignedIndex, available.length);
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
  if (!Number.isFinite(params.leadScore)) {
    throw new Error(`leadScore inválido: ${params.leadScore} (esperado número finito).`);
  }
  const available = availableCandidates(params.candidates);
  if (available.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }

  if (params.leadScore >= 75) {
    assertValidLastAssignedIndex(params.lastAssignedIndex);
    const isTop = (c: WeightedSalesRepCandidate) =>
      Number.isFinite(c.performanceWeight) && (c.performanceWeight as number) >= 2;
    if (available.some(isTop)) {
      // Um único espaço de cursor: nextIndex é sempre a posição na lista
      // COMPLETA de disponíveis. Antes, lead quente devolvia índice do
      // subconjunto top-performer e o chamador persistia esse valor como
      // lastAssignedIndex da próxima chamada (quente ou normal) — espaços
      // diferentes, distribuição enviesada e repetição do mesmo vendedor
      // ao alternar lead quente/normal. Agora: a partir da última posição,
      // avança ciclicamente até o próximo top performer.
      for (let step = 1; step <= available.length; step++) {
        const index = (params.lastAssignedIndex + step) % available.length;
        if (isTop(available[index])) {
          return { assignedRep: available[index], nextIndex: index };
        }
      }
    }
  }

  const nextIndex = nextIndexFrom(params.lastAssignedIndex, available.length);
  return {
    assignedRep: available[nextIndex],
    nextIndex,
  };
}

