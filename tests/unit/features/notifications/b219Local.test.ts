import { describe, expect, it } from 'vitest';
import { B219LocalStore, handleB219WebhookLocal } from '@/features/notifications/inbox/b219Local';

const now = new Date('2026-12-19T12:00:00.000Z');
const event = {
  accountId: 'conta-sintetica-1',
  conversationId: 'conv-sintetica-1',
  channel: 'whatsapp',
  contactKey: 'contato-sintetico',
  receivedAt: new Date('2026-12-19T11:50:00.000Z'),
  firstResponseSlaMinutes: 30,
};
const operators = [
  {
    operatorId: 'op-sintetico-1',
    organizationId: 'org-sintetica',
    online: true,
    channels: ['whatsapp'],
    activeChatsCount: 0,
    maxConcurrentChats: 5,
  },
];

describe('B2-19 local/sintético', () => {
  it('webhook→mapa→schema→roteador→claim→SLA ponta a ponta', async () => {
    const store = new B219LocalStore();
    const result = await handleB219WebhookLocal({
      event,
      accountToOrganization: new Map([['conta-sintetica-1', 'org-sintetica']]),
      operators,
      store,
      now,
    });
    expect(result.status).toBe('assigned');
    if (result.status === 'assigned') {
      expect(result.operatorId).toBe('op-sintetico-1');
      expect(result.slaState).toBe('within');
      expect(result.deadline.toISOString()).toBe('2026-12-19T12:20:00.000Z');
    }
    expect(store.conversations.size).toBe(1);
    expect(store.assignments.size).toBe(1);
  });

  it('conta sem mapa não atribui nem grava', async () => {
    const store = new B219LocalStore();
    const result = await handleB219WebhookLocal({
      event,
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    });
    expect(result.status).toBe('unknown-account');
    expect(store.conversations.size).toBe(0);
  });

  it('replay do mesmo webhook não duplica atribuição', async () => {
    const store = new B219LocalStore();
    const args = {
      event,
      accountToOrganization: new Map([['conta-sintetica-1', 'org-sintetica']]),
      operators,
      store,
      now,
    };
    await handleB219WebhookLocal(args);
    const replay = await handleB219WebhookLocal(args);
    expect(replay.status).toBe('assigned');
    expect(store.assignments.size).toBe(1);
  });

  it('campo extra no webhook é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, extra: 'x' },
      accountToOrganization: new Map([['conta-sintetica-1', 'org-sintetica']]),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('conta longa é rejeitada sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, accountId: 'a'.repeat(201) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('canal longo é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, channel: 'c'.repeat(201) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('conversationId longo é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, conversationId: 'v'.repeat(201) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('receivedAt inválido é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, receivedAt: new Date(Number.NaN) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA fracionário é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: 1.5 },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA zero é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: 0 },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA negativo é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: -1 },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA enorme é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: 525601 },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA string é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: '60' },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA nulo é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: null },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA booleano é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: true },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA array é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: [30] },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA objeto é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: {} },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA booleano é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: true },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('SLA string é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, firstResponseSlaMinutes: '30' },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey longo é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: 'k'.repeat(201) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey undefined é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: undefined },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey null é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: null },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey booleano é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: true },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey array é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: ['c'] },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey objeto é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: { value: 'c' } },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey number é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: 42 },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey Date é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: new Date() },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey RegExp é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: /x/ },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey Promise é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: Promise.resolve('x') },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey Map é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: new Map([['x', 1]]) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });

  it('contactKey Set é rejeitado sem gravar', async () => {
    const store = new B219LocalStore();
    await expect(handleB219WebhookLocal({
      event: { ...event, contactKey: new Set(['x']) },
      accountToOrganization: new Map(),
      operators,
      store,
      now,
    } as any)).rejects.toThrow();
    expect(store.conversations.size).toBe(0);
  });
});
