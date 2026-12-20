import { logger } from '../../../lib/logger.js';
import { recordSwarmMissionRefused } from './swarmMetrics.service.js';

/**
 * Kill switch do runtime do enxame por organização (71 Clara, Lote 4).
 *
 * `SWARM_RUNTIME_DISABLED_ORGANIZATIONS`: ids separados por vírgula; `*`/`all`
 * desliga para todas. Vazio/ausente = nenhuma desligada (comportamento atual,
 * sem quebra). Mesmo padrão operacional do opt-in do scheduler
 * (`SWARM_SCHEDULER_ORGANIZATIONS`), mas como freio: vale para missão manual,
 * stream, especialista Commercial V3 e rodada do scheduler. Só desliga —
 * nunca eleva autonomia nem libera outbound sem aprovação humana.
 * Evolução futura: flag em banco (Vic 27) atrás desta mesma interface.
 */
export class SwarmRuntimeDisabledError extends Error {
  /** errorHandler respeita err.statusCode: kill switch é indisponibilidade, não erro 500. */
  public readonly statusCode = 503;
  public readonly code = 'SWARM_RUNTIME_DISABLED';

  constructor() {
    super('Swarm runtime disabled for this organization');
    this.name = 'SwarmRuntimeDisabledError';
  }
}

export function isSwarmRuntimeDisabled(
  organizationId: string,
  rawList: string | undefined = process.env.SWARM_RUNTIME_DISABLED_ORGANIZATIONS,
): boolean {
  const raw = (rawList ?? '').trim();
  if (!raw) return false;
  if (raw === '*' || raw === 'all') return true;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(organizationId);
}

/** Recusa observável sem vazar id de organização no log (padrão R2 do G4). */
export function assertSwarmRuntimeEnabled(organizationId: string): void {
  if (!isSwarmRuntimeDisabled(organizationId)) return;
  logger.warn({ event: 'swarm_runtime_disabled' }, 'Swarm mission refused');
  recordSwarmMissionRefused('runtime_disabled');
  throw new SwarmRuntimeDisabledError();
}
