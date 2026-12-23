import { describe, expect, it } from 'vitest';
import {
  assignConversationAtomically,
  findDuplicateOpenConversations,
  normalizeInboxContactKey,
  findOrphanedAssignments,
  planOrphanRequeue,
  renewAssignmentLease,
  releaseConversationAssignment,
  transferConversationAssignment,
  type InboxAssignmentStore,
} from '@/features/notifications/inbox/assignment';
import { routeConversationByActiveCapacity } from '@/features/notifications/inbox/router';
import {
  evaluateInboxSla,
  firstResponseDeadline,
  orderInboxQueueBySla,
  type InboxConversationSla,
} from '@/features/notifications/inbox/sla';
import type { OmnichannelOperatorLoad } from '@/features/notifications/inbox/router';

const op = (operatorId: string, active = 0, max = 5): OmnichannelOperatorLoad => ({
  operatorId,
  organizationId: 'org-1',
  online: true,
  activeChatsCount: active,
  maxConcurrentChats: max,
});

/**
 * Store fake com seção crítica síncrona = claim atômico de verdade dentro do
 * processo de teste: quem chama primeiro grava; o segundo enxerga o estado já
 * gravado, como num updateMany condicional no banco.
 */
function fakeStore(capacity: Record<string, number>) {
  const assigned = new Map<string, { operatorId: string; key: string }>();
  const load = new Map<string, number>();
  const store: InboxAssignmentStore = {
    async tryClaim({ organizationId, conversationId, operatorId, idempotencyKey }) {
      const existing = assigned.get(`${organizationId}:${conversationId}`);
      if (existing) {
        return existing.key === idempotencyKey && existing.operatorId === operatorId
          ? 'already-mine'
          : 'already-assigned';
      }
      if ((load.get(operatorId) ?? 0) >= (capacity[operatorId] ?? 0)) {
        return 'capacity-exceeded';
      }
      load.set(operatorId, (load.get(operatorId) ?? 0) + 1);
      assigned.set(`${organizationId}:${conversationId}`, {
        operatorId,
        key: idempotencyKey,
      });
      return 'claimed';
    },
    async tryRelease({ organizationId, conversationId, operatorId }) {
      const key = `${organizationId}:${conversationId}`;
      const existing = assigned.get(key);
      if (!existing) return 'already-released';
      if (existing.operatorId !== operatorId) return 'not-owner';
      assigned.delete(key);
      load.set(operatorId, Math.max(0, (load.get(operatorId) ?? 1) - 1));
      return 'released';
    },
    async tryTransfer({ organizationId, conversationId, fromOperatorId, toOperatorId, idempotencyKey }) {
      const key = `${organizationId}:${conversationId}`;
      const existing = assigned.get(key);
      if (existing?.operatorId === toOperatorId && existing.key === idempotencyKey) {
        return 'already-transferred';
      }
      if (!existing || existing.operatorId !== fromOperatorId) return 'not-owner';
      if (fromOperatorId === toOperatorId) return 'already-transferred';
      if ((load.get(toOperatorId) ?? 0) >= (capacity[toOperatorId] ?? 0)) {
        return 'capacity-exceeded';
      }
      load.set(fromOperatorId, Math.max(0, (load.get(fromOperatorId) ?? 1) - 1));
      load.set(toOperatorId, (load.get(toOperatorId) ?? 0) + 1);
      assigned.set(key, { operatorId: toOperatorId, key: idempotencyKey });
      return 'transferred';
    },
  };
  return { store, assigned, load };
}

describe('assignConversationAtomically', () => {
  it('corrida pela mesma conversa: um claim vence, o outro não rouba', async () => {
    const { store } = fakeStore({ 'op-a': 5, 'op-b': 5 });
    const base = { organizationId: 'org-1', conversationId: 'conv-1', operators: [op('op-a'), op('op-b')] };
    const [r1, r2] = await Promise.all([
      assignConversationAtomically(store, { ...base, idempotencyKey: 'k1' }),
      assignConversationAtomically(store, { ...base, idempotencyKey: 'k2' }),
    ]);
    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual(['already-assigned', 'assigned']);
  });

  it('retry com a mesma idempotencyKey é replay idempotente, sem duplicar', async () => {
    const { store, load } = fakeStore({ 'op-a': 5 });
    const input = {
      organizationId: 'org-1',
      conversationId: 'conv-1',
      idempotencyKey: 'k1',
      operators: [op('op-a')],
    };
    const first = await assignConversationAtomically(store, input);
    const retry = await assignConversationAtomically(store, input);
    expect(first).toEqual({ status: 'assigned', operatorId: 'op-a', idempotentReplay: false });
    expect(retry).toEqual({ status: 'assigned', operatorId: 'op-a', idempotentReplay: true });
    expect(load.get('op-a')).toBe(1);
  });

  it('capacidade estoura no claim → re-roteia para o próximo elegível', async () => {
    // Snapshot diz op-a livre, mas o store (verdade) já está no limite dele.
    const { store } = fakeStore({ 'op-a': 0, 'op-b': 5 });
    const result = await assignConversationAtomically(store, {
      organizationId: 'org-1',
      conversationId: 'conv-9',
      idempotencyKey: 'k9',
      operators: [op('op-a', 0), op('op-b', 4)],
    });
    expect(result).toEqual({ status: 'assigned', operatorId: 'op-b', idempotentReplay: false });
  });

  it('todos lotados no claim → unassigned honesto, nunca falso sucesso', async () => {
    const { store } = fakeStore({ 'op-a': 0 });
    const result = await assignConversationAtomically(store, {
      organizationId: 'org-1',
      conversationId: 'conv-2',
      idempotencyKey: 'k2',
      operators: [op('op-a')],
    });
    expect(result).toEqual({ status: 'unassigned', reason: 'capacity-exceeded' });
  });

  it('tenant/idempotencyKey ausentes → erro antes de qualquer claim', async () => {
    const { store } = fakeStore({ 'op-a': 5 });
    await expect(
      assignConversationAtomically(store, {
        organizationId: '',
        conversationId: 'c',
        idempotencyKey: 'k',
        operators: [op('op-a')],
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(
      assignConversationAtomically(store, {
        organizationId: 'org-1',
        conversationId: 'c',
        idempotencyKey: '',
        operators: [op('op-a')],
      }),
    ).rejects.toThrow(/idempotencyKey/);
  });
});

const conv = (overrides: Partial<InboxConversationSla>): InboxConversationSla => ({
  conversationId: 'conv-1',
  organizationId: 'org-1',
  receivedAt: new Date('2026-12-15T12:00:00Z'),
  firstResponseSlaMinutes: 30,
  ...overrides,
});

describe('SLA de primeira resposta', () => {
  it('deadline = receivedAt + SLA; SLA inválido → erro', () => {
    expect(firstResponseDeadline(conv({})).toISOString()).toBe('2026-12-15T12:30:00.000Z');
    expect(() => firstResponseDeadline(conv({ firstResponseSlaMinutes: 0 }))).toThrow(/positivo/);
    expect(() => firstResponseDeadline(conv({ firstResponseSlaMinutes: 1.5 }))).toThrow(/positivo/);
    expect(() => firstResponseDeadline(conv({ firstResponseSlaMinutes: 525_601 }))).toThrow(/positivo/);
    expect(() =>
      evaluateInboxSla(
        conv({ pausedIntervals: Array.from({ length: 1001 }, () => ({ startedAt: new Date() })) }),
        new Date(),
      ),
    ).toThrow(/intervalos/);
  });

  it('within → at-risk (últimos 20%) → breached; respondida sai do SLA', () => {
    expect(evaluateInboxSla(conv({}), new Date('2026-12-15T12:10:00Z'))).toBe('within');
    expect(() => evaluateInboxSla(conv({}), new Date('2026-12-15T12:10:00Z'), 1.5)).toThrow();
    expect(() => evaluateInboxSla(conv({}), new Date('2026-12-15T12:10:00Z'), -0.1)).toThrow();
    expect(() => evaluateInboxSla(conv({}), new Date('2026-12-15T12:10:00Z'), Number.NaN)).toThrow();
    expect(() => evaluateInboxSla(conv({}), new Date(Number.NaN))).toThrow();
    expect(evaluateInboxSla(conv({}), new Date('2026-12-15T12:25:00Z'))).toBe('at-risk');
    expect(evaluateInboxSla(conv({}), new Date('2026-12-15T12:30:00Z'))).toBe('breached');
    expect(
      evaluateInboxSla(
        conv({ firstRespondedAt: new Date('2026-12-15T12:05:00Z') }),
        new Date('2026-12-15T13:00:00Z'),
      ),
    ).toBe('responded');
  });

  it('fila ordenada por prazo, só do tenant, sem respondidas, desempate estável', () => {
    const now = new Date('2026-12-15T12:40:00Z');
    const queue = orderInboxQueueBySla(
      'org-1',
      [
        conv({ conversationId: 'conv-nova', receivedAt: new Date('2026-12-15T12:35:00Z') }),
        conv({ conversationId: 'conv-estourada', receivedAt: new Date('2026-12-15T11:50:00Z') }),
        conv({ conversationId: 'conv-outro-tenant', organizationId: 'org-2' }),
        conv({
          conversationId: 'conv-respondida',
          firstRespondedAt: new Date('2026-12-15T12:01:00Z'),
        }),
      ],
      now,
    );
    expect(queue.map((c) => c.conversationId)).toEqual(['conv-estourada', 'conv-nova']);
  });
});

describe('presença e canal no roteamento (3ª frente)', () => {
  const now = new Date('2026-12-15T21:00:00Z');
  it('online com heartbeat stale não recebe; heartbeat fresco recebe', () => {
    const stale = { ...op('op-stale'), lastSeenAt: new Date(now.getTime() - 10 * 60_000) };
    const fresh = { ...op('op-fresh', 4), lastSeenAt: new Date(now.getTime() - 5_000) };
    expect(routeConversationByActiveCapacity('org-1', [stale, fresh], { now }).operatorId).toBe('op-fresh');
    expect(() => routeConversationByActiveCapacity('org-1', [stale], { now })).toThrow(/Nenhum operador/);
  });
  it('canal da conversa filtra quem não atende o canal', () => {
    const wa = { ...op('op-wa', 4), channels: ['whatsapp'] };
    const email = { ...op('op-email', 0), channels: ['email'] };
    expect(
      routeConversationByActiveCapacity('org-1', [email, wa], { channel: 'whatsapp' }).operatorId,
    ).toBe('op-wa');
  });
});

describe('release e transferência (3ª frente)', () => {
  it('release libera capacidade, é idempotente e só o dono libera', async () => {
    const { store, load } = fakeStore({ 'op-a': 1 });
    await assignConversationAtomically(store, {
      organizationId: 'org-1', conversationId: 'c1', idempotencyKey: 'k1', operators: [op('op-a')],
    });
    const wrong = await releaseConversationAssignment(store, {
      organizationId: 'org-1', conversationId: 'c1', operatorId: 'op-b', idempotencyKey: 'r0',
    });
    expect(wrong).toEqual({ status: 'not-owner' });
    expect(load.get('op-a')).toBe(1);
    const rel = { organizationId: 'org-1', conversationId: 'c1', operatorId: 'op-a', idempotencyKey: 'r1' };
    expect(await releaseConversationAssignment(store, rel)).toEqual({ status: 'released', idempotentReplay: false });
    expect(await releaseConversationAssignment(store, rel)).toEqual({ status: 'released', idempotentReplay: true });
    expect(load.get('op-a')).toBe(0);
  });

  it('transferência move carga atomicamente; destino lotado mantém dono original', async () => {
    const { store, assigned, load } = fakeStore({ 'op-a': 5, 'op-b': 0, 'op-c': 5 });
    await assignConversationAtomically(store, {
      organizationId: 'org-1', conversationId: 'c1', idempotencyKey: 'k1', operators: [op('op-a')],
    });
    const blocked = await transferConversationAssignment(store, {
      organizationId: 'org-1', conversationId: 'c1', fromOperatorId: 'op-a', toOperatorId: 'op-b', idempotencyKey: 't1',
    });
    expect(blocked).toEqual({ status: 'capacity-exceeded' });
    expect(assigned.get('org-1:c1')?.operatorId).toBe('op-a');
    const move = {
      organizationId: 'org-1', conversationId: 'c1', fromOperatorId: 'op-a', toOperatorId: 'op-c', idempotencyKey: 't2',
    };
    expect(await transferConversationAssignment(store, move)).toEqual({ status: 'transferred', idempotentReplay: false });
    expect(await transferConversationAssignment(store, move)).toEqual({ status: 'transferred', idempotentReplay: true });
    expect(load.get('op-a')).toBe(0);
    expect(load.get('op-c')).toBe(1);
  });
  it('transferir para si mesmo sem ser dono não declara sucesso', async () => {
    const { store } = fakeStore({ 'op-a': 5, 'op-b': 5 });
    await assignConversationAtomically(store, {
      organizationId: 'org-1', conversationId: 'c1', idempotencyKey: 'k1', operators: [op('op-a')],
    });
    expect(await transferConversationAssignment(store, {
      organizationId: 'org-1', conversationId: 'c1', fromOperatorId: 'op-b', toOperatorId: 'op-b', idempotencyKey: 't-self',
    })).toEqual({ status: 'not-owner' });
    expect(await transferConversationAssignment(store, {
      organizationId: 'org-1', conversationId: 'c1', fromOperatorId: 'op-a', toOperatorId: 'op-a', idempotencyKey: 't-self-2',
    })).toEqual({ status: 'transferred', idempotentReplay: true });
  });
});

describe('atribuições órfãs (4ª frente)', () => {
  const now = new Date('2026-12-16T06:30:00Z');
  const old = new Date(now.getTime() - 30 * 60_000);
  it('dono sumido/offline/stale/outro tenant vira órfã; dono presente e claim recente não', () => {
    const orphans = findOrphanedAssignments({
      organizationId: 'org-1',
      now,
      assignments: [
        { conversationId: 'c-sumiu', operatorId: 'op-x', assignedAt: old },
        { conversationId: 'c-offline', operatorId: 'op-off', assignedAt: old },
        { conversationId: 'c-stale', operatorId: 'op-stale', assignedAt: old },
        { conversationId: 'c-outro-tenant', operatorId: 'op-t2', assignedAt: old },
        { conversationId: 'c-ok', operatorId: 'op-ok', assignedAt: old },
        { conversationId: 'c-recente', operatorId: 'op-x', assignedAt: now },
      ],
      operators: [
        { ...op('op-off'), online: false },
        { ...op('op-stale'), lastSeenAt: new Date(now.getTime() - 10 * 60_000) },
        { ...op('op-t2'), organizationId: 'org-2' },
        { ...op('op-ok'), lastSeenAt: now },
      ],
    });
    expect(orphans.map((o) => o.conversationId)).toEqual([
      'c-offline',
      'c-outro-tenant',
      'c-stale',
      'c-sumiu',
    ]);
  });
});

describe('justiça de roteamento e plano de devolução (5ª frente)', () => {
  it('empate de ocupação: quem está há mais tempo sem receber ganha', () => {
    const now = new Date('2026-12-16T08:30:00Z');
    const recent = { ...op('op-a'), lastAssignedAt: new Date(now.getTime() - 60_000) };
    const waiting = { ...op('op-b'), lastAssignedAt: new Date(now.getTime() - 3_600_000) };
    expect(routeConversationByActiveCapacity('org-1', [recent, waiting]).operatorId).toBe('op-b');
    const never = op('op-c');
    expect(routeConversationByActiveCapacity('org-1', [waiting, never]).operatorId).toBe('op-c');
  });

  it('plano de devolução prioriza SLA estourado e é determinístico', () => {
    const now = new Date('2026-12-16T08:30:00Z');
    const old = new Date(now.getTime() - 30 * 60_000);
    const plan = planOrphanRequeue({
      organizationId: 'org-1',
      now,
      assignments: [
        { conversationId: 'c-within', operatorId: 'op-x', assignedAt: old },
        { conversationId: 'c-breached', operatorId: 'op-x', assignedAt: old },
        { conversationId: 'c-unknown', operatorId: 'op-x', assignedAt: old },
      ],
      operators: [],
      slaByConversationId: new Map([
        ['c-within', 'within'],
        ['c-breached', 'breached'],
      ]),
    });
    expect(plan.map((a) => a.conversationId)).toEqual(['c-breached', 'c-within', 'c-unknown']);
  });
});

describe('conversas duplicadas (6ª frente)', () => {
  const base = {
    organizationId: 'org-1',
    channel: 'whatsapp',
    contactKey: '+5511999990000',
    status: 'open' as const,
  };
  it('mesmo cliente/canal/tenant aberto 2x → mantém a mais antiga', () => {
    const groups = findDuplicateOpenConversations([
      { ...base, conversationId: 'c2', createdAt: new Date('2026-12-16T11:05:00Z') },
      { ...base, conversationId: 'c1', createdAt: new Date('2026-12-16T11:00:00Z') },
      { ...base, conversationId: 'c-fechada', createdAt: new Date('2026-12-16T10:00:00Z'), status: 'closed' },
      { ...base, conversationId: 'c-outro-tenant', organizationId: 'org-2', createdAt: new Date('2026-12-16T11:01:00Z') },
      { ...base, conversationId: 'c-outro-canal', channel: 'email', createdAt: new Date('2026-12-16T11:02:00Z') },
    ]);
    expect(groups).toEqual([
      {
        organizationId: 'org-1',
        channel: 'whatsapp',
        contactKey: '+5511999990000',
        keepConversationId: 'c1',
        duplicateConversationIds: ['c2'],
      },
    ]);
  });
});

describe('roteamento por habilidade/idioma (7ª frente)', () => {
  it('exige todas as habilidades; sem operador apto, erro honesto', () => {
    const apto = { ...op('op-b'), skills: ['suporte', 'en'] };
    const parcial = { ...op('op-a'), skills: ['suporte'] };
    expect(
      routeConversationByActiveCapacity('org-1', [parcial, apto], { requiredSkills: ['suporte', 'en'] })
        .operatorId,
    ).toBe('op-b');
    expect(() =>
      routeConversationByActiveCapacity('org-1', [parcial], { requiredSkills: ['en'] }),
    ).toThrow();
  });
});

describe('SLA com pausa e resposta inválida (FIX-INBOX-9)', () => {
  const receivedAt = new Date('2026-12-16T13:00:00Z');
  const conv = (extra: object) => ({
    conversationId: 'c1',
    organizationId: 'org-1',
    receivedAt,
    firstResponseSlaMinutes: 30,
    ...extra,
  });

  it('pausa aguardando cliente empurra o prazo (sem estouro falso)', () => {
    const paused = conv({
      pausedIntervals: [
        { startedAt: new Date('2026-12-16T13:10:00Z'), endedAt: new Date('2026-12-16T14:10:00Z') },
        // sobreposto: não conta em dobro
        { startedAt: new Date('2026-12-16T13:30:00Z'), endedAt: new Date('2026-12-16T14:00:00Z') },
      ],
    });
    // prazo 13:30 + 60min de pausa = 14:30
    expect(evaluateInboxSla(paused, new Date('2026-12-16T14:20:00Z'))).toBe('within');
    expect(evaluateInboxSla(paused, new Date('2026-12-16T14:25:00Z'))).toBe('at-risk');
    expect(evaluateInboxSla(paused, new Date('2026-12-16T14:31:00Z'))).toBe('breached');
    expect(evaluateInboxSla(conv({}), new Date('2026-12-16T14:20:00Z'))).toBe('breached');
  });

  it('firstRespondedAt inválido/anterior não encerra o SLA', () => {
    const now = new Date('2026-12-16T13:10:00Z');
    expect(evaluateInboxSla(conv({ firstRespondedAt: new Date('2026-12-16T12:00:00Z') }), now)).toBe('within');
    expect(evaluateInboxSla(conv({ firstRespondedAt: new Date(Number.NaN) }), now)).toBe('within');
    expect(evaluateInboxSla(conv({ firstRespondedAt: new Date('2026-12-16T13:05:00Z') }), now)).toBe('responded');
  });
});

describe('lease de atribuição (frente 15:07)', () => {
  it('lease vencido é órfã mesmo com dono online e atribuição recente', () => {
    const now = new Date('2026-12-16T15:10:00Z');
    const orphans = findOrphanedAssignments({
      organizationId: 'org-1',
      now,
      assignments: [
        {
          conversationId: 'c-lease-vencido',
          operatorId: 'op-a',
          assignedAt: new Date('2026-12-16T15:09:00Z'),
          leaseExpiresAt: new Date('2026-12-16T15:09:30Z'),
        },
        {
          conversationId: 'c-lease-vivo',
          operatorId: 'op-a',
          assignedAt: new Date('2026-12-16T15:09:00Z'),
          leaseExpiresAt: new Date('2026-12-16T15:20:00Z'),
        },
      ],
      operators: [op('op-a')],
    });
    expect(orphans.map((o) => o.conversationId)).toEqual(['c-lease-vencido']);
  });

  it('renovação: dono renova, store sem tryRenew é unsupported honesto', async () => {
    const now = new Date('2026-12-16T15:10:00Z');
    const store = {
      tryClaim: async () => 'claimed' as const,
      tryRelease: async () => 'released' as const,
      tryTransfer: async () => 'transferred' as const,
      tryRenew: async () => 'renewed' as const,
    };
    const renewed = await renewAssignmentLease(store, {
      organizationId: 'org-1',
      conversationId: 'c1',
      operatorId: 'op-a',
      leaseMs: 5 * 60_000,
      idempotencyKey: 'k1',
      now,
    });
    expect(renewed).toEqual({ status: 'renewed', leaseExpiresAt: new Date('2026-12-16T15:15:00Z') });
    await expect(
      renewAssignmentLease(store, {
        organizationId: 'org-1',
        conversationId: 'c1',
        operatorId: 'op-a',
        leaseMs: 60_000.5,
        idempotencyKey: 'k-frac',
        now,
      }),
    ).rejects.toThrow('leaseMs inteiro positivo');
    await expect(
      renewAssignmentLease(store, {
        organizationId: 'org-1',
        conversationId: 'c1',
        operatorId: 'op-a',
        leaseMs: 60_000,
        idempotencyKey: 'k-now',
        now: new Date('invalid'),
      }),
    ).rejects.toThrow('now válido');
    const { tryRenew: _omit, ...semRenew } = store;
    expect(
      await renewAssignmentLease(semRenew, {
        organizationId: 'org-1',
        conversationId: 'c1',
        operatorId: 'op-a',
        leaseMs: 60_000,
        idempotencyKey: 'k2',
        now,
      }),
    ).toEqual({ status: 'unsupported' });
  });
});

describe('normalização de contato (FIX-INBOX-10)', () => {
  it('formatos do mesmo número casam; placeholder não casa ninguém', () => {
    expect(normalizeInboxContactKey('+55 11 99999-0000')).toBe('5511999990000');
    expect(normalizeInboxContactKey('11999990000')).toBe('5511999990000');
    expect(normalizeInboxContactKey('whatsapp:+5511999990000')).toBe('5511999990000');
    expect(normalizeInboxContactKey('99999999999')).toBeNull();
    expect(normalizeInboxContactKey(' Cliente@Exemplo.com ')).toBe('cliente@exemplo.com');

    const groups = findDuplicateOpenConversations([
      {
        conversationId: 'c1',
        organizationId: 'org-1',
        channel: 'whatsapp',
        contactKey: '+55 11 99999-0000',
        createdAt: new Date('2026-12-16T15:50:00Z'),
        status: 'open',
      },
      {
        conversationId: 'c2',
        organizationId: 'org-1',
        channel: 'whatsapp',
        contactKey: '11999990000',
        createdAt: new Date('2026-12-16T15:55:00Z'),
        status: 'open',
      },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].duplicateConversationIds).toEqual(['c2']);
  });
});
