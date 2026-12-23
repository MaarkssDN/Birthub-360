/**
 * B2-19 — schema + chamador LOCAL/SINTÉTICO (decisão de Marcelo 19/12/2026 11:31 BRT).
 * Nada aqui é produção: store em memória, mapa conta→organização injetado e
 * dados sintéticos. O caminho webhook→roteador→claim→SLA é exercitado de
 * ponta a ponta sem banco, sem rede e sem dados reais.
 */
import { z } from 'zod';
import {
  assignConversationAtomically,
  type InboxAssignmentStore,
  type InboxClaimOutcome,
} from './assignment';
import type { OmnichannelOperatorLoad } from './router';
import { evaluateInboxSla, firstResponseDeadline, type InboxSlaState } from './sla';

export const b219ConversationSchema = z.strictObject({
  organizationId: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200),
  channel: z.string().trim().min(1).max(50),
  contactKey: z.string().trim().min(1).max(200),
  receivedAt: z.date(),
  firstResponseSlaMinutes: z.number().int().positive().max(525_600),
});
export type B219Conversation = z.infer<typeof b219ConversationSchema>;

export const b219AssignmentSchema = z.strictObject({
  organizationId: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200),
  operatorId: z.string().trim().min(1).max(200),
  idempotencyKey: z.string().trim().min(1).max(200),
  claimedAt: z.date(),
});
export type B219Assignment = z.infer<typeof b219AssignmentSchema>;

export const b219WebhookEventSchema = z.strictObject({
  accountId: z.string().trim().min(1).max(200),
  conversationId: z.string().trim().min(1).max(200),
  channel: z.string().trim().min(1).max(50),
  contactKey: z.string().trim().min(1).max(200),
  receivedAt: z.date(),
  firstResponseSlaMinutes: z.number().int().positive().max(525_600),
});
export type B219WebhookEvent = z.infer<typeof b219WebhookEventSchema>;

/** Store sintético em memória que cumpre o contrato de claim atômico. */
export class B219LocalStore implements InboxAssignmentStore {
  readonly conversations = new Map<string, B219Conversation>();
  readonly assignments = new Map<string, B219Assignment>();
  private readonly seenKeys = new Map<string, string>();

  saveConversation(conversation: B219Conversation): B219Conversation {
    const parsed = b219ConversationSchema.parse(conversation);
    this.conversations.set(`${parsed.organizationId}:${parsed.conversationId}`, parsed);
    return parsed;
  }

  async tryClaim(input: {
    organizationId: string;
    conversationId: string;
    operatorId: string;
    idempotencyKey: string;
  }): Promise<InboxClaimOutcome> {
    const key = `${input.organizationId}:${input.conversationId}`;
    const priorKeyOwner = this.seenKeys.get(input.idempotencyKey);
    if (priorKeyOwner) return priorKeyOwner === input.operatorId ? 'already-mine' : 'already-assigned';
    const existing = this.assignments.get(key);
    if (existing) return existing.operatorId === input.operatorId ? 'already-mine' : 'already-assigned';
    const assignment = b219AssignmentSchema.parse({ ...input, claimedAt: new Date() });
    this.assignments.set(key, assignment);
    this.seenKeys.set(input.idempotencyKey, input.operatorId);
    return 'claimed';
  }

  async tryRelease(): Promise<'already-released'> {
    return 'already-released';
  }

  async tryTransfer(): Promise<'not-owner'> {
    return 'not-owner';
  }
}

export type B219CallerResult =
  | { status: 'assigned'; organizationId: string; operatorId: string; slaState: InboxSlaState; deadline: Date }
  | { status: 'unassigned' | 'already-assigned' | 'unknown-account'; organizationId?: string; slaState?: InboxSlaState };

/** Chamador local: webhook → mapa conta→org → schema → roteador/claim → SLA. */
export async function handleB219WebhookLocal(input: {
  event: B219WebhookEvent;
  accountToOrganization: ReadonlyMap<string, string>;
  operators: readonly OmnichannelOperatorLoad[];
  store: B219LocalStore;
  now?: Date;
}): Promise<B219CallerResult> {
  const event = b219WebhookEventSchema.parse(input.event);
  const organizationId = input.accountToOrganization.get(event.accountId);
  if (!organizationId) return { status: 'unknown-account' };
  const conversation = input.store.saveConversation({
    organizationId,
    conversationId: event.conversationId,
    channel: event.channel,
    contactKey: event.contactKey,
    receivedAt: event.receivedAt,
    firstResponseSlaMinutes: event.firstResponseSlaMinutes,
  });
  const now = input.now ?? new Date();
  const slaState = evaluateInboxSla(conversation, now);
  const result = await assignConversationAtomically(input.store, {
    organizationId,
    conversationId: conversation.conversationId,
    idempotencyKey: `b219:${event.accountId}:${event.conversationId}`,
    operators: input.operators,
    routing: { now, channel: event.channel },
  });
  if (result.status === 'assigned') {
    return {
      status: 'assigned',
      organizationId,
      operatorId: result.operatorId,
      slaState,
      deadline: firstResponseDeadline(conversation),
    };
  }
  return { status: result.status, organizationId, slaState };
}
