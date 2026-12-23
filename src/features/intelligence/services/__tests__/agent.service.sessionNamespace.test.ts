import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
const loadAgentMemory = vi.fn();
const saveAgentMemory = vi.fn();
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
vi.mock('../../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../agents/agentMemory.store.js', () => ({
  loadAgentMemory,
  saveAgentMemory,
}));

const { AgentService } = await import('../agent.service.js');

class TestAgentService extends AgentService {
  protected agentType = 'TEST_AGENT';

  protected getSystemPrompt(): string {
    return 'system fresco';
  }
}

describe('AgentService — namespace de sessão (H70)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    context.tenantId = 'org-1';
    context.userId = 'user-1';
    invoke.mockResolvedValue({
      content: 'resposta',
      response_metadata: { model: 'm', tokenUsage: undefined },
    });
    loadAgentMemory.mockResolvedValue(null);
    saveAgentMemory.mockResolvedValue(undefined);
  });

  it('namespaceia leitura e escrita por tenant e usuário', async () => {
    await new TestAgentService('shared-session', 'org-1').processMessage('oi');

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
    const saved = saveAgentMemory.mock.calls[0][0].messages as Array<{ role: string }>;
    expect(saved.some((message) => message.role === 'system')).toBe(false);
  });

  it('job sem usuário usa namespace system do tenant', async () => {
    context.tenantId = undefined;
    context.userId = undefined;

    await new TestAgentService('session-lead-1', 'org-1').processMessage('oi');

    expect(loadAgentMemory).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'org-1:system:session-lead-1' }),
    );
  });

  it('rejeita organizationId explícito divergente do tenant autenticado', async () => {
    await expect(
      new TestAgentService('shared-session', 'org-2').processMessage('oi'),
    ).rejects.toThrow('organizationId divergente do tenant autenticado');

    expect(invoke).not.toHaveBeenCalled();
    expect(loadAgentMemory).not.toHaveBeenCalled();
  });
});
