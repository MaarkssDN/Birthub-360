import { describe, expect, it, vi } from 'vitest';
import { CopilotoIaUseCases, canAccessConversation } from '../CopilotoIaUseCases.js';

const conversation = { id: 'conv-1', createdBy: 'dono-1' };

function useCases() {
  const repository = {
    getConversationById: vi.fn(async () => conversation),
    listConversations: vi.fn(async () => [conversation]),
  };
  return { repository, uc: new CopilotoIaUseCases(repository as never) };
}

describe('ownership intra-tenant do copiloto-ia', () => {
  it('SDR não acessa conversa alheia (404) nem legado sem dono; dono e GESTOR acessam', async () => {
    const { uc } = useCases();
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'outro', role: 'SDR' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'dono-1', role: 'SDR' }),
    ).resolves.toMatchObject({ id: 'conv-1' });
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'gestor', role: 'GESTOR' }),
    ).resolves.toMatchObject({ id: 'conv-1' });
    expect(canAccessConversation({ userId: 'x', role: 'CLOSER' }, null)).toBe(false);
  });

  it('listagem de SDR é escopada ao próprio createdBy; GESTOR lista o tenant', async () => {
    const { repository, uc } = useCases();
    await uc.listConversations('org-1', {}, { userId: 'sdr-1', role: 'SDR' });
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {
      createdBy: 'sdr-1',
    });
    await uc.listConversations('org-1', {}, { userId: 'g-1', role: 'GESTOR' });
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {});
  });
});
