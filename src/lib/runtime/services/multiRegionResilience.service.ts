import { randomUUID } from 'node:crypto';
import type {
  FailoverEvent,
  IMultiRegionResiliencePort,
  RegionIdentifier,
  RegionTelemetry,
} from '../../../shared/contracts/multiRegionResilience.contract.js';
import { logger } from '../../logger.js';
import { domainEventMesh } from '../../queue/domainEventMesh.service.js';

export class MultiRegionResilienceService implements IMultiRegionResiliencePort {
  private regions = new Map<RegionIdentifier, RegionTelemetry>();
  private failovers = new Map<string, FailoverEvent>();

  // Sem seed: telemetria só existe quando registerTelemetry recebe medição real de um
  // coletor. Regiões sem medição NÃO são reportadas como healthy com números inventados
  // (AUDIT-RECUPERACAO-20261215) — listAllRegions devolve só o que foi medido e
  // getRegionHealth lança para região sem telemetria registrada.

  async registerTelemetry(telemetry: RegionTelemetry): Promise<void> {
    this.regions.set(telemetry.region, telemetry);
    logger.info(
      `[MultiRegionResilience] Telemetria atualizada para ${telemetry.region}: status=${telemetry.status}, latência=${telemetry.latencyMs}ms.`,
    );
  }

  async getRegionHealth(region: RegionIdentifier): Promise<RegionTelemetry> {
    const data = this.regions.get(region);
    if (!data) {
      throw new Error(`Região desconhecida: ${region}`);
    }
    return data;
  }

  async listAllRegions(): Promise<RegionTelemetry[]> {
    return Array.from(this.regions.values());
  }

  /**
   * Dispara o procedimento controlado de failover de tráfego entre regiões.
   */
  async triggerFailover(params: {
    fromRegion: RegionIdentifier;
    toRegion: RegionIdentifier;
    reason: string;
    organizationId?: string;
  }): Promise<FailoverEvent> {
    if (params.fromRegion === params.toRegion) {
      throw new Error('Região de origem e destino de failover não podem ser idênticas.');
    }

    const sourceHealth = await this.getRegionHealth(params.fromRegion);
    const targetHealth = await this.getRegionHealth(params.toRegion);

    if (targetHealth.status === 'unreachable') {
      throw new Error(`Região de destino ${params.toRegion} está inacessível. Failover cancelado.`);
    }

    const failoverId = `failover-${randomUUID().substring(0, 8)}`;
    const now = new Date();

    // Atualizar status das regiões
    sourceHealth.status = 'degraded';
    this.regions.set(params.fromRegion, sourceHealth);

    // Honestidade operacional: este serviço NÃO redireciona tráfego (não há integração
    // com DNS/LB/orquestrador aqui), então o evento nasce 'initiated', com 0% redirecionado
    // e sem completedAt/durationMs fabricados. Quem executar o redirecionamento real deve
    // atualizar o evento com a medição observada.
    const failoverEvent: FailoverEvent = {
      failoverId,
      organizationId: params.organizationId,
      fromRegion: params.fromRegion,
      toRegion: params.toRegion,
      reason: params.reason,
      initiatedAt: now.toISOString(),
      reroutedTrafficPercent: 0,
      statePreserved: false,
      status: 'initiated',
    };

    this.failovers.set(failoverId, failoverEvent);

    // Handoff 16→00 (onda-3): idempotencyKey = identidade estável do fato de negócio.
    // O failoverId é gerado uma única vez por execução de triggerFailover e representa o
    // fato "failover de {from} para {to} nesta transição". Um retry de publish do MESMO
    // evento reutiliza a chave e é deduplicado pela UNIQUE parcial da outbox; um failover
    // genuinamente novo (nova chamada a triggerFailover) gera novo failoverId e, portanto,
    // nova chave — nunca randomUUID por publish.
    await domainEventMesh.publish(
      {
        eventType: 'MULTI_REGION_FAILOVER_TRIGGERED',
        eventVersion: '1.0.0',
        organizationId: params.organizationId ?? 'global-cluster',
        correlationId: `failover-${failoverId}`,
        producer: 'multi-region-resilience-engine',
        aggregateId: params.fromRegion,
        payload: {
          fromRegion: params.fromRegion,
          toRegion: params.toRegion,
          reason: params.reason,
        },
      },
      {
        idempotencyKey: `multi-region-failover:${params.fromRegion}->${params.toRegion}:${failoverId}`,
      },
    );

    logger.warn(
      `[MultiRegionResilience] Failover ${failoverId} INICIADO (sem redirecionamento executado por este serviço): ${params.fromRegion} -> ${params.toRegion}. Motivo: ${params.reason}.`,
    );

    return failoverEvent;
  }

  async getFailoverStatus(failoverId: string): Promise<FailoverEvent | null> {
    return this.failovers.get(failoverId) ?? null;
  }

  clear(): void {
    this.failovers.clear();
    this.regions.clear();
  }
}

export const multiRegionResilienceService = new MultiRegionResilienceService();
