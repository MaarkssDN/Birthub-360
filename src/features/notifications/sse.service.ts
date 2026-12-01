import type { Request, Response } from 'express';
import { logger } from '../../lib/logger.js';
import { connection, queuesEnabled } from '../../lib/queue/redis.js';
import { attachSseKeepAlive } from '../../lib/sseKeepAlive.js';

const clients = new Set<{ id: string; orgId: string; res: Response }>();
const voiceSessionClients = new Set<{
  id: string;
  orgId: string;
  sessionId: string;
  res: Response;
}>();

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

type VoiceSessionEvent = {
  event: 'telemetry' | 'intervention_triggered';
  organizationId: string;
  sessionId: string;
  data: unknown;
};

function deliverVoiceSessionLocally(payload: VoiceSessionEvent) {
  const serialized = `event: ${payload.event}\ndata: ${JSON.stringify(payload.data)}\n\n`;
  for (const client of voiceSessionClients) {
    if (client.orgId === payload.organizationId && client.sessionId === payload.sessionId) {
      client.res.write(serialized);
    }
  }
}

function deliverLocally(payload: AppNotification) {
  for (const client of clients) {
    if (client.orgId === payload.organizationId) {
      client.res.write(`data: ${JSON.stringify(payload)}\n\n`);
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

  void subscriber
    .subscribe('voice-notifications', 'voice-session-telemetry')
    .catch((err: unknown) => {
      logger.warn(
        { message: err instanceof Error ? err.message : String(err) },
        'Could not subscribe to voice-notifications Redis channel',
      );
    });

  subscriber.on('message', (channel: string, message: string) => {
    if (channel === 'voice-session-telemetry') {
      try {
        deliverVoiceSessionLocally(JSON.parse(message) as VoiceSessionEvent);
      } catch {
        logger.warn('Invalid voice-session-telemetry payload received from Redis');
      }
      return;
    }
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

    // Heartbeat `: ping` a cada 25s: impede que proxies/load balancers deem a
    // conexão ociosa e a derrubem (timeout típico de 30–60s). O cleanup do timer
    // é automático em `close`/`error` do socket e no `req.on('close')` abaixo.
    const stopKeepAlive = attachSseKeepAlive(res);

    req.on('close', () => {
      stopKeepAlive();
      clients.delete(client);
    });
  },

  addVoiceSessionClient(req: Request, res: Response, organizationId: string, sessionId: string) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const clientId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const client = { id: clientId, orgId: organizationId, sessionId, res };
    voiceSessionClients.add(client);

    const stopKeepAlive = attachSseKeepAlive(res);

    req.on('close', () => {
      stopKeepAlive();
      voiceSessionClients.delete(client);
    });
  },

  publishVoiceSessionTelemetry(organizationId: string, sessionId: string, data: unknown) {
    const payload: VoiceSessionEvent = {
      event: 'telemetry',
      organizationId,
      sessionId,
      data,
    };
    if (!queuesEnabled) {
      deliverVoiceSessionLocally(payload);
      return;
    }
    void connection
      .publish('voice-session-telemetry', JSON.stringify(payload))
      .catch((err: unknown) => {
        logger.warn(
          { message: err instanceof Error ? err.message : String(err) },
          'Could not publish voice telemetry through Redis; delivering locally',
        );
        deliverVoiceSessionLocally(payload);
      });
  },

  publishVoiceSessionIntervention(organizationId: string, sessionId: string, data: unknown) {
    const payload: VoiceSessionEvent = {
      event: 'intervention_triggered',
      organizationId,
      sessionId,
      data,
    };
    if (!queuesEnabled) {
      deliverVoiceSessionLocally(payload);
      return;
    }
    void connection
      .publish('voice-session-telemetry', JSON.stringify(payload))
      .catch((err: unknown) => {
        logger.warn(
          { message: err instanceof Error ? err.message : String(err) },
          'Could not publish voice intervention through Redis; delivering locally',
        );
        deliverVoiceSessionLocally(payload);
      });
  },

  getActiveClientCount(): number {
    return clients.size + voiceSessionClients.size;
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

    for (const client of voiceSessionClients) {
      try {
        client.res.write(`event: server_shutdown\ndata: ${payload}\n\n`);
        client.res.write(`event: shutdown\ndata: ${payload}\n\n`);
        client.res.end();
      } catch {
        // Ignore errors on closing socket
      }
    }
    voiceSessionClients.clear();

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
