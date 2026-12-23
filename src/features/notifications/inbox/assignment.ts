import {
  DEFAULT_MAX_PRESENCE_AGE_MS,
  hasFreshPresence,
  type OmnichannelOperatorLoad,
  type RouteConversationOptions,
  routeConversationByActiveCapacity,
} from './router.js';

/**
 * Claim atômico de atribuição do Inbox Unificado.
 *
 * O roteador (router.ts) só ESCOLHE o operador a partir de um snapshot de
 * carga — ele não reserva nada. Sem um claim atômico, duas conversas
 * simultâneas leem o mesmo snapshot, escolhem o mesmo operador e estouram
 * `maxConcurrentChats`, ou a mesma conversa é atribuída a dois atendentes.
 *
 * Contrato do store (obrigatório para quem implementar a persistência):
 * `tryClaim` precisa ser UMA escrita condicional atômica, nunca
 * ler-depois-escrever. Exemplo com Prisma quando existir o modelo de
 * conversa/atribuição:
 *
 *   const { count } = await prisma.conversation.updateMany({
 *     where: { id: conversationId, organizationId, assignedOperatorId: null },
 *     data: { assignedOperatorId: operatorId, assignmentKey: idempotencyKey },
 *   });
 *   // count === 1 → 'claimed'; count === 0 → reler para distinguir
 *   // 'already-mine' (mesma idempotencyKey) de 'already-assigned'.
 *
 * A checagem de capacidade do operador precisa estar na mesma transação
 * (ou sob advisory lock por operador) que o claim — checar capacidade fora
 * da transação reabre a corrida que este módulo existe para fechar.
 * Hoje ainda não há modelo de conversa/atribuição no schema nem chamador de
 * produção do roteador: este módulo fixa o contrato e a orquestração para o
 * wiring não nascer com a corrida (handoff schema: Pietro 11 / Mara 10).
 */
export type InboxClaimOutcome =
  | 'claimed'
  | 'already-mine'
  | 'already-assigned'
  | 'capacity-exceeded';

export type InboxReleaseOutcome = 'released' | 'already-released' | 'not-owner';
export type InboxTransferOutcome =
  | 'transferred'
  | 'already-transferred'
  | 'not-owner'
  | 'capacity-exceeded';

export interface InboxAssignmentStore {
  tryClaim(input: {
    organizationId: string;
    conversationId: string;
    operatorId: string;
    idempotencyKey: string;
  }): Promise<InboxClaimOutcome>;
  /**
   * Libera a atribuição (conversa encerrada/devolvida à fila) decrementando a
   * carga do dono na mesma escrita condicional. Sem release, a carga só sobe
   * e todo operador satura para sempre (vazamento de capacidade).
   * Só o dono atual libera: 'not-owner' não altera nada.
   */
  tryRelease(input: {
    organizationId: string;
    conversationId: string;
    operatorId: string;
    idempotencyKey: string;
  }): Promise<InboxReleaseOutcome>;
  /**
   * Transfere dono atual → novo operador numa escrita condicional única:
   * em 'capacity-exceeded' o dono original PERMANECE (nunca janela sem dono
   * nem dono duplo); replay com a mesma idempotencyKey = 'already-transferred'.
   */
  tryTransfer(input: {
    organizationId: string;
    conversationId: string;
    fromOperatorId: string;
    toOperatorId: string;
    idempotencyKey: string;
  }): Promise<InboxTransferOutcome>;
}

export type InboxAssignmentResult =
  | { status: 'assigned'; operatorId: string; idempotentReplay: boolean }
  | { status: 'already-assigned' }
  | { status: 'unassigned'; reason: 'no-eligible-operator' | 'capacity-exceeded' };

export interface AssignConversationInput {
  organizationId: string;
  conversationId: string;
  /** Obrigatória: retry do mesmo pedido reusa a chave e não duplica atribuição. */
  idempotencyKey: string;
  operators: readonly OmnichannelOperatorLoad[];
  /** Presença/canal repassados ao roteador (heartbeat stale não recebe). */
  routing?: RouteConversationOptions;
}

/**
 * Atribui a conversa com claim atômico e re-roteamento em corrida de
 * capacidade: se o operador escolhido lotou entre o snapshot e o claim
 * ('capacity-exceeded'), ele sai da lista e o próximo elegível é tentado —
 * nunca declara sucesso sem o store confirmar, e nunca rouba conversa já
 * atribuída a outro atendente ('already-assigned' encerra sem nova tentativa).
 */
export async function assignConversationAtomically(
  store: InboxAssignmentStore,
  input: AssignConversationInput,
): Promise<InboxAssignmentResult> {
  const { organizationId, conversationId, idempotencyKey } = input;
  if (!organizationId?.trim()) {
    throw new Error('Atribuição do Inbox Unificado exige organizationId (tenant).');
  }
  if (!conversationId?.trim()) {
    throw new Error('Atribuição do Inbox Unificado exige conversationId.');
  }
  if (!idempotencyKey?.trim()) {
    throw new Error('Atribuição do Inbox Unificado exige idempotencyKey.');
  }

  let candidates = [...input.operators];
  let sawCapacityExceeded = false;

  // Cada volta exclui ao menos um operador: o laço é limitado pela lista.
  while (candidates.length > 0) {
    let chosen: OmnichannelOperatorLoad;
    try {
      chosen = routeConversationByActiveCapacity(organizationId, candidates, input.routing);
    } catch {
      return {
        status: 'unassigned',
        reason: sawCapacityExceeded ? 'capacity-exceeded' : 'no-eligible-operator',
      };
    }

    const outcome = await store.tryClaim({
      organizationId,
      conversationId,
      operatorId: chosen.operatorId,
      idempotencyKey,
    });

    switch (outcome) {
      case 'claimed':
        return { status: 'assigned', operatorId: chosen.operatorId, idempotentReplay: false };
      case 'already-mine':
        return { status: 'assigned', operatorId: chosen.operatorId, idempotentReplay: true };
      case 'already-assigned':
        return { status: 'already-assigned' };
      case 'capacity-exceeded':
        sawCapacityExceeded = true;
        candidates = candidates.filter((op) => op.operatorId !== chosen.operatorId);
        break;
    }
  }

  return { status: 'unassigned', reason: 'capacity-exceeded' };
}

function requireAssignmentIds(ids: Record<string, string>): void {
  for (const [field, value] of Object.entries(ids)) {
    if (!value?.trim()) {
      throw new Error(`Atribuição do Inbox Unificado exige ${field}.`);
    }
  }
}

export type InboxReleaseResult =
  | { status: 'released'; idempotentReplay: boolean }
  | { status: 'not-owner' };

/** Devolve a conversa à fila liberando a capacidade do dono, idempotente. */
export async function releaseConversationAssignment(
  store: InboxAssignmentStore,
  input: {
    organizationId: string;
    conversationId: string;
    operatorId: string;
    idempotencyKey: string;
  },
): Promise<InboxReleaseResult> {
  requireAssignmentIds(input);
  const outcome = await store.tryRelease(input);
  if (outcome === 'not-owner') return { status: 'not-owner' };
  return { status: 'released', idempotentReplay: outcome === 'already-released' };
}

export type InboxTransferResult =
  | { status: 'transferred'; idempotentReplay: boolean }
  | { status: 'not-owner' }
  | { status: 'capacity-exceeded' };

/**
 * Transfere a conversa sem janela sem dono: ou o novo operador assume
 * atomicamente, ou o dono atual permanece. Transferir para si mesmo é
 * replay idempotente, não erro nem dupla contagem de carga.
 */
export async function transferConversationAssignment(
  store: InboxAssignmentStore,
  input: {
    organizationId: string;
    conversationId: string;
    fromOperatorId: string;
    toOperatorId: string;
    idempotencyKey: string;
  },
): Promise<InboxTransferResult> {
  requireAssignmentIds(input);
  if (input.fromOperatorId === input.toOperatorId) {
    return { status: 'transferred', idempotentReplay: true };
  }
  const outcome = await store.tryTransfer(input);
  switch (outcome) {
    case 'transferred':
      return { status: 'transferred', idempotentReplay: false };
    case 'already-transferred':
      return { status: 'transferred', idempotentReplay: true };
    case 'not-owner':
      return { status: 'not-owner' };
    case 'capacity-exceeded':
      return { status: 'capacity-exceeded' };
  }
}

export interface InboxAssignmentSnapshot {
  conversationId: string;
  operatorId: string;
  assignedAt: Date;
}

/**
 * Detecta atribuições órfãs: conversa com dono que sumiu (operador fora da
 * lista, de outro tenant, offline ou com heartbeat stale). Sem isto, o
 * claim protege a entrada mas a conversa fica presa num atendente ausente
 * até o SLA estourar sem ninguém ver.
 *
 * `orphanAfterMs` é a carência desde a atribuição para não devolver à fila
 * por flap momentâneo de presença logo após o claim. Retorna só do tenant,
 * ordenado deterministicamente por conversationId — quem chama devolve à
 * fila via release/transferência idempotentes deste módulo.
 */
export function findOrphanedAssignments(input: {
  organizationId: string;
  assignments: readonly InboxAssignmentSnapshot[];
  operators: readonly OmnichannelOperatorLoad[];
  now?: Date;
  maxPresenceAgeMs?: number;
  orphanAfterMs?: number;
}): InboxAssignmentSnapshot[] {
  if (!input.organizationId?.trim()) {
    throw new Error('Detecção de órfãs do Inbox exige organizationId (tenant).');
  }
  const now = input.now ?? new Date();
  const maxPresenceAgeMs = input.maxPresenceAgeMs ?? DEFAULT_MAX_PRESENCE_AGE_MS;
  const orphanAfterMs = input.orphanAfterMs ?? 5 * 60_000;
  const byId = new Map(input.operators.map((op) => [op.operatorId, op]));

  return input.assignments
    .filter((assignment) => {
      if (now.getTime() - assignment.assignedAt.getTime() < orphanAfterMs) return false;
      const owner = byId.get(assignment.operatorId);
      if (!owner) return true;
      if (owner.organizationId !== input.organizationId) return true;
      return !owner.online || !hasFreshPresence(owner, now, maxPresenceAgeMs);
    })
    .sort((a, b) => a.conversationId.localeCompare(b.conversationId));
}

export interface InboxRequeueAction {
  conversationId: string;
  fromOperatorId: string;
  /** breached antes de at-risk antes de within; órfã sem SLA conhecido por último. */
  slaState: 'breached' | 'at-risk' | 'within' | 'unknown';
}

/**
 * Plano de devolução à fila das atribuições órfãs, priorizado por SLA:
 * quem já estourou volta primeiro. Só planeja (determinístico, sem efeito
 * colateral) — a execução usa release/transferência idempotentes, então
 * reexecutar o plano não duplica devolução.
 */
export function planOrphanRequeue(input: {
  organizationId: string;
  assignments: readonly InboxAssignmentSnapshot[];
  operators: readonly OmnichannelOperatorLoad[];
  slaByConversationId?: ReadonlyMap<string, 'breached' | 'at-risk' | 'within' | 'responded'>;
  now?: Date;
  maxPresenceAgeMs?: number;
  orphanAfterMs?: number;
}): InboxRequeueAction[] {
  const rank = { breached: 0, 'at-risk': 1, within: 2, unknown: 3 } as const;
  return findOrphanedAssignments(input)
    .map((orphan) => {
      const sla = input.slaByConversationId?.get(orphan.conversationId);
      return {
        conversationId: orphan.conversationId,
        fromOperatorId: orphan.operatorId,
        slaState: (sla === 'responded' || sla === undefined ? 'unknown' : sla) as InboxRequeueAction['slaState'],
      };
    })
    .sort(
      (a, b) =>
        rank[a.slaState] - rank[b.slaState] ||
        a.conversationId.localeCompare(b.conversationId),
    );
}
