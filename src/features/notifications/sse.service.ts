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

const RECENT_EVENT_TTL_MS = 5 * 60 * 1000;
const recentEventIds = new Map<string, number>();

/** Suprime reentrega do mesmo evento (retry do produtor / publish+fallback). */
function isDuplicateEvent(eventId: string): boolean {
  const now = Date.now();
  for (const [id, ts] of recentEventIds) {
    if (now - ts > RECENT_EVENT_TTL_MS) recentEventIds.delete(id);
  }
  if (recentEventIds.has(eventId)) return true;
  recentEventIds.set(eventId, now);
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
    client.res.write(frame);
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
    clients.add(client);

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
    const payload: AppNotification = {
      type: 'voice-qualified',
      eventId: options?.eventId?.trim() || randomUUID(),
      organizationId,
      leadId,
      message,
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
    const payload: AppNotification = {
      type: 'company-enriched',
      eventId: details?.eventId?.trim() || randomUUID(),
      organizationId,
      companyId,
      message:
        details?.message || 'Dados da empresa e pontuação de fit do lead enriquecidos com sucesso.',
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
    const payload = JSON.stringify({
      message: 'Server is shutting down',
      reconnectAfterMs,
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
