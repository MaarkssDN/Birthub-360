/**
 * Seletor puro de roteamento de leads (Agente 47 — Dante, Fatia 1).
 *
 * Mora em `src/shared/domain/` porque o consumidor de produção
 * (`src/shared/services/leadAssignment.service.ts`) não pode importar de
 * `src/features/**` (regra `no-cross-feature-imports` do dependency-cruiser).
 * `src/features/crm/routing/round-robin.ts` re-exporta estes símbolos para
 * compatibilidade com os testes/imports existentes — fonte única é este arquivo.
 */

export interface SalesRepCandidate {
  id: string;
  name: string;
  active: boolean;
  onVacation: boolean;
  /** Usado só na ordem canônica `createdAt-id`; ausente vai para o fim. */
  createdAt?: Date | string | null;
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
  /** Ids dos candidatos elegíveis na ordem canônica aplicada. */
  eligibleRepIds: readonly string[];
  /** Estratégia/versão da decisão, para trilha de auditoria. */
  strategy: 'tenant-round-robin-v1';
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

function createdAtTime(candidate: SalesRepCandidate): number {
  if (candidate.createdAt == null) return Number.POSITIVE_INFINITY;
  const time =
    candidate.createdAt instanceof Date
      ? candidate.createdAt.getTime()
      : new Date(candidate.createdAt).getTime();
  return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time;
}

/**
 * Round-robin determinístico escopado por tenant (SQUAD40-47-ROUTING).
 *
 * Propriedades:
 * - **Determinístico**: mesma `(tenantId, cursor, conjunto de candidatos, ordem)`
 *   sempre produz o mesmo candidato, independentemente da ordem do array de entrada.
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
 * - **Ordem canônica**: `id` (default, comportamento histórico) ou
 *   `createdAt-id` (ordem de entrada do closer com desempate por id — a ordem
 *   que a produção já usava, agora sem depender de empate de timestamp).
 *   Ids duplicados contam uma vez só (primeira ocorrência).
 *
 * Lança erro quando não há candidato `active && !onVacation`, quando o cursor
 * não é inteiro ≥ 0 ou quando o tenantId é vazio (ausência observável, nunca
 * atribuição silenciosa).
 */
export function selectTenantRoundRobinDeterministic(params: {
  tenantId: string;
  candidates: readonly SalesRepCandidate[];
  /** Quantidade de atribuições já realizadas pelo tenant (0 = primeira). */
  cursor: number;
  canonicalOrder?: 'id' | 'createdAt-id';
}): TenantRoutingDecision {
  // Safe integer: acima de 2^53-1, cursor+1 === cursor e o rodízio trava
  // no mesmo vendedor para sempre, sem erro.
  if (!Number.isSafeInteger(params.cursor) || params.cursor < 0) {
    throw new Error(
      `Cursor de roteamento inválido: ${params.cursor} (esperado inteiro maior ou igual a zero).`,
    );
  }
  // tenantId com espaços de borda (' org-1 ') é o mesmo tenant: sem trim,
  // o hash/offset e a trilha divergiam do id limpo e o mesmo tenant caía em
  // dois rodízios paralelos conforme a origem do payload/import.
  const tenantId = params.tenantId.trim();
  if (tenantId.length === 0) {
    throw new Error('tenantId é obrigatório para roteamento round-robin determinístico.');
  }

  const canonicalOrder = params.canonicalOrder ?? 'id';
  const eligibleById = new Map<string, SalesRepCandidate>();
  for (const candidate of params.candidates) {
    const id = candidate.id.trim();
    if (id.length === 0) {
      throw new Error('Candidato de round-robin sem id válido.');
    }
    if (candidate.active && !candidate.onVacation && !eligibleById.has(id)) {
      eligibleById.set(id, id === candidate.id ? candidate : { ...candidate, id });
    }
  }
  // Ordem canônica por id: comparação por codepoint, nunca localeCompare — o
  // locale/ICU do processo muda a ordem ('Rep-B' × 'rep-a') entre ambientes e
  // quebrava o determinismo entre processos.
  const eligible = [...eligibleById.values()].sort((a, b) => {
    if (canonicalOrder === 'createdAt-id') {
      const byCreatedAt = createdAtTime(a) - createdAtTime(b);
      if (byCreatedAt !== 0) return byCreatedAt;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  if (eligible.length === 0) {
    throw new Error(
      'Nenhum vendedor ativo e disponível (fora de férias) para atribuição round-robin.',
    );
  }

  const tenantOffset = stableHash(tenantId) % eligible.length;
  const index = (params.cursor + tenantOffset) % eligible.length;
  const assigned = eligible[index];

  return {
    assignedRepId: assigned.id,
    nextCursor: params.cursor + 1,
    tenantOffset,
    eligibleRepIds: eligible.map((c) => c.id),
    strategy: 'tenant-round-robin-v1',
    reason: `round-robin tenant=${tenantId} cursor=${params.cursor} offset=${tenantOffset} eligible=${eligible.length} order=${canonicalOrder}`,
  };
}
