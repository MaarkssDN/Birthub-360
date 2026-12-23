import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const loadAgentMemory = vi.fn();
const saveAgentMemory = vi.fn();
const recordAgentFailure = vi.fn();
const context = vi.hoisted(() => ({
  tenantId: 'org-1' as string | undefined,
  userId: 'user-1' as string | undefined,
}));

vi.mock('../../../../lib/ai/gateway.js', () => ({
  getAiModel: () => ({ invoke }),
  logAiUsage: vi.fn(async () => undefined),
}));
vi.mock('../../../../lib/async-context.js', () => ({
  getTenantId: () => context.tenantId,
  getUserId: () => context.userId,
}));
vi.mock('../../agents/agentMemory.store.js', () => ({
  loadAgentMemory,
  saveAgentMemory,
  recordAgentFailure,
}));
vi.mock('../guardrails.service.js', () => ({
  redactAndTrackPiiLeak: vi.fn(async (content: string) => content),
}));

const { IntelligenceGateway } = await import('../IntelligenceGateway.js');

describe('IntelligenceGateway — janela de histórico (H70)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    context.tenantId = 'org-1';
    context.userId = 'user-1';
    invoke.mockResolvedValue({
      content: 'resposta',
      response_metadata: { model: 'm', tokenUsage: undefined },
    });
    saveAgentMemory.mockResolvedValue(undefined);
  });

  it('não persiste system e limita modelo/memória às últimas 20 user/assistant', async () => {
    const history = [
      { role: 'system', content: 'system antigo persistido' },
      ...Array.from({ length: 24 }, (_, i) => ({
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `msg-${i}`,
      })),
    ];
    loadAgentMemory.mockResolvedValue({ messages: history });

    await new IntelligenceGateway().invoke({
      sessionId: 's1',
      systemPrompt: 'system fresco',
      messages: [{ role: 'user', content: 'turno atual' }],
    });

    const sent = invoke.mock.calls[0][0] as Array<{ getType(): string; content: string }>;
    expect(sent).toHaveLength(21); // 1 system fresco + janela de 20
    expect(sent[0].getType()).toBe('system');
    expect(sent[0].content).toBe('system fresco');
    expect(sent.filter((m) => m.getType() === 'system')).toHaveLength(1);
    expect(sent[sent.length - 1].content).toBe('turno atual');

    const saved = saveAgentMemory.mock.calls[0][0].messages as Array<{
      role: string;
      content: string;
    }>;
    expect(saved).toHaveLength(20);
    expect(saved.some((m) => m.role === 'system')).toBe(false);
    expect(saved[saved.length - 1]).toEqual({ role: 'assistant', content: 'resposta' });
  });

  it('system vindo em messages não é persistido nem duplicado', async () => {
    loadAgentMemory.mockResolvedValue(null);

    await new IntelligenceGateway().invoke({
      sessionId: 's2',
      systemPrompt: 'system fresco',
      messages: [
        { role: 'system', content: 'system do chamador' },
        { role: 'user', content: 'oi' },
      ],
    });

    const sent = invoke.mock.calls[0][0] as Array<{ getType(): string; content: string }>;
    expect(sent.filter((m) => m.getType() === 'system')).toHaveLength(1);
    const saved = saveAgentMemory.mock.calls[0][0].messages as Array<{ role: string }>;
    expect(saved.some((m) => m.role === 'system')).toBe(false);
  });

  it('namespaceia AgentMemory por tenant e usuário autenticado', async () => {
    loadAgentMemory.mockResolvedValue(null);

    await new IntelligenceGateway().invoke({
      sessionId: 'shared-session',
      messages: [{ role: 'user', content: 'oi' }],
    });

    expect(loadAgentMemory).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'org-1:user-1:shared-session',
        organizationId: 'org-1',
      }),
    );
    expect(saveAgentMemory).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'org-1:user-1:shared-session',
        organizationId: 'org-1',
      }),
    );
  });

  it('rejeita organizationId divergente do tenant autenticado antes do modelo', async () => {
    await expect(
      new IntelligenceGateway().invoke({
        sessionId: 'shared-session',
        organizationId: 'org-2',
        messages: [{ role: 'user', content: 'oi' }],
      }),
    ).rejects.toThrow('organizationId divergente do tenant autenticado');

    expect(invoke).not.toHaveBeenCalled();
    expect(loadAgentMemory).not.toHaveBeenCalled();
  });

  it('sessão sem tenant falha fechada antes do modelo', async () => {
    context.tenantId = undefined;

    await expect(
      new IntelligenceGateway().invoke({
        sessionId: 'shared-session',
        messages: [{ role: 'user', content: 'oi' }],
      }),
    ).rejects.toThrow('Tenant obrigatório');

    expect(invoke).not.toHaveBeenCalled();
  });
});
