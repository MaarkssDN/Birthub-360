export type DownstreamCircuitName =
  | 'redis'
  | 'database'
  | 'bitrix'
  | 'telephony'
  | 'ai'
  | (string & {});

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitConfig {
  failureThreshold: number;
  cooldownMs: number;
  /** Janela deslizante em que as falhas contam para o threshold (default 60s). */
  failureWindowMs?: number;
}

export interface CircuitStatusSnapshot {
  service: string;
  state: CircuitState;
  failures: number;
  failureThreshold: number;
  cooldownMs: number;
  openedAt: string | null;
  openUntil: string | null;
  lastError: string | null;
}

interface InternalCircuitEntry {
  config: Required<CircuitConfig>;
  /** Incrementa a cada abertura; sucesso de operação iniciada antes da abertura é stale. */
  generation: number;
  failures: number;
  failureTimestampsMs: number[];
  halfOpenProbeInFlight: boolean;
  state: CircuitState;
  openedAtMs: number | null;
  openUntilMs: number | null;
  lastError: string | null;
}

const DEFAULT_CIRCUIT_CONFIG: Required<CircuitConfig> = {
  failureThreshold: 3,
  cooldownMs: 30_000,
  failureWindowMs: 60_000,
};

// Config estranha não pode desarmar o circuito (verify #1415): threshold NaN ou
// window 0 = nunca abre; cooldown negativo = half-open imediato. Inválido cai
// para o default, mesmo padrão do clamp de LLM_PROVIDER_TIMEOUT_MS.
function sanitizeConfig(custom?: Partial<CircuitConfig>): Required<CircuitConfig> {
  const threshold = custom?.failureThreshold;
  const cooldown = custom?.cooldownMs;
  const window = custom?.failureWindowMs;
  return {
    failureThreshold:
      typeof threshold === 'number' && Number.isFinite(threshold) && threshold >= 1
        ? Math.floor(threshold)
        : DEFAULT_CIRCUIT_CONFIG.failureThreshold,
    cooldownMs:
      typeof cooldown === 'number' && Number.isFinite(cooldown) && cooldown > 0
        ? cooldown
        : DEFAULT_CIRCUIT_CONFIG.cooldownMs,
    failureWindowMs:
      typeof window === 'number' && Number.isFinite(window) && window > 0
        ? window
        : DEFAULT_CIRCUIT_CONFIG.failureWindowMs,
  };
}

// MEL-42 (Onda 6 / DEM-20261114-007): o registry cobre todas as integrações externas que o
// Agente 06 opera — Bitrix, Stripe, Omie, WhatsApp e provedores de IA (estes últimos via nomes
// dinâmicos `ai:<provider>`, criados sob demanda por `ensureEntry`, por isso não listados aqui).
// Nomes arbitrários continuam válidos (`(string & {})`), então integrações novas não exigem
// mudança neste arquivo — a entrada explícita só garante que o circuit exista no snapshot de
// `/health/ready` mesmo antes da primeira chamada.
const KNOWN_SERVICES: DownstreamCircuitName[] = [
  'redis',
  'database',
  'bitrix',
  'telephony',
  'ai',
  'stripe',
  'omie',
  'whatsapp',
];

export class CircuitOpenError extends Error {
  public readonly service: string;
  public readonly openUntil: Date | null;

  constructor(service: string, openUntilMs: number | null) {
    super(
      `Circuit breaker OPEN for downstream dependency "${service}". Calls are temporarily blocked.`,
    );
    this.name = 'CircuitOpenError';
    this.service = service;
    this.openUntil = openUntilMs ? new Date(openUntilMs) : null;
  }
}

export class CircuitGuardRegistry {
  private readonly circuits = new Map<string, InternalCircuitEntry>();

  constructor(initialServices: string[] = KNOWN_SERVICES) {
    for (const service of initialServices) {
      this.ensureEntry(service);
    }
  }

  private ensureEntry(
    service: string,
    customConfig?: Partial<CircuitConfig>,
  ): InternalCircuitEntry {
    let entry = this.circuits.get(service);
    if (!entry) {
      entry = {
        config: sanitizeConfig(customConfig),
        generation: 0,
        failures: 0,
        failureTimestampsMs: [],
        halfOpenProbeInFlight: false,
        state: 'CLOSED',
        openedAtMs: null,
        openUntilMs: null,
        lastError: null,
      };
      this.circuits.set(service, entry);
    }
    // Config é imutável após a criação da entrada: um chamador não pode reconfigurar
    // silenciosamente o circuito global de um serviço que outros também usam
    // (AUDIT-RECUPERACAO-20261215). customConfig só vale na primeira criação.
    return entry;
  }

  private refreshState(entry: InternalCircuitEntry, nowMs = Date.now()): CircuitState {
    if (entry.state === 'OPEN' && entry.openUntilMs !== null && nowMs >= entry.openUntilMs) {
      entry.state = 'HALF_OPEN';
    }
    return entry.state;
  }

  public isOpen(service: DownstreamCircuitName, nowMs = Date.now()): boolean {
    const entry = this.ensureEntry(service);
    return this.refreshState(entry, nowMs) === 'OPEN';
  }

  public getState(service: DownstreamCircuitName, nowMs = Date.now()): CircuitState {
    const entry = this.ensureEntry(service);
    return this.refreshState(entry, nowMs);
  }

  public recordSuccess(service: DownstreamCircuitName, nowMs = Date.now()): void {
    const entry = this.ensureEntry(service);
    // Ressalva G4 #1415: sucesso externo/stale nao fecha circuito OPEN dentro
    // do cooldown — so o probe HALF_OPEN (cooldown vencido) ou CLOSED fecha.
    if (this.refreshState(entry, nowMs) === 'OPEN') return;
    entry.failures = 0;
    entry.failureTimestampsMs = [];
    entry.halfOpenProbeInFlight = false;
    entry.state = 'CLOSED';
    entry.openedAtMs = null;
    entry.openUntilMs = null;
    entry.lastError = null;
  }

  public recordFailure(
    service: DownstreamCircuitName,
    err?: unknown,
    nowMs = Date.now(),
  ): CircuitState {
    const entry = this.ensureEntry(service);
    this.refreshState(entry, nowMs);

    // Janela deslizante: falhas antigas expiram e não abrem o circuito sozinhas.
    entry.failureTimestampsMs = entry.failureTimestampsMs.filter(
      (ts) => nowMs - ts < entry.config.failureWindowMs,
    );
    entry.failureTimestampsMs.push(nowMs);
    entry.failures = entry.failureTimestampsMs.length;
    entry.lastError = err instanceof Error ? err.message : err ? String(err) : 'Unknown failure';

    if (entry.state === 'HALF_OPEN' || entry.failures >= entry.config.failureThreshold) {
      // Ressalva G4 #1415: falha atrasada com circuito ja OPEN nao estende
      // openUntil — o cooldown corre da abertura original.
      if (entry.state !== 'OPEN') {
        entry.generation += 1;
        entry.state = 'OPEN';
        entry.openedAtMs = nowMs;
        entry.openUntilMs = nowMs + entry.config.cooldownMs;
      }
    }

    return entry.state;
  }

  public async execute<T>(
    service: DownstreamCircuitName,
    operation: () => Promise<T>,
    options?: Partial<CircuitConfig> & { nowMs?: number },
  ): Promise<T> {
    const entry = this.ensureEntry(service, options);
    const nowMs = options?.nowMs ?? Date.now();
    const currentState = this.refreshState(entry, nowMs);

    if (currentState === 'OPEN') {
      throw new CircuitOpenError(service, entry.openUntilMs);
    }

    // HALF_OPEN admite UM probe por vez: sem isso, todo o tráfego represado bate no
    // provedor que está voltando (thundering herd) e o derruba de novo.
    const isHalfOpenProbe = currentState === 'HALF_OPEN';
    if (isHalfOpenProbe) {
      if (entry.halfOpenProbeInFlight) {
        throw new CircuitOpenError(service, entry.openUntilMs);
      }
      entry.halfOpenProbeInFlight = true;
    }

    const generationAtStart = entry.generation;
    try {
      const result = await operation();
      // Sucesso stale (verify #1415): operação iniciada em CLOSED que termina
      // depois de o circuito abrir não fecha o circuito nem zera as falhas —
      // só o probe HALF_OPEN (ou sucesso na mesma geração CLOSED) fecha.
      if (isHalfOpenProbe || entry.generation === generationAtStart) {
        this.recordSuccess(service);
      }
      return result;
    } catch (err) {
      this.recordFailure(service, err, Date.now());
      throw err;
    } finally {
      if (isHalfOpenProbe) entry.halfOpenProbeInFlight = false;
    }
  }

  public getSnapshot(nowMs = Date.now()): Record<string, CircuitStatusSnapshot> {
    const snapshot: Record<string, CircuitStatusSnapshot> = {};
    for (const [service, entry] of this.circuits.entries()) {
      const state = this.refreshState(entry, nowMs);
      snapshot[service] = {
        service,
        state,
        failures: entry.failures,
        failureThreshold: entry.config.failureThreshold,
        cooldownMs: entry.config.cooldownMs,
        openedAt: entry.openedAtMs ? new Date(entry.openedAtMs).toISOString() : null,
        openUntil: entry.openUntilMs ? new Date(entry.openUntilMs).toISOString() : null,
        lastError: entry.lastError,
      };
    }
    return snapshot;
  }

  public reset(service?: DownstreamCircuitName): void {
    if (service) {
      this.circuits.delete(service);
      this.ensureEntry(service);
      return;
    }
    this.circuits.clear();
    for (const known of KNOWN_SERVICES) {
      this.ensureEntry(known);
    }
  }
}

export const circuitGuard = new CircuitGuardRegistry();

export function getCircuitHealthSnapshot(
  nowMs = Date.now(),
): Record<string, CircuitStatusSnapshot> {
  return circuitGuard.getSnapshot(nowMs);
}
