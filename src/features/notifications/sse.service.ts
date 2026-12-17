import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { logger } from '../../lib/logger.js';
import { connection, queuesEnabled } from '../../lib/queue/redis.js';
import { attachSseKeepAlive } from '../../lib/sseKeepAlive.js';

const clients = new Set<{ id: string; orgId: string; res: Response }>();

/**
 * Backpressure (MEL-47, Onda 6 — ADR-011): `res.write()` retorna false quando o socket está
 * lento, mas o Node continua aceitando writes e bufferizando no heap do processo — um cliente
 * que para de ler (aba em background, rede ruim) transformaria cada notificação em memória
 * retida para sempre. Acima deste limite o cliente é desconectado; o `EventSource` do browser
 * reconecta sozinho e o `req.on('close')` abaixo faz a limpeza do Set.
 */
const MAX_SSE_BUFFERED_BYTES = 1024 * 1024; // 1 MiB
/** Teto de conexões SSE por organização — aba vazando reconexão não esgota o processo. */
export const MAX_SSE_CLIENTS_PER_ORG = 200;

const RECENT_EVENT_TTL_MS = 5 * 60 * 1000;
const recentEventIds = new Map<string, number>();
/** Replay pós-reconexão: últimos eventos por organização (janela curta, teto fixo). */
const REPLAY_MAX_PER_ORG = 100;
const RECENT_EVENT_MAX = 10000;
const replayBuffer = new Map<string, Array<{ eventId: string; frame: string; ts: number }>>();

/** Suprime reentrega do mesmo evento (retry do produtor / publish+fallback). */
function isDuplicateEvent(eventId: string): boolean {
  const now = Date.now();
  for (const [id, ts] of recentEventIds) {
    if (now - ts > RECENT_EVENT_TTL_MS) recentEventIds.delete(id);
  }
  if (recentEventIds.has(eventId)) return true;
  recentEventIds.set(eventId, now);
  while (recentEventIds.size > RECENT_EVENT_MAX) {
    const oldest = recentEventIds.keys().next().value;
    if (oldest === undefined) break;
    recentEventIds.delete(oldest);
  }
  return false;
}

type AppNotification =
  | {
      type: 'voice-qualified';
      eventId: string;
      organizationId: string;
      leadId: string;
      message: string;
    }
  | {
      type: 'company-enriched';
      eventId: string;
      organizationId: string;
      companyId: string;
      message: string;
      fit?: { score: number; temperature: string };
    };

function isValidPayload(value: unknown): value is AppNotification {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    (v.type === 'voice-qualified' || v.type === 'company-enriched') &&
    typeof v.organizationId === 'string' &&
    v.organizationId.length > 0 &&
    typeof v.eventId === 'string' &&
    v.eventId.length > 0 &&
    typeof v.message === 'string'
  );
}

function deliverLocally(payload: AppNotification) {
  if (!isValidPayload(payload)) {
    logger.warn(
      { type: (payload as any)?.type },
      'Payload SSE inválido descartado (sem tenant/eventId).',
    );
    return;
  }
  if (isDuplicateEvent(`${payload.organizationId}:${payload.eventId}`)) return;
  const safeId = payload.eventId.replace(/[^A-Za-z0-9._:-]/g, '');
  const frame = `id: ${safeId}\ndata: ${JSON.stringify(payload)}\n\n`;
  const buffered = replayBuffer.get(payload.organizationId) ?? [];
  const cutoff = Date.now() - RECENT_EVENT_TTL_MS;
  const fresh = buffered.filter((e) => e.ts > cutoff);
  fresh.push({ eventId: payload.eventId, frame, ts: Date.now() });
  replayBuffer.set(payload.organizationId, fresh.slice(-REPLAY_MAX_PER_ORG));
  for (const client of clients) {
    if (client.orgId !== payload.organizationId) continue;
    if (client.res.writableLength > MAX_SSE_BUFFERED_BYTES) {
      logger.warn(
        { clientId: client.id, orgId: client.orgId, buffered: client.res.writableLength },
        'Cliente SSE com buffer acima do limite — conexão descartada (backpressure).',
      );
      client.res.destroy();
      clients.delete(client);
      continue;
    }
    try {
      client.res.write(frame);
    } catch {
      // Um socket morto não pode impedir a entrega aos demais clientes do tenant.
      clients.delete(client);
    }
  }
}

// Redis Pub/Sub é útil quando existem múltiplas instâncias/processos, mas é opcional.
// Quando ENABLE_QUEUES != true, não criamos subscriber nem tentamos conexão alguma;
// notificações SSE continuam funcionando dentro da própria instância via fallback local.
const subscriber = queuesEnabled ? connection.duplicate() : null;

if (subscriber) {
  subscriber.on('error', (err: any) => {
    logger.warn({ message: err.message }, 'Voice notification Redis subscriber unavailable');
  });

  void subscriber.subscribe('voice-notifications').catch((err: unknown) => {
    logger.warn(
      { message: err instanceof Error ? err.message : String(err) },
      'Could not subscribe to voice-notifications Redis channel',
    );
  });

  subscriber.on('message', (channel: string, message: string) => {
    if (channel !== 'voice-notifications') return;

    try {
      const parsed: unknown = JSON.parse(message);
      if (!isValidPayload(parsed)) throw new Error('payload SSE sem tenant/eventId válido');
      deliverLocally(parsed);
    } catch (err: any) {
      logger.warn(
        { message: err instanceof Error ? err.message : String(err) },
        'Invalid voice notification payload received from Redis',
      );
    }
  });
}

export const sseService = {
  addClient(req: Request, res: Response, organizationId: string) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const client = { id: clientId, orgId: organizationId, res };
    const orgClients = [...clients].filter((c) => c.orgId === organizationId);
    if (orgClients.length >= MAX_SSE_CLIENTS_PER_ORG) {
      const oldest = orgClients[0];
      try {
        oldest.res.destroy();
      } catch {
        // já morto
      }
      clients.delete(oldest);
    }
    clients.add(client);

    // Reconexão com Last-Event-ID: reentrega só o que veio depois dele, neste tenant.
    // ID fora da janela => evento `resync` (cliente recarrega a lista), nunca replay cego.
    const lastEventId = req.headers?.['last-event-id'];
    if (typeof lastEventId === 'string' && lastEventId) {
      const cutoff = Date.now() - RECENT_EVENT_TTL_MS;
      const buffered = (replayBuffer.get(organizationId) ?? []).filter((e) => e.ts > cutoff);
      if (buffered.length === 0) replayBuffer.delete(organizationId);
      else replayBuffer.set(organizationId, buffered);
      const idx = buffered.findIndex((e) => e.eventId === lastEventId);
      try {
        if (idx >= 0) {
          for (const entry of buffered.slice(idx + 1)) res.write(entry.frame);
        } else if (buffered.length > 0) {
          res.write('event: resync\ndata: {"reason":"last-event-id-out-of-window"}\n\n');
        }
      } catch {
        clients.delete(client); // socket morto no replay não derruba a rota
      }
    }

    // Heartbeat `: ping` a cada 25s: impede que proxies/load balancers deem a
    // conexão ociosa e a derrubem (timeout típico de 30–60s). O cleanup do timer
    // é automático em `close`/`error` do socket e no `req.on('close')` abaixo.
    const stopKeepAlive = attachSseKeepAlive(res);

    req.on('close', () => {
      stopKeepAlive();
      clients.delete(client);
    });
  },

  getActiveClientCount(): number {
    return clients.size;
  },

  notifyVoiceQualified(
    organizationId: string,
    leadId: string,
    message: string,
    options?: { eventId?: string },
  ) {
    if (!organizationId?.trim()) {
      logger.warn({}, 'notifyVoiceQualified sem organização descartado.');
      return;
    }
    const payload: AppNotification = {
      type: 'voice-qualified',
      eventId: options?.eventId?.trim() || randomUUID(),
      organizationId,
      leadId,
      message: (message ?? '').slice(0, 2000),
    };

    if (!queuesEnabled) {
      deliverLocally(payload);
      return;
    }

    void connection
      .publish('voice-notifications', JSON.stringify(payload))
      .catch((err: unknown) => {
        logger.warn(
          { message: err instanceof Error ? err.message : String(err) },
          'Could not publish voice notification through Redis; delivering locally',
        );
        deliverLocally(payload);
      });
  },

  notifyCompanyEnriched(
    organizationId: string,
    companyId: string,
    details?: { fit?: { score: number; temperature: string }; message?: string; eventId?: string },
  ) {
    if (!organizationId?.trim()) {
      logger.warn({}, 'notifyCompanyEnriched sem organização descartado.');
      return;
    }
    const payload: AppNotification = {
      type: 'company-enriched',
      eventId: details?.eventId?.trim() || randomUUID(),
      organizationId,
      companyId,
      message: (
        details?.message || 'Dados da empresa e pontuação de fit do lead enriquecidos com sucesso.'
      ).slice(0, 2000),
      fit: details?.fit,
    };

    if (!queuesEnabled) {
      deliverLocally(payload);
      return;
    }

    void connection
      .publish('voice-notifications', JSON.stringify(payload))
      .catch((err: unknown) => {
        logger.warn(
          { message: err instanceof Error ? err.message : String(err) },
          'Could not publish company enrichment notification through Redis; delivering locally',
        );
        deliverLocally(payload);
      });
  },

  /**
   * Drena graciosamente todas as conexões SSE ativas enviando o evento `server_shutdown`
   * (além de `shutdown` legado) antes de encerrar os sockets, permitindo que o cliente
   * frontend agende reconexão silenciosa sem exibir erro de rede durante deploys.
   */
  async gracefulDrain(reconnectAfterMs = 3000) {
    const safeReconnectMs =
      Number.isFinite(reconnectAfterMs) && reconnectAfterMs >= 0
        ? Math.min(reconnectAfterMs, 60_000)
        : 3000;
    const payload = JSON.stringify({
      message: 'Server is shutting down',
      reconnectAfterMs: safeReconnectMs,
    });

    for (const client of clients) {
      try {
        client.res.write(`event: server_shutdown\ndata: ${payload}\n\n`);
        client.res.write(`event: shutdown\ndata: ${payload}\n\n`);
        client.res.end();
      } catch {
        // Ignore errors on closing socket
      }
    }
    clients.clear();
    replayBuffer.clear();
    recentEventIds.clear();

    if (subscriber) {
      try {
        await subscriber.quit().catch(() => subscriber.disconnect());
      } catch {
        // Ignore subscriber quit error
      }
    }
  },

  async closeAll() {
    await this.gracefulDrain();
  },
};
