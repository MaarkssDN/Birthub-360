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

/**
 * Dedup + replay (68 PACO, auditoria SSE 2027-01-01): antes o frame era só `data:`,
 * sem `id:`, sem buffer e sem dedup — emissão repetida duplicava o toast e evento
 * emitido durante queda/reconexão se perdia (Last-Event-ID ignorado).
 * Agora: id monotônico por org no frame, buffer circular curto por org para replay
 * via Last-Event-ID e dedup de emissão repetida em janela curta.
 */
const REPLAY_BUFFER_MAX = 100;
const REPLAY_TTL_MS = 5 * 60 * 1000;
const DEDUP_WINDOW_MS = 60 * 1000;

const seqByOrg = new Map<string, number>();
const replayByOrg = new Map<string, Array<{ id: number; frame: string; at: number }>>();
const dedupSeen = new Map<string, number>();

type AppNotification =
  | {
      type: 'voice-qualified';
      organizationId: string;
      leadId: string;
      message: string;
    }
  | {
      type: 'company-enriched';
      organizationId: string;
      companyId: string;
      message: string;
      fit?: { score: number; temperature: string };
    };

function dedupKey(payload: AppNotification): string {
  const entityId = payload.type === 'voice-qualified' ? payload.leadId : payload.companyId;
  return `${payload.type}|${payload.organizationId}|${entityId}|${payload.message}`;
}

function deliverLocally(payload: AppNotification) {
  const now = Date.now();

  const key = dedupKey(payload);
  const seenAt = dedupSeen.get(key);
  if (seenAt !== undefined && now - seenAt < DEDUP_WINDOW_MS) return;
  dedupSeen.set(key, now);
  for (const [k, at] of dedupSeen) {
    if (now - at >= DEDUP_WINDOW_MS) dedupSeen.delete(k);
  }

  const id = (seqByOrg.get(payload.organizationId) ?? 0) + 1;
  seqByOrg.set(payload.organizationId, id);
  const frame = `id: ${id}\ndata: ${JSON.stringify(payload)}\n\n`;

  const buffer = replayByOrg.get(payload.organizationId) ?? [];
  buffer.push({ id, frame, at: now });
  while (buffer.length > REPLAY_BUFFER_MAX || (buffer[0] && now - buffer[0].at > REPLAY_TTL_MS)) {
    buffer.shift();
  }
  replayByOrg.set(payload.organizationId, buffer);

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
      deliverLocally(JSON.parse(message) as AppNotification);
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

    res.write('retry: 3000\n\n');

    // Replay do delta perdido na desconexão: só frames da própria org com id
    // maior que o Last-Event-ID enviado pelo EventSource na reconexão.
    const lastEventId = Number(req.headers?.['last-event-id']);
    if (Number.isFinite(lastEventId) && lastEventId > 0) {
      const now = Date.now();
      for (const entry of replayByOrg.get(organizationId) ?? []) {
        if (entry.id > lastEventId && now - entry.at <= REPLAY_TTL_MS) {
          res.write(entry.frame);
        }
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

  notifyVoiceQualified(organizationId: string, leadId: string, message: string) {
    const payload: AppNotification = {
      type: 'voice-qualified',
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
    details?: { fit?: { score: number; temperature: string }; message?: string },
  ) {
    const payload: AppNotification = {
      type: 'company-enriched',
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
    seqByOrg.clear();
    replayByOrg.clear();
    dedupSeen.clear();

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
