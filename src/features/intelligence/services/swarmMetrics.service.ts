import client from 'prom-client';
import { getSwarmConcurrencyState } from './swarmConcurrency.service.js';

/**
 * Métricas do runtime do enxame (71 Clara, Lote 5 — observabilidade honesta).
 * Recusas de governança viram contador Prometheus exposto em `/metrics`
 * (EXPOSE_METRICS), além do log estruturado. Sem label de organização:
 * cardinalidade controlada e nenhum vazamento entre tenants (padrão R2).
 */
export type SwarmRefusalReason = 'missing_tenant' | 'tenant_mismatch' | 'runtime_disabled';

export const swarmMissionRefusedTotal = new client.Counter({
  name: 'swarm_mission_refused_total',
  help: 'Missões do enxame recusadas pela governança do runtime (tenant ausente/divergente, kill switch), por motivo.',
  labelNames: ['reason'] as const,
});

export function recordSwarmMissionRefused(reason: SwarmRefusalReason): void {
  swarmMissionRefusedTotal.inc({ reason });
}

/**
 * Ocupação atual do gate de concorrência (todas as organizações somadas, sem
 * label de org). `collect` lê o estado em memória no scrape — single-instance
 * declarado, mesmo limite honesto do swarmConcurrency.service.
 */
export const swarmMissionsActive = new client.Gauge({
  name: 'swarm_missions_active',
  help: 'Missões do enxame em execução neste processo (todas as organizações).',
  collect() {
    this.set(getSwarmConcurrencyState().active);
  },
});

export const swarmMissionsWaiting = new client.Gauge({
  name: 'swarm_missions_waiting',
  help: 'Missões do enxame aguardando slot de concorrência neste processo (todas as organizações).',
  collect() {
    this.set(getSwarmConcurrencyState().waiting);
  },
});
