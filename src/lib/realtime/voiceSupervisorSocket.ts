import type { Server as HttpServer } from 'node:http';
import { fromNodeHeaders } from 'better-auth/node';
import { type Socket, Server as SocketIOServer } from 'socket.io';
import { requestContext } from '../async-context.js';
import { auth } from '../auth.js';
import { isPasswordChangeRequired } from '../auth/must-change-password.js';
import { logger } from '../logger.js';

export interface SupervisorSocketData {
  userId: string;
  organizationId: string;
}

export function tenantSessionRoom(organizationId: string, sessionId: string): string {
  return `org:${organizationId}:session:${sessionId}`;
}

export async function authenticateSupervisorSocket(
  socket: Socket,
): Promise<SupervisorSocketData | null> {
  const session = await requestContext.run({ bypassRls: true }, () =>
    auth.api.getSession({
      headers: fromNodeHeaders(socket.handshake.headers),
    }),
  );

  if (!session?.user) return null;

  const user = session.user as unknown as {
    id?: string;
    organizationId?: string;
    mustChangePassword?: unknown;
  };

  if (!user.id || !user.organizationId) return null;

  // DEM-20261211-005: o handshake do Socket.io também não pode abrir uma sala de organização
  // enquanto a troca de senha obrigatória estiver pendente (mesma regra de authenticateToken).
  if (isPasswordChangeRequired(user.mustChangePassword)) return null;

  return {
    userId: user.id,
    organizationId: user.organizationId,
  };
}

/**
 * Servidor Socket.io mínimo e fail-closed para telemetria do LiveSupervisor.
 * Exige sessão Better Auth válida com organizationId no handshake e isola
 * salas por tenant (`org:{organizationId}:session:{sessionId}`).
 */
export function attachVoiceSupervisorSocket(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    transports: ['websocket', 'polling'],
  });

  io.use(async (socket, next) => {
    try {
      const authData = await authenticateSupervisorSocket(socket);
      if (!authData) {
        next(new Error('UNAUTHORIZED'));
        return;
      }
      socket.data.userId = authData.userId;
      socket.data.organizationId = authData.organizationId;
      next();
    } catch (err) {
      logger.warn({ err }, '[VoiceSupervisorSocket] Falha na autenticação do handshake');
      next(new Error('UNAUTHORIZED'));
    }
  });

  io.on('connection', (socket) => {
    const { organizationId, userId } = socket.data as SupervisorSocketData;
    const orgRoom = `org:${organizationId}`;
    void socket.join(orgRoom);

    socket.on('watch_session', (payload: { sessionId?: unknown } | undefined) => {
      const sessionId = typeof payload?.sessionId === 'string' ? payload.sessionId.trim() : '';
      if (!sessionId) return;

      for (const room of socket.rooms) {
        if (room.startsWith(`org:${organizationId}:session:`)) {
          void socket.leave(room);
        }
      }

      const room = tenantSessionRoom(organizationId, sessionId);
      void socket.join(room);
      logger.debug({ userId, organizationId, sessionId }, '[VoiceSupervisorSocket] watch_session');
    });
  });

  httpServer.on('close', () => {
    void io.close();
  });

  return io;
}
