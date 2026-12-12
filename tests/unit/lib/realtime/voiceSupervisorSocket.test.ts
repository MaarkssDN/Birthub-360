import { EventEmitter } from 'node:events';
import type { Server as HttpServer } from 'node:http';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getSessionMock, ioUseHandlers, ioConnectionHandlers, ioCloseMock } = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  ioUseHandlers: [] as Array<(socket: unknown, next: (err?: Error) => void) => void>,
  ioConnectionHandlers: [] as Array<(socket: unknown) => void>,
  ioCloseMock: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('socket.io', () => ({
  Server: class MockSocketIOServer {
    use(fn: (socket: unknown, next: (err?: Error) => void) => void) {
      ioUseHandlers.push(fn);
    }
    on(event: string, fn: (socket: unknown) => void) {
      if (event === 'connection') ioConnectionHandlers.push(fn);
    }
    close = ioCloseMock;
  },
}));

vi.mock('../../../../src/lib/auth.js', () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

import {
  attachVoiceSupervisorSocket,
  authenticateSupervisorSocket,
  tenantSessionRoom,
} from '../../../../src/lib/realtime/voiceSupervisorSocket.js';

describe('voiceSupervisorSocket — autenticação e isolamento multi-tenant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    ioUseHandlers.length = 0;
    ioConnectionHandlers.length = 0;
  });

  it('rejeita handshake sem sessão autenticada (fail-closed)', async () => {
    getSessionMock.mockResolvedValue(null);
    const result = await authenticateSupervisorSocket({
      handshake: { headers: {} },
    } as never);
    expect(result).toBeNull();
  });

  it('rejeita handshake autenticado sem organizationId', async () => {
    getSessionMock.mockResolvedValue({ user: { id: 'u1' } });
    const result = await authenticateSupervisorSocket({
      handshake: { headers: {} },
    } as never);
    expect(result).toBeNull();
  });

  it('aceita handshake válido com userId e organizationId e gera sala escopada por tenant', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'u1', organizationId: 'org-alpha' },
    });
    const result = await authenticateSupervisorSocket({
      handshake: { headers: { cookie: 'better-auth.session_token=abc' } },
    } as never);
    expect(result).toEqual({ userId: 'u1', organizationId: 'org-alpha' });
    expect(tenantSessionRoom('org-alpha', 'sess-1')).toBe('org:org-alpha:session:sess-1');
  });

  it('middleware rejeita socket não autenticado e connection isola salas por tenant', async () => {
    const httpServer = new EventEmitter() as unknown as HttpServer;
    attachVoiceSupervisorSocket(httpServer);

    expect(ioUseHandlers).toHaveLength(1);
    const useMiddleware = ioUseHandlers[0];

    getSessionMock.mockResolvedValueOnce(null);
    const errNext = vi.fn();
    await useMiddleware({ handshake: { headers: {} }, data: {} }, errNext);
    expect(errNext).toHaveBeenCalledWith(expect.objectContaining({ message: 'UNAUTHORIZED' }));

    getSessionMock.mockResolvedValueOnce({
      user: { id: 'u1', organizationId: 'org-alpha' },
    });
    const okNext = vi.fn();
    const socketData: Record<string, unknown> = {};
    await useMiddleware({ handshake: { headers: {} }, data: socketData }, okNext);
    expect(okNext).toHaveBeenCalledWith();
    expect(socketData).toEqual({ userId: 'u1', organizationId: 'org-alpha' });

    const joinMock = vi.fn();
    const leaveMock = vi.fn();
    const socketEvents = new EventEmitter();
    const mockSocket = Object.assign(socketEvents, {
      data: socketData,
      rooms: new Set(['org:org-alpha', 'org:org-alpha:session:old-sess']),
      join: joinMock,
      leave: leaveMock,
    });

    ioConnectionHandlers[0](mockSocket);
    expect(joinMock).toHaveBeenCalledWith('org:org-alpha');

    socketEvents.emit('watch_session', { sessionId: 'sess-99' });
    expect(leaveMock).toHaveBeenCalledWith('org:org-alpha:session:old-sess');
    expect(joinMock).toHaveBeenCalledWith('org:org-alpha:session:sess-99');

    httpServer.emit('close');
    expect(ioCloseMock).toHaveBeenCalledTimes(1);
  });
});

describe('voiceSupervisorSocket — mustChangePassword (DEM-20261211-005)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('FALHA ESPERADA: handshake com troca de senha obrigatória pendente é rejeitado', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'u1', organizationId: 'org-1', mustChangePassword: true },
    });
    const result = await authenticateSupervisorSocket({ handshake: { headers: {} } } as never);
    expect(result).toBeNull();
  });

  it('SUCESSO: com a flag limpa o handshake autentica normalmente', async () => {
    getSessionMock.mockResolvedValue({
      user: { id: 'u1', organizationId: 'org-1', mustChangePassword: false },
    });
    const result = await authenticateSupervisorSocket({ handshake: { headers: {} } } as never);
    expect(result).toEqual({ userId: 'u1', organizationId: 'org-1' });
  });
});
