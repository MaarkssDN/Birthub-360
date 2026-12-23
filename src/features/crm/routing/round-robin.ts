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

/**
 * Trilha de decisão retornada por `selectTenantRoundRobinDeterministic` — usada para
 * auditoria e para persistir o `nextCursor` no store do chamador (Redis INCR, DB etc.).
 * Não contém PII: apenas ids de candidatos e metadados da decisão.
 */
export interface TenantRoutingDecision {
  /** Id do candidato selecionado. */
  assignedRepId: string;
  /** Cursor a ser persistido pelo chamador para a próxima atribuição deste tenant. */
  nextCursor: number;
  /** Offset determinístico derivado do tenantId (descorrelaciona tenants distintos). */
  tenantOffset: number;
  /** Ids dos candidatos elegíveis na ordem canônica (ordenados por id). */
  eligibleRepIds: readonly string[];
  /** Motivo legível da decisão, para trilha de auditoria. */
  reason: string;
}

/**
 * Hash estável (FNV-1a 32-bit) de uma string. Determinístico entre processos e
 * plataformas — usado apenas para derivar um offset de partição por tenant.
 */
function stableHash(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Round-robin determinístico escopado por tenant (SQUAD40-47-ROUTING).
 *
 * Propriedades:
 * - **Determinístico**: mesma `(tenantId, cursor, conjunto de candidatos)` sempre
 *   produz o mesmo candidato, independentemente da ordem do array de entrada
 *   (ordenação canônica por `id`).
 * - **Sem estado global**: a função é pura; o cursor é injetado e devolvido em
 *   `nextCursor`. Persistência/concorrência ficam a cargo do chamador (ex.:
 *   `INCR roundrobin:<tenant>:cursor` em Redis, como em `leadAssignment.service.ts`).
 * - **Descorrelacionado por tenant**: `tenantOffset = stableHash(tenantId) % n`
 *   faz tenants distintos começarem em pontos diferentes do rodízio, sem estado
 *   compartilhado.
 * - **Distribuição equilibrada**: `cursor` conta as atribuições já realizadas
 *   (0 = nenhuma). Como `cursor` incrementa de 1 em 1, em `n` atribuições
 *   consecutivas cada elegível recebe exatamente 1 lead (±1 quando a
 *   disponibilidade muda entre chamadas — ver testes de redistribuição).
 *
 * Lança erro quando não há candidato `active && !onVacation` (ausência observável,
 * nunca atribuição silenciosa).
 */
export function selectTenantRoundRobinDeterministic(params: {
  tenantId: string;
  candidates: readonly SalesRepCandidate[];
  /** Quantidade de atribuições já realizadas pelo tenant (0 = primeira). */
  cursor: number;
}): TenantRoutingDecision {
  // Safe integer: acima de 2^53-1, cursor+1 === cursor e o rodízio trava
  // no mesmo vendedor para sempre, sem erro.
  if (!Number.isSafeInteger(params.cursor) || params.cursor < 0) {
    throw new Error(`Cursor de roteamento inválido: ${params.cursor} (esperado inteiro >= 0).`);
  }
  // tenantId com espaços de borda (' org-1 ') é o mesmo tenant: sem trim,
  // o hash/offset e a trilha divergiam do id limpo e o mesmo tenant caía em
  // dois rodízios paralelos conforme a origem do payload/import.
  const tenantId = params.tenantId.trim();
  if (tenantId.length === 0) {
    throw new Error('tenantId é obrigatório para roteamento round-robin determinístico.');
  }

  // Ordem canônica por id: elimina dependência da ordem de chegada do array.
  // Comparação por codepoint, nunca localeCompare: o locale/ICU do processo
  // muda a ordem ('Rep-B' × 'rep-a') entre ambientes, e a mesma entrada
  // deixava de ser determinística entre processos — a propriedade central
  // desta função.
  const eligible = availableCandidates(params.candidates)
    .slice()
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  if (eligible.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }

  const tenantOffset = stableHash(tenantId) % eligible.length;
  const index =
    (((params.cursor + tenantOffset) % eligible.length) + eligible.length) % eligible.length;
  const assigned = eligible[index];

  return {
    assignedRepId: assigned.id,
    nextCursor: params.cursor + 1,
    tenantOffset,
    eligibleRepIds: eligible.map((c) => c.id),
    reason: `round-robin tenant=${tenantId} cursor=${params.cursor} offset=${tenantOffset} eligible=${eligible.length}`,
  };
}
