import type { Request } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const getSessionMock = vi.hoisted(() => vi.fn());

vi.mock('ioredis', () => ({
  Redis: class {
    on() {}
    async incr() {
      return 1;
    }
    async expire() {
      return 1;
    }
  },
}));
vi.mock('../services/apiKeyService.js', () => ({
  authenticateApiKey: vi.fn(),
  isApiKeyFormat: () => false,
  API_KEY_PREFIX: 'bvhk_live_',
}));
vi.mock('better-auth/node', () => ({ fromNodeHeaders: vi.fn(() => ({})) }));
vi.mock('../../../lib/auth.js', () => ({ auth: { api: { getSession: getSessionMock } } }));
vi.mock('@/lib/prisma.js', () => ({ prisma: {} }));

import { getAuthUser } from './index.js';

function standaloneReq(): Request {
  return { headers: {} } as unknown as Request;
}

describe('voice-hub getAuthUser — fallback de sessão e mustChangePassword (DEM-20261211-005)', () => {
  beforeEach(() => getSessionMock.mockReset());

  it('FALHA ESPERADA: sessão com troca de senha obrigatória pendente não autentica no fallback', async () => {
    getSessionMock.mockResolvedValue({
      user: {
        id: 'u1',
        email: 'a@example.com',
        role: 'GESTOR',
        organizationId: 'org-1',
        mustChangePassword: true,
      },
    });
    expect(await getAuthUser(standaloneReq())).toBeNull();
  });

  it('SUCESSO: com a flag limpa o fallback autentica', async () => {
    getSessionMock.mockResolvedValue({
      user: {
        id: 'u1',
        email: 'a@example.com',
        role: 'GESTOR',
        organizationId: 'org-1',
        mustChangePassword: false,
      },
    });
    const result = await getAuthUser(standaloneReq());
    expect(result).toMatchObject({ id: 'u1', organizationId: 'org-1' });
  });
});
