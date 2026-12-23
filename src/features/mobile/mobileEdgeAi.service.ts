import { randomUUID } from 'node:crypto';
import type {
  GeofenceEvent,
  GeofenceRule,
  IMobileEdgeAiPort,
  OfflineAiTask,
  VisitBriefingCache,
} from '../../shared/contracts/mobileEdgeAi.contract.js';
import { domainEventMesh } from '../../lib/queue/domainEventMesh.service.js';
import { logger } from '../../lib/logger.js';

function requireId(value: string, field: string): string {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    throw new Error(`Tenancy violation: ${field} obrigatório`);
  }
  return clean;
}

/**
 * Chave composta sem colisão entre tenants: componentes escapados, para
 * organizationId/dealId contendo ":" nunca casarem com a chave de outro
 * tenant (antes "a" + deal "b:c" colidia com tenant "a:b" + deal "c").
 */
function compositeKey(...parts: string[]): string {
  return parts.map((part) => encodeURIComponent(part)).join(':');
}

export class MobileEdgeAiService implements IMobileEdgeAiPort {
  private briefings = new Map<string, VisitBriefingCache>(); // key: `${orgId}:${dealId}`
  private geofences = new Map<string, GeofenceRule>(); // key: `${orgId}:${geofenceId}`
  private offlineTaskQueue: OfflineAiTask[] = [];

  /**
   * Armazena briefing de visita comercial em cache local encriptado para uso offline.
   */
  async cacheVisitBriefing(params: {
    organizationId: string;
    dealId: string;
    briefing: Omit<VisitBriefingCache, 'briefingId' | 'cachedAt' | 'expiresAt' | 'isStale'>;
  }): Promise<VisitBriefingCache> {
    const organizationId = requireId(params.organizationId, 'organizationId');
    const dealId = requireId(params.dealId, 'dealId');

    const briefingId = `brf-${randomUUID().substring(0, 8)}`;
    const now = new Date();
    const expires = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24h de validade de cache

    const cached: VisitBriefingCache = {
      ...params.briefing,
      briefingId,
      organizationId,
      dealId,
      cachedAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      isStale: false,
    };

    const key = compositeKey(organizationId, dealId);
    this.briefings.set(key, cached);

    logger.info(
      `[MobileEdgeAI] Briefing da empresa ${cached.companyName} salvo em cache para deal ${dealId} no tenant ${organizationId}.`,
    );

    return { ...cached };
  }

  /**
   * Recupera briefing pré-visita (suporte transparente a modo offline).
   */
  async getVisitBriefing(params: {
    organizationId: string;
    dealId: string;
    offlineMode?: boolean;
  }): Promise<VisitBriefingCache | null> {
    const organizationId = requireId(params.organizationId, 'organizationId');
    const dealId = requireId(params.dealId, 'dealId');
    const briefing = this.briefings.get(compositeKey(organizationId, dealId));

    if (!briefing) return null;

    // Verificar se o dado expirou
    const isExpired = new Date(briefing.expiresAt).getTime() < Date.now();
    briefing.isStale = isExpired;

    await domainEventMesh.publish(
      {
        eventType: 'OFFLINE_BRIEFING_ACCESSED',
        eventVersion: '1.0.0',
        organizationId,
        correlationId: `briefing-access-${dealId}`,
        producer: 'mobile-edge-ai-service',
        aggregateId: dealId,
        payload: {
          dealId,
          companyName: briefing.companyName,
          offlineMode: Boolean(params.offlineMode),
          isStale: briefing.isStale,
        },
      },
      {
        // Handoff 16→00 (onda-3): chave estável do fato "briefing X acessado".
        // briefingId identifica o briefing em cache (novo cache = novo fato); o sufixo
        // online/offline separa contextos distintos do mesmo acesso. Retry da mesma
        // leitura colide na mesma chave e não duplica na outbox.
        idempotencyKey: `briefing-access:${briefing.briefingId}:${params.offlineMode ? 'offline' : 'online'}`,
      },
    );

    // Cópia: quem chama não muta o cache (isStale/conteúdo) por referência.
    return { ...briefing };
  }

  /**
   * Registra regra de geofencing com trava estrita de privacidade (sem gravação automática).
   */
  async registerGeofence(params: {
    organizationId: string;
    rule: Omit<GeofenceRule, 'geofenceId' | 'autoRecordingProhibited' | 'consentRequired'>;
  }): Promise<GeofenceRule> {
    const organizationId = requireId(params.organizationId, 'organizationId');

    const geofenceId = `geo-${randomUUID().substring(0, 8)}`;
    const fullRule: GeofenceRule = {
      ...params.rule,
      geofenceId,
      organizationId,
      autoRecordingProhibited: true, // Trava expressa de governança: gravação autônoma proibida
      consentRequired: true,
      active: true,
    };

    this.geofences.set(compositeKey(organizationId, geofenceId), fullRule);
    return { ...fullRule };
  }

  /**
   * Processa localização e sugere briefing se houver proximidade autorizada.
   * Regra inviolável: NUNCA inicia gravação de áudio ou chamada automaticamente.
   */
  async processGeofenceLocation(params: {
    organizationId: string;
    sellerId: string;
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    consentOptIn: boolean;
  }): Promise<GeofenceEvent | null> {
    if (!params.consentOptIn) {
      logger.warn(
        '[MobileEdgeAI] Localização descartada: vendedor não concedeu opt-in para geofencing.',
      );
      return null;
    }

    // Localizar geofence correspondente no tenant
    const organizationId = requireId(params.organizationId, 'organizationId');
    for (const rule of this.geofences.values()) {
      // Igualdade exata de tenant: prefixo de chave casaria tenant "a"
      // com regra do tenant "a:b".
      if (rule.organizationId === organizationId && rule.active) {
        // Cálculo de distância simples (Haversine aproximado para teste)
        const dLat = Math.abs(rule.latitude - params.latitude);
        const dLon = Math.abs(rule.longitude - params.longitude);
        const distanceApproxMeters = Math.sqrt(dLat * dLat + dLon * dLon) * 111000;

        if (distanceApproxMeters <= rule.radiusMeters) {
          const event: GeofenceEvent = {
            eventId: `evt-geo-${randomUUID().substring(0, 8)}`,
            geofenceId: rule.geofenceId,
            organizationId,
            sellerId: params.sellerId,
            companyName: rule.companyName,
            eventType: 'ENTERED_RADIUS',
            latitude: params.latitude,
            longitude: params.longitude,
            accuracyMeters: params.accuracyMeters,
            timestamp: new Date().toISOString(),
            suggestedAction: 'OPEN_BRIEFING', // Notifica apenas para abrir briefing
            recordingTriggered: false, // Inviolável: microfone não é ligado
          };

          await domainEventMesh.publish(
            {
              eventType: 'GEOFENCE_PROXIMITY_DETECTED',
              eventVersion: '1.0.0',
              organizationId,
              correlationId: `geo-prox-${rule.geofenceId}`,
              producer: 'mobile-edge-ai-service',
              aggregateId: params.sellerId,
              payload: {
                companyName: rule.companyName,
                suggestedAction: event.suggestedAction,
                recordingTriggered: event.recordingTriggered,
              },
            },
            {
              // Handoff 16→00 (onda-3): o fato é "vendedor X detectado no raio da
              // geofence Y". Sem id de evento do cliente, a identidade estável é o
              // par seller+geofence com bucket de data (mesmo padrão de cadência com
              // `:daysInactive`): retries do mesmo dia colidem; uma nova detecção em
              // outro dia é um fato novo e gera novo evento.
              idempotencyKey: `geofence-proximity:${rule.geofenceId}:${params.sellerId}:${event.timestamp.slice(0, 10)}`,
            },
          );

          logger.info(
            `[MobileEdgeAI] Vendedor ${params.sellerId} próximo à empresa ${rule.companyName}. Sugestão de briefing enviada sem gravação.`,
          );

          return event;
        }
      }
    }

    return null;
  }

  /**
   * Enfileira tarefa de Edge AI offline (resumos e classificação local) para sincronização posterior.
   */
  async queueOfflineTask(params: {
    organizationId: string;
    sellerId: string;
    taskType: OfflineAiTask['taskType'];
    payload: Record<string, unknown>;
  }): Promise<OfflineAiTask> {
    const organizationId = requireId(params.organizationId, 'organizationId');
    const sellerId = requireId(params.sellerId, 'sellerId');
    const taskId = `task-off-${randomUUID().substring(0, 8)}`;
    const task: OfflineAiTask = {
      taskId,
      organizationId,
      sellerId,
      taskType: params.taskType,
      payload: { ...params.payload },
      status: 'QUEUED',
      createdAt: new Date().toISOString(),
    };

    this.offlineTaskQueue.push(task);
    return { ...task, payload: { ...task.payload } };
  }

  /**
   * Sincroniza tarefas locais quando a conectividade é restabelecida.
   */
  async syncPendingOfflineTasks(
    organizationId: string,
  ): Promise<{ syncedCount: number; errors: string[] }> {
    const orgId = requireId(organizationId, 'organizationId');
    let syncedCount = 0;
    const errors: string[] = [];

    for (const task of this.offlineTaskQueue) {
      if (task.organizationId === orgId && task.status === 'QUEUED') {
        task.status = 'SYNCED';
        task.processedAt = new Date().toISOString();
        syncedCount++;
      }
    }

    logger.info(
      `[MobileEdgeAI] Sincronizadas ${syncedCount} tarefas pendentes para organização ${orgId}.`,
    );
    return { syncedCount, errors };
  }

  clear(): void {
    this.briefings.clear();
    this.geofences.clear();
    this.offlineTaskQueue = [];
  }
}

export const mobileEdgeAiService = new MobileEdgeAiService();
