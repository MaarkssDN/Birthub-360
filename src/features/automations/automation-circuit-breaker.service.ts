import { logger } from '../../lib/logger.js';
import { cacheConnection, redisConfigured } from '../../lib/queue/redis.js';

/**
 * Circuit-breaker distribuído por tenant+regra (G4 — residual do motor de automações).
 *
 * Problema: o estado vivia num Map em memória chaveado só por `automation.id`
 * (`automation.engine.ts`): restart zerava as falhas e, com N instâncias, cada uma
 * precisava acumular 5 falhas próprias antes de abrir — a regra quebrada recebia até
 * 5×N tentativas em vez de 5. A chave também não incluía o tenant.
 *
 * Estratégia: hash por tenant+regra no Redis já usado por filas/cache
 * (`cacheConnection`, mesmo primitivo do rate-limit em
 * `automation-rate-limit.service.ts`). Cada operação é um script Lua atômico:
 * check lê `openUntil`; record-failure incrementa `failures` e, ao atingir o limiar,
 * arma `openUntil = now + cooldown` na mesma escrita; record-success apaga a chave.
 * TTL da chave = 4× o cooldown, renovado a cada falha: sobrevive ao resfriamento para
 * a tentativa pós-cooldown (half-open) reabrir com 1 falha, e some sozinho se a regra
 * parar de falhar — sem vazar chave por regra para sempre.
 *
 * Half-open com probe único: expirado o cooldown, o primeiro check adquire
 * atomicamente o probe (lease de 60s no mesmo hash); checks concorrentes são
 * negados até o probe registrar sucesso (fecha/zera), falha (reabre) ou o lease
 * expirar (crash do probe). Sem isso, todos os eventos acumulados passavam juntos
 * na retomada (thundering herd) contra a regra ainda quebrada. Probe barrado
 * depois por rate-limit/duplicate é liberado via `releaseAutomationCircuitProbe`
 * para não segurar a recuperação; a negação do concorrente ocorre antes do
 * claim, sem consumi-lo.
 *
 * Semântica preservada: 5 falhas finais consecutivas abrem por 5min; sucesso zera;
 * checagem antes do rate-limit e do claim de idempotência (pular não consome claim).
 *
 * Fallback por instância: sem Redis configurado ou com Redis indisponível, um Map
 * local mantém a proteção NESTA instância (limite efetivo = 5 falhas × nº de
 * instâncias antes de todas abrirem — declarado, não é garantia distribuída).
 * Falha de Redis nunca derruba o motor: circuit é proteção operacional.
 */

export const CIRCUIT_FAILURE_THRESHOLD = 5;
export const CIRCUIT_COOLDOWN_MS = 5 * 60_000;
/** Lease do probe half-open: cobre retry da ação; expirado, outro probe pode entrar. */
export const CIRCUIT_PROBE_LEASE_MS = 60_000;

const KEY_PREFIX = 'automation:circuit:';
/** TTL do estado: 4× o cooldown (half-open reabre com 1 falha; depois disso, esquece). */
const STATE_TTL_MS = CIRCUIT_COOLDOWN_MS * 4;

export interface AutomationCircuitResult {
  open: boolean;
  failures: number;
  openUntil: number;
  /** Este check adquiriu o probe half-open único (só ele pode executar). */
  probe: boolean;
  /** Fim do lease do probe (token de release); 0 sem probe em voo. */
  probeUntil: number;
  /** `redis` = estado distribuído; `memory` = fallback por instância (limite × instâncias). */
  source: 'redis' | 'memory';
}

interface CircuitInput {
  organizationId: string;
  automationId: string;
}

function circuitKey(input: CircuitInput): string {
  return `${KEY_PREFIX}${input.organizationId}:${input.automationId}`;
}

// Scripts com marcador no comentário: o Redis falso dos testes despacha por ele.
const CHECK_SCRIPT = `
-- circuit-check
local now = tonumber(ARGV[1])
local failures = tonumber(redis.call('HGET', KEYS[1], 'failures') or '0')
local openUntil = tonumber(redis.call('HGET', KEYS[1], 'openUntil') or '0')
local probeUntil = tonumber(redis.call('HGET', KEYS[1], 'probeUntil') or '0')
if openUntil > now then
  return {failures, openUntil, probeUntil, 0}
end
if failures >= tonumber(ARGV[2]) and openUntil > 0 then
  if probeUntil > now then
    return {failures, probeUntil, probeUntil, 0}
  end
  probeUntil = now + tonumber(ARGV[5])
  redis.call('HSET', KEYS[1], 'probeUntil', probeUntil)
  redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[4]))
  return {failures, openUntil, probeUntil, 1}
end
return {failures, openUntil, probeUntil, 0}
`;

const RECORD_FAILURE_SCRIPT = `
-- circuit-record-failure
local failures = redis.call('HINCRBY', KEYS[1], 'failures', 1)
local openUntil = tonumber(redis.call('HGET', KEYS[1], 'openUntil') or '0')
if failures >= tonumber(ARGV[2]) then
  openUntil = tonumber(ARGV[1]) + tonumber(ARGV[3])
  redis.call('HSET', KEYS[1], 'openUntil', openUntil)
end
redis.call('HDEL', KEYS[1], 'probeUntil')
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[4]))
return {failures, openUntil, 0, 0}
`;

const RECORD_SUCCESS_SCRIPT = `
-- circuit-record-success
redis.call('DEL', KEYS[1])
return {0, 0, 0, 0}
`;

const RELEASE_PROBE_SCRIPT = `
-- circuit-release-probe
local probeUntil = tonumber(redis.call('HGET', KEYS[1], 'probeUntil') or '0')
if probeUntil == tonumber(ARGV[6]) then
  redis.call('HDEL', KEYS[1], 'probeUntil')
  probeUntil = 0
end
local failures = tonumber(redis.call('HGET', KEYS[1], 'failures') or '0')
local openUntil = tonumber(redis.call('HGET', KEYS[1], 'openUntil') or '0')
return {failures, openUntil, probeUntil, 0}
`;

const memoryState = new Map<
  string,
  { failures: number; openUntil: number; probeUntil: number; expiresAt: number }
>();

export function __resetAutomationCircuitBreakerForTests(): void {
  memoryState.clear();
}

function memoryEntry(key: string, now: number) {
  const current = memoryState.get(key);
  if (!current || current.expiresAt <= now) {
    if (current) memoryState.delete(key);
    return undefined;
  }
  return current;
}

function toResult(
  failures: number,
  openUntil: number,
  probeUntil: number,
  probe: boolean,
  now: number,
  source: 'redis' | 'memory',
): AutomationCircuitResult {
  return { open: openUntil > now, failures, openUntil, probe, probeUntil, source };
}

async function evalCircuit(
  script: string,
  input: CircuitInput,
  now: number,
  probeToken = 0,
): Promise<[number, number, number, number] | null> {
  if (!redisConfigured) return null;
  try {
    const raw = (await cacheConnection.eval(
      script,
      1,
      circuitKey(input),
      String(now),
      String(CIRCUIT_FAILURE_THRESHOLD),
      String(CIRCUIT_COOLDOWN_MS),
      String(STATE_TTL_MS),
      String(CIRCUIT_PROBE_LEASE_MS),
      String(probeToken),
    )) as unknown;
    if (Array.isArray(raw) && raw.length === 4) {
      const values = raw.map(Number) as [number, number, number, number];
      if (values.every(Number.isFinite)) return values;
    }
    logger.warn(
      { organizationId: input.organizationId, automationId: input.automationId, raw },
      'Resposta inesperada do Redis no circuit-breaker de automação; usando fallback por instância.',
    );
  } catch (err: any) {
    logger.warn(
      { err, organizationId: input.organizationId, automationId: input.automationId },
      'Redis indisponível para circuit-breaker de automação; usando fallback por instância.',
    );
  }
  return null;
}

/** O circuito desta regra está aberto (pular sem executar)? Checado antes do claim. */
export async function checkAutomationCircuit(
  input: CircuitInput,
  now: number = Date.now(),
): Promise<AutomationCircuitResult> {
  const redis = await evalCircuit(CHECK_SCRIPT, input, now);
  if (redis) return toResult(redis[0], redis[1], redis[2], redis[3] === 1, now, 'redis');
  const key = circuitKey(input);
  const local = memoryEntry(key, now);
  if (!local) return toResult(0, 0, 0, false, now, 'memory');
  if (local.openUntil > now) {
    return toResult(local.failures, local.openUntil, local.probeUntil, false, now, 'memory');
  }
  if (local.failures >= CIRCUIT_FAILURE_THRESHOLD && local.openUntil > 0) {
    if (local.probeUntil > now) {
      return toResult(local.failures, local.probeUntil, local.probeUntil, false, now, 'memory');
    }
    local.probeUntil = now + CIRCUIT_PROBE_LEASE_MS;
    local.expiresAt = now + STATE_TTL_MS;
    memoryState.set(key, local);
    return toResult(local.failures, local.openUntil, local.probeUntil, true, now, 'memory');
  }
  return toResult(local.failures, local.openUntil, local.probeUntil, false, now, 'memory');
}

/** Registra falha final: incrementa e abre ao atingir o limiar, atomicamente. */
export async function recordAutomationCircuitFailure(
  input: CircuitInput,
  now: number = Date.now(),
): Promise<AutomationCircuitResult> {
  const redis = await evalCircuit(RECORD_FAILURE_SCRIPT, input, now);
  if (redis) return toResult(redis[0], redis[1], redis[2], false, now, 'redis');
  const key = circuitKey(input);
  const local = memoryEntry(key, now) ?? { failures: 0, openUntil: 0, probeUntil: 0, expiresAt: 0 };
  local.probeUntil = 0;
  local.failures += 1;
  if (local.failures >= CIRCUIT_FAILURE_THRESHOLD) {
    local.openUntil = now + CIRCUIT_COOLDOWN_MS;
  }
  local.expiresAt = now + STATE_TTL_MS;
  // Poda oportunista: sem isto o mapa cresceria com uma entrada por regra para sempre.
  if (memoryState.size > 10_000) {
    for (const [k, v] of memoryState) {
      if (v.expiresAt <= now) memoryState.delete(k);
    }
  }
  memoryState.set(key, local);
  return toResult(local.failures, local.openUntil, 0, false, now, 'memory');
}

/** Sucesso zera o contador e fecha o circuito, no Redis e no fallback local. */
export async function recordAutomationCircuitSuccess(
  input: CircuitInput,
  now: number = Date.now(),
): Promise<void> {
  memoryState.delete(circuitKey(input));
  await evalCircuit(RECORD_SUCCESS_SCRIPT, input, now);
}

/**
 * Libera o probe sem registrar resultado (barrado por rate-limit/duplicate depois
 * do check): o próximo evento pode sondar na hora. Só limpa se o lease ainda for
 * o adquirido (`probeUntil` como token) — release atrasado não derruba probe novo.
 */
export async function releaseAutomationCircuitProbe(
  input: CircuitInput,
  probeUntil: number,
  now: number = Date.now(),
): Promise<void> {
  if (!probeUntil) return;
  const local = memoryEntry(circuitKey(input), now);
  if (local && local.probeUntil === probeUntil) local.probeUntil = 0;
  await evalCircuit(RELEASE_PROBE_SCRIPT, input, now, probeUntil);
}
