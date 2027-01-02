import { describe, expect, it } from 'vitest';
import { routeConversationByActiveCapacity } from '@/features/notifications/inbox/router';

// ONDA-023 / GAP-ONDA008-05 — omnichannel/inbox unificado: o roteador de
// capacidade do Inbox (src/features/notifications/inbox/router.ts) não tinha
// nenhuma spec. Cobre o balanceamento por ocupação relativa e os cenários
// negativos (fila vazia, operador offline, capacidade esgotada).

const op = (overrides: Partial<Parameters<typeof routeConversationByActiveCapacity>[1][number]>) => ({
  operatorId: 'op-x',
  organizationId: 'org-1',
  online: true,
  activeChatsCount: 0,
  maxConcurrentChats: 5,
  ...overrides,
});

describe('routeConversationByActiveCapacity', () => {
  it('fila vazia → erro honesto (nunca retorna operador inexistente)', () => {
    expect(() => routeConversationByActiveCapacity('org-1', [])).toThrow(/Nenhum operador online/);
  });

  it('todos offline → erro; capacidade esgotada → erro', () => {
    expect(() =>
      routeConversationByActiveCapacity('org-1', [op({ online: false })]),
    ).toThrow(/Nenhum operador/);
    expect(() =>
      routeConversationByActiveCapacity('org-1', [op({ activeChatsCount: 5, maxConcurrentChats: 5 })]),
    ).toThrow(/Nenhum operador/);
    expect(() =>
      routeConversationByActiveCapacity('org-1', [op({ maxConcurrentChats: 0 })]),
    ).toThrow(/Nenhum operador/);
  });

  it('escolhe o operador com MENOR ocupação relativa, não o menor absoluto', () => {
    // op-cheio: 4/10 = 0.4 ; op-livre: 1/2 = 0.5 → ganha op-cheio (relativo menor)
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-livre', activeChatsCount: 1, maxConcurrentChats: 2 }),
      op({ operatorId: 'op-cheio', activeChatsCount: 4, maxConcurrentChats: 10 }),
    ]);
    expect(winner.operatorId).toBe('op-cheio');
  });

  it('empate de razão relativa → desempata pelo menor activeChatsCount absoluto', () => {
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-b', activeChatsCount: 3, maxConcurrentChats: 6 }),
      op({ operatorId: 'op-a', activeChatsCount: 1, maxConcurrentChats: 2 }),
    ]);
    expect(winner.operatorId).toBe('op-a'); // 1 < 3
  });

  it('operador offline ou lotado é ignorado mesmo sendo o primeiro da lista', () => {
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-offline', online: false }),
      op({ operatorId: 'op-lotado', activeChatsCount: 9, maxConcurrentChats: 10 }),
      op({ operatorId: 'op-ok', activeChatsCount: 2, maxConcurrentChats: 10 }),
    ]);
    expect(winner.operatorId).toBe('op-ok');
  });

  it('não muta o array de entrada (sort em cópia)', () => {
    const ops = [
      op({ operatorId: 'op-2', activeChatsCount: 4, maxConcurrentChats: 10 }),
      op({ operatorId: 'op-1', activeChatsCount: 1, maxConcurrentChats: 10 }),
    ];
    routeConversationByActiveCapacity('org-1', ops);
    expect(ops[0].operatorId).toBe('op-2');
  });

  it('tenant: operador de outra organização nunca é escolhido, mesmo livre', () => {
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-outro-tenant', organizationId: 'org-2', activeChatsCount: 0 }),
      op({ operatorId: 'op-do-tenant', activeChatsCount: 4, maxConcurrentChats: 5 }),
    ]);
    expect(winner.operatorId).toBe('op-do-tenant');
    expect(() =>
      routeConversationByActiveCapacity('org-1', [op({ organizationId: 'org-2' })]),
    ).toThrow(/Nenhum operador/);
    expect(() => routeConversationByActiveCapacity('', [op({})])).toThrow(/organizationId/);
  });

  it('carga inválida nunca vence: negativo, NaN, Infinity, fracionário, capacidade <= 0', () => {
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-negativo', activeChatsCount: -10 }),
      op({ operatorId: 'op-nan', activeChatsCount: Number.NaN }),
      op({ operatorId: 'op-infinito', maxConcurrentChats: Number.POSITIVE_INFINITY }),
      op({ operatorId: 'op-fracionario', activeChatsCount: 0.5 }),
      op({ operatorId: 'op-ok', activeChatsCount: 4, maxConcurrentChats: 5 }),
    ]);
    expect(winner.operatorId).toBe('op-ok');
  });

  it('idempotência da decisão: mesmo conjunto em qualquer ordem → mesmo vencedor', () => {
    const a = op({ operatorId: 'op-a', activeChatsCount: 1, maxConcurrentChats: 2 });
    const b = op({ operatorId: 'op-b', activeChatsCount: 1, maxConcurrentChats: 2 });
    expect(routeConversationByActiveCapacity('org-1', [a, b]).operatorId).toBe('op-a');
    expect(routeConversationByActiveCapacity('org-1', [b, a]).operatorId).toBe('op-a');
  });

  it('operador duplicado na lista conta uma vez (primeira ocorrência)', () => {
    const winner = routeConversationByActiveCapacity('org-1', [
      op({ operatorId: 'op-dup', activeChatsCount: 4, maxConcurrentChats: 5 }),
      op({ operatorId: 'op-dup', activeChatsCount: 0, maxConcurrentChats: 5 }),
      op({ operatorId: 'op-outro', activeChatsCount: 1, maxConcurrentChats: 5 }),
    ]);
    expect(winner.operatorId).toBe('op-outro');
  });
});
