import { afterEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
  upsert: vi.fn().mockResolvedValue({}),
}));

vi.mock('../../../../config/env.js', () => ({
  env: { AI_PII_EXTERNAL_CONSENT_ORGANIZATIONS: 'org-com-consentimento,org-a,org-b' },
}));

vi.mock('../../../../lib/logger.js', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('../fallback.util.js', () => ({
  buildModelWithFallbackAndTools: () => ({ invoke: mocks.invoke }),
}));

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    agentMemory: {
      upsert: mocks.upsert,
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
    },
    lead: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

vi.mock('../../../../lib/ai/checkpointer.js', async () => {
  const { MemorySaver } = await import('@langchain/langgraph');
  return {
    checkpointer: new MemorySaver(),
    ensureCheckpointerReady: vi.fn().mockResolvedValue(undefined),
  };
});

const { AIMessage } = await import('@langchain/core/messages');
const { requestContext } = await import('../../../../lib/async-context.js');
const { OpsAgent } = await import('../ops.agent');
const { SDRQualificationAgent } = await import('../sdrQualification.agent');
const { windowAgentHistory } = await import('../historyWindow');

afterEach(() => {
  mocks.invoke.mockReset();
  mocks.upsert.mockClear();
});

function arrangeModel() {
  let turn = 0;
  mocks.invoke.mockImplementation(async () => new AIMessage(`resposta ${++turn}`));
}

function lastInvokeMessages() {
  return mocks.invoke.mock.calls.at(-1)?.[0] as Array<{ type: string; content: unknown }>;
}

function lastPersistedMessages() {
  const call = mocks.upsert.mock.calls.at(-1)?.[0] as {
    update: { messages: Array<{ role: string; content: string }> };
  };
  return call.update.messages;
}

function persistedSessionKeys() {
  return mocks.upsert.mock.calls.map(
    (call) =>
      (
        call[0] as {
          where: {
            sessionId_agentType_organizationId: { sessionId: string };
          };
        }
      ).where.sessionId_agentType_organizationId.sessionId,
  );
}

function invokeContents(callIndex: number) {
  const messages = mocks.invoke.mock.calls[callIndex]?.[0] as Array<{ content: unknown }>;
  return messages.map((message) => String(message.content)).join('\n');
}

describe('Ops/SDR — janela de histórico dos grafos com checkpointer', () => {
  it('descarta system antigo e tool órfão criado pelo corte', () => {
    const messages = [
      { type: 'system', content: 'system antigo' },
      { type: 'human', content: 'turno cortado' },
      { type: 'tool', content: 'resultado órfão após o corte' },
      ...Array.from({ length: 18 }, (_, index) => ({
        type: index % 2 === 0 ? 'ai' : 'human',
        content: `mensagem ${index}`,
      })),
      { type: 'human', content: 'turno atual' },
    ];

    const windowed = windowAgentHistory(messages);

    expect(windowed).toHaveLength(19);
    expect(windowed.some((message) => message.type === 'system')).toBe(false);
    expect(windowed[0]?.type).not.toBe('tool');
    expect(windowed.at(-1)?.content).toBe('turno atual');
  });

  it('Ops limita modelo e AgentMemory a 20 mensagens, com system fresco único', async () => {
    arrangeModel();
    const agent = new OpsAgent();

    await requestContext.run({ tenantId: 'org-com-consentimento' }, async () => {
      for (let turn = 1; turn <= 12; turn++) {
        const result = await agent.run(`instrução ${turn}`, 'ops-history-window');
        expect(result.success).toBe(true);
      }
    });

    const sent = lastInvokeMessages();
    expect(sent).toHaveLength(21);
    expect(sent.filter((message) => message.type === 'system')).toHaveLength(1);
    expect(sent.at(-1)?.content).toContain('instrução 12');

    const persisted = lastPersistedMessages();
    expect(persisted).toHaveLength(20);
    expect(persisted.some((message) => message.role === 'system')).toBe(false);
  });

  it('SDR limita modelo e AgentMemory a 20 mensagens, com system fresco único', async () => {
    arrangeModel();
    const agent = new SDRQualificationAgent();

    await requestContext.run({ tenantId: 'org-com-consentimento' }, async () => {
      for (let turn = 1; turn <= 12; turn++) {
        const result = await agent.run('lead-1', 'sdr-history-window', `rodada ${turn}`);
        expect(result.success).toBe(true);
      }
    });

    const sent = lastInvokeMessages();
    expect(sent).toHaveLength(21);
    expect(sent.filter((message) => message.type === 'system')).toHaveLength(1);
    expect(sent.at(-1)?.content).toContain('rodada 12');

    const persisted = lastPersistedMessages();
    expect(persisted).toHaveLength(20);
    expect(persisted.some((message) => message.role === 'system')).toBe(false);
  });

  it('mesmo sessionId não compartilha checkpoint nem AgentMemory entre usuários/tenants', async () => {
    arrangeModel();
    const ops = new OpsAgent();
    const sdr = new SDRQualificationAgent();

    await requestContext.run({ tenantId: 'org-a', userId: 'user-a' }, async () => {
      await ops.run('segredo ops do usuário A', 'shared-session');
      await sdr.run('lead-1', 'shared-session', 'segredo sdr do usuário A');
    });
    await requestContext.run({ tenantId: 'org-a', userId: 'user-b' }, async () => {
      await ops.run('instrução ops do usuário B', 'shared-session');
      await sdr.run('lead-1', 'shared-session', 'instrução sdr do usuário B');
    });
    await requestContext.run({ tenantId: 'org-b', userId: 'user-a' }, async () => {
      await ops.run('instrução ops de outro tenant', 'shared-session');
    });

    expect(invokeContents(2)).not.toContain('segredo ops do usuário A');
    expect(invokeContents(3)).not.toContain('segredo sdr do usuário A');
    expect(invokeContents(4)).not.toContain('segredo ops do usuário A');
    expect(persistedSessionKeys()).toEqual([
      'org-a:user-a:shared-session',
      'org-a:user-a:shared-session',
      'org-a:user-b:shared-session',
      'org-a:user-b:shared-session',
      'org-b:user-a:shared-session',
    ]);
  });
});
