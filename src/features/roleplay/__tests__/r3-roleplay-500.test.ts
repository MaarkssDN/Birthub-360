import { describe, expect, it, vi } from 'vitest';
import { RoleplayUseCases } from '../application/RoleplayUseCases';

// R3 (#751): POST /roleplay/sessions e GET /roleplay/history documentavam 500.
// Prova: sucesso com repositório fake e erro de domínio 404 (não 500).
const persona = { id: 'p1', name: 'Ana', title: 'Diretora' } as any;
const session = { id: 's1', status: 'ACTIVE' } as any;

function makeUseCases(overrides: Record<string, unknown> = {}) {
  const repository = {
    listPersonas: vi.fn(async () => [persona]),
    getPersonaById: vi.fn(async (id: string) => (id === 'p1' ? persona : null)),
    createSession: vi.fn(async () => session),
    addMessage: vi.fn(async () => undefined),
    listSessionsByUser: vi.fn(async () => [session]),
    ...overrides,
  };
  return new RoleplayUseCases(repository as any, {} as any);
}

describe('R3 roleplay sem 500', () => {
  it('startSession cria sessão com persona válida', async () => {
    const result = await makeUseCases().startSession('org-a', 'user-a', 'p1');
    expect(result.session.id).toBe('s1');
    expect(result.initialGreeting).toContain('Ana');
  });

  it('startSession com persona inexistente é 404 de domínio', async () => {
    await expect(makeUseCases().startSession('org-a', 'user-a', 'nope')).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('getUserHistory lista sessões do usuário', async () => {
    await expect(makeUseCases().getUserHistory('org-a', 'user-a')).resolves.toEqual([session]);
  });
});
