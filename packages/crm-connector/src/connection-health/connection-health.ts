/**
 * N15 — Health check de conexão (59 Ruy, Squad 50).
 *
 * Derivação única e testável do estado de saúde de cada integração
 * (frente 10-observabilidade §7.3): a cor do painel NUNCA é escolhida
 * na tela nem fabricada — verde só com SUCCESS provado e recente.
 * Módulo puro: quem chama coleta os sinais (sync_run, credencial, drift);
 * aqui só se deriva estado. Saída é allowlist: nenhum campo de credencial
 * ou payload atravessa, mesmo se vier no objeto de entrada.
 */

export type CredentialState = 'valid' | 'expiring' | 'expired' | 'revoked' | 'unknown';
export type SyncRunStatus = 'SUCCESS' | 'PARTIAL' | 'FAILED' | 'INCOMPLETE' | 'STALE';

export type HealthState =
  | 'healthy' // 🟢 atualizado — SUCCESS provado dentro da janela
  | 'degraded' // 🟡 atrasado / parcial / divergência
  | 'action-required' // 🔴 precisa de ação (credencial, falha, atraso crítico)
  | 'empty' // ⚪ ainda sem dados — nenhuma execução
  | 'stale' // ⚪ informação desatualizada — leitura do painel velha
  | 'unknown'; // ⚪ não dá para afirmar (sinal inválido/ausente) — nunca verde

export type HealthReason =
  | 'credential-expired'
  | 'credential-revoked'
  | 'credential-expiring'
  | 'credential-unknown'
  | 'no-runs-yet'
  | 'last-run-failed'
  | 'last-run-incomplete'
  | 'last-run-partial'
  | 'success-overdue'
  | 'success-critically-overdue'
  | 'no-proven-success'
  | 'drift-above-threshold'
  | 'panel-data-stale'
  | 'clock-skew'
  | 'invalid-signal';

export interface ConnectionSignals {
  tenantId: string;
  connectionId: string;
  adapter: string;
  credentialState: CredentialState;
  /** Última execução terminal conhecida; null = nunca rodou. */
  lastRun: { status: SyncRunStatus; finishedAt: string } | null;
  /** Último SUCCESS com completude provada (frente 10 §5.3); null = nenhum. */
  lastProvenSuccessAt: string | null;
  /** Janela esperada entre sincronizações bem-sucedidas (ms). */
  expectedIntervalMs: number;
  /** Fração de drift aberto 0..1; null = não medido. */
  driftRatio?: number | null;
  /** Quando o painel leu estes sinais; velho demais => stale. */
  observedAt: string;
}

export interface HealthThresholds {
  /** Atraso > expectedInterval * fator => crítico (🔴). Padrão 2. */
  criticalOverdueFactor?: number;
  /** Drift acima disto => 🟡. Padrão 0.01 (1%) — calibrar com dados reais. */
  driftThreshold?: number;
  /** Leitura do painel mais velha que isto (ms) => stale. Padrão 5 min. */
  panelStaleMs?: number;
  /** Tolerância de relógio p/ timestamps no futuro (ms). Padrão 60s. */
  clockSkewMs?: number;
}

export interface ConnectionHealth {
  tenantId: string;
  connectionId: string;
  adapter: string;
  state: HealthState;
  label: string; // pt-BR simples p/ visão do cliente
  reasons: HealthReason[];
  /** Ação sugerida ao cliente, quando há; null = nada a fazer. */
  action: 'reconnect' | 'wait' | 'contact-support' | null;
  lastProvenSuccessAt: string | null;
  /** Idade do último sucesso provado (ms); null sem sucesso provado. */
  successAgeMs: number | null;
  observedAt: string;
}

const LABELS: Record<HealthState, string> = {
  healthy: 'Atualizado',
  degraded: 'Atrasado ou parcial',
  'action-required': 'Precisa de ação',
  empty: 'Ainda sem dados',
  stale: 'Informação desatualizada',
  unknown: 'Estado desconhecido',
};

function parseTs(v: string | null | undefined): number | null {
  if (typeof v !== 'string' || v.length === 0) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

export function deriveConnectionHealth(
  signals: ConnectionSignals,
  now: Date,
  thresholds: HealthThresholds = {},
): ConnectionHealth {
  const criticalFactor = thresholds.criticalOverdueFactor ?? 2;
  const driftThreshold = thresholds.driftThreshold ?? 0.01;
  const panelStaleMs = thresholds.panelStaleMs ?? 5 * 60_000;
  const clockSkewMs = thresholds.clockSkewMs ?? 60_000;
  const nowMs = now.getTime();

  const base = {
    tenantId: signals.tenantId,
    connectionId: signals.connectionId,
    adapter: signals.adapter,
    lastProvenSuccessAt: signals.lastProvenSuccessAt ?? null,
    observedAt: signals.observedAt,
  };
  const done = (
    state: HealthState,
    reasons: HealthReason[],
    action: ConnectionHealth['action'],
    successAgeMs: number | null,
  ): ConnectionHealth => ({ ...base, state, label: LABELS[state], reasons, action, successAgeMs });

  // Sinal estruturalmente inválido falha fechado: unknown, nunca verde.
  const observedMs = parseTs(signals.observedAt);
  if (
    !signals.tenantId || !signals.connectionId || !signals.adapter ||
    observedMs === null || !Number.isFinite(signals.expectedIntervalMs) ||
    signals.expectedIntervalMs <= 0 || !Number.isFinite(nowMs)
  ) {
    return done('unknown', ['invalid-signal'], 'contact-support', null);
  }

  const successMs = parseTs(signals.lastProvenSuccessAt);
  const lastRunMs = signals.lastRun ? parseTs(signals.lastRun.finishedAt) : null;
  if ((signals.lastProvenSuccessAt !== null && successMs === null) ||
      (signals.lastRun !== null && lastRunMs === null)) {
    return done('unknown', ['invalid-signal'], 'contact-support', null);
  }
  // Timestamp no futuro além da tolerância: relógio não confiável, sem verde.
  if ([observedMs, successMs, lastRunMs].some((t) => t !== null && t - nowMs > clockSkewMs)) {
    return done('unknown', ['clock-skew'], 'contact-support',
      successMs === null ? null : Math.max(0, nowMs - successMs));
  }

  const successAgeMs = successMs === null ? null : nowMs - successMs;

  // 1) Credencial manda: expirada/revogada é 🔴 mesmo com sucesso recente.
  if (signals.credentialState === 'expired' || signals.credentialState === 'revoked') {
    return done('action-required',
      [signals.credentialState === 'expired' ? 'credential-expired' : 'credential-revoked'],
      'reconnect', successAgeMs);
  }
  // 2) Nunca rodou: empty (distinguível de erro e de stale).
  if (signals.lastRun === null && successMs === null) {
    return done('empty', ['no-runs-yet'], 'wait', null);
  }
  // 3) Sem sucesso provado: nunca verde; falha terminal é 🔴.
  if (successMs === null) {
    if (signals.lastRun?.status === 'FAILED') {
      return done('action-required', ['last-run-failed', 'no-proven-success'], 'contact-support', null);
    }
    return done('degraded', ['no-proven-success'], 'wait', null);
  }
  // 4) Atraso do sucesso provado contra a janela esperada.
  if (successAgeMs !== null && successAgeMs > signals.expectedIntervalMs * criticalFactor) {
    return done('action-required', ['success-critically-overdue'], 'contact-support', successAgeMs);
  }
  if (successAgeMs !== null && successAgeMs > signals.expectedIntervalMs) {
    return done('degraded', ['success-overdue'], 'wait', successAgeMs);
  }
  // 5) Última extração sem completude provada => 🟡 parcial (B-12).
  if (signals.lastRun?.status === 'INCOMPLETE' || signals.lastRun?.status === 'PARTIAL') {
    return done('degraded',
      [signals.lastRun.status === 'INCOMPLETE' ? 'last-run-incomplete' : 'last-run-partial'],
      'wait', successAgeMs);
  }
  if (signals.lastRun?.status === 'FAILED') {
    return done('degraded', ['last-run-failed'], 'wait', successAgeMs);
  }
  // 6) Drift acima do limiar => 🟡 divergência detectada.
  if (typeof signals.driftRatio === 'number' && signals.driftRatio > driftThreshold) {
    return done('degraded', ['drift-above-threshold'], 'wait', successAgeMs);
  }
  // 7) Credencial expirando / desconhecida não sustenta verde.
  if (signals.credentialState === 'expiring') {
    return done('degraded', ['credential-expiring'], 'reconnect', successAgeMs);
  }
  if (signals.credentialState === 'unknown') {
    return done('unknown', ['credential-unknown'], 'contact-support', successAgeMs);
  }
  // 8) Leitura do painel velha: stale — não mascara 🔴/🟡 acima, mas barra o verde.
  if (nowMs - observedMs > panelStaleMs) {
    return done('stale', ['panel-data-stale'], 'wait', successAgeMs);
  }
  // 9) Só aqui: SUCCESS provado recente + credencial válida + leitura fresca.
  return done('healthy', [], null, successAgeMs);
}

export interface HealthSummary {
  tenantId: string;
  total: number;
  counts: Record<HealthState, number>;
  /** Pior estado presente (action-required > degraded > unknown/stale/empty > healthy). */
  worst: HealthState | null;
  connections: ConnectionHealth[];
}

const SEVERITY: Record<HealthState, number> = {
  'action-required': 5, degraded: 4, unknown: 3, stale: 2, empty: 1, healthy: 0,
};

/**
 * Resumo do painel de UM tenant. Isolamento (C8/T-OBS-09): sinal de outro
 * tenant na lista é erro explícito, nunca filtrado em silêncio nem agregado.
 */
export function summarizeTenantHealth(
  tenantId: string,
  signalsList: ConnectionSignals[],
  now: Date,
  thresholds: HealthThresholds = {},
): HealthSummary {
  for (const s of signalsList) {
    if (s.tenantId !== tenantId) {
      throw new Error(`cross-tenant signal in health summary: expected ${tenantId}`);
    }
  }
  const connections = signalsList.map((s) => deriveConnectionHealth(s, now, thresholds));
  const counts: Record<HealthState, number> = {
    healthy: 0, degraded: 0, 'action-required': 0, empty: 0, stale: 0, unknown: 0,
  };
  let worst: HealthState | null = null;
  for (const c of connections) {
    counts[c.state] += 1;
    if (worst === null || SEVERITY[c.state] > SEVERITY[worst]) worst = c.state;
  }
  return { tenantId, total: connections.length, counts, worst, connections };
}
