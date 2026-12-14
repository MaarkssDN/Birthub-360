/**
 * Contrato executável — Voz Onda 2 (Aurora 60, item 06/15).
 *
 * Pipeline do piloto: Silero VAD -> faster-whisper local -> LiveKit
 * somente voz no navegador. Sem SIP/PSTN, sem provedor pago, sem dado
 * real. Este módulo é puro e determinístico: não abre rede, não carrega
 * modelo e não lê segredo. Ele é a guarda testável da spec em
 * docs/architecture/VOZ-ONDA2-SPEC-EXECUTAVEL.md; a integração com os
 * componentes dos PRs #879/#821/#889 deve passar por estas validações
 * antes de qualquer sessão ser admitida.
 */

export const VOICE_ONDA2_PIPELINE = ['vad', 'stt', 'livekit-browser'] as const;
export type VoiceOnda2Stage = (typeof VOICE_ONDA2_PIPELINE)[number];

export interface VoiceOnda2Config {
  /** Default-off: o piloto só liga por decisão explícita. */
  enabled: boolean;
  /** Kill-switch tem precedência sobre `enabled`. */
  killSwitch: boolean;
  vadProvider: string;
  sttProvider: string;
  /** Único transporte admitido: voz no navegador via LiveKit/WebRTC. */
  transport: string;
  livekitUrl: string;
  sttUrl: string;
  /** Backpressure: teto de segmentos aguardando STT por sessão. */
  maxQueuedSegments: number;
  vadTimeoutMs: number;
  sttTimeoutMs: number;
  livekitTimeoutMs: number;
}

export const VOICE_ONDA2_DEFAULTS: VoiceOnda2Config = {
  enabled: false,
  killSwitch: false,
  vadProvider: 'silero',
  sttProvider: 'faster-whisper-local',
  transport: 'browser-webrtc-livekit',
  livekitUrl: 'ws://127.0.0.1:7880',
  sttUrl: 'http://127.0.0.1:8001',
  maxQueuedSegments: 8,
  vadTimeoutMs: 1_000,
  sttTimeoutMs: 3_000,
  livekitTimeoutMs: 1_000,
};

/** Transportes proibidos nesta onda — telefonia fica fora, sem exceção. */
const FORBIDDEN_TRANSPORT_TOKENS = [
  'sip',
  'pstn',
  '3cx',
  'twilio',
  'telephony',
  'telefonia',
  'phone',
  'discador',
  'dialer',
] as const;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export interface VoiceOnda2Validation {
  ok: boolean;
  /** Piloto efetivamente ligado: enabled && !killSwitch && ok. */
  effectiveEnabled: boolean;
  errors: string[];
  config: VoiceOnda2Config;
}

function validateLoopbackUrl(
  field: 'livekitUrl' | 'sttUrl',
  value: string,
  protocols: readonly string[],
  errors: string[],
): void {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    errors.push(`${field}: URL inválida`);
    return;
  }
  if (!protocols.includes(url.protocol)) {
    errors.push(`${field}: protocolo ${url.protocol} não admitido`);
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    errors.push(`${field}: piloto é loopback-only (host ${url.hostname} recusado)`);
  }
  if (url.username || url.password) {
    errors.push(`${field}: credencial embutida na URL é proibida`);
  }
}

export function validateVoiceOnda2Config(
  input: Partial<VoiceOnda2Config> = {},
): VoiceOnda2Validation {
  const config: VoiceOnda2Config = { ...VOICE_ONDA2_DEFAULTS, ...input };
  const errors: string[] = [];

  if (config.vadProvider !== 'silero') {
    errors.push(`vadProvider: esperado "silero", recebido "${config.vadProvider}"`);
  }
  if (config.sttProvider !== 'faster-whisper-local') {
    errors.push(
      `sttProvider: esperado "faster-whisper-local", recebido "${config.sttProvider}"`,
    );
  }

  const transport = config.transport.toLowerCase();
  const forbidden = FORBIDDEN_TRANSPORT_TOKENS.find((token) => transport.includes(token));
  if (forbidden) {
    errors.push(
      `transport: "${config.transport}" contém "${forbidden}" — SIP/PSTN/telefonia proibidos na Onda 2`,
    );
  } else if (transport !== 'browser-webrtc-livekit') {
    errors.push(
      `transport: esperado "browser-webrtc-livekit", recebido "${config.transport}"`,
    );
  }

  validateLoopbackUrl('livekitUrl', config.livekitUrl, ['ws:', 'wss:'], errors);
  validateLoopbackUrl('sttUrl', config.sttUrl, ['http:', 'https:'], errors);

  if (
    !Number.isInteger(config.maxQueuedSegments) ||
    config.maxQueuedSegments < 1 ||
    config.maxQueuedSegments > 64
  ) {
    errors.push('maxQueuedSegments: inteiro entre 1 e 64');
  }
  for (const field of ['vadTimeoutMs', 'sttTimeoutMs', 'livekitTimeoutMs'] as const) {
    if (!Number.isFinite(config[field]) || config[field] <= 0) {
      errors.push(`${field}: deve ser positivo`);
    }
  }
  const totalTimeoutMs =
    config.vadTimeoutMs + config.sttTimeoutMs + config.livekitTimeoutMs;
  if (totalTimeoutMs > 5_000) {
    errors.push(`timeouts: soma ${totalTimeoutMs}ms acima do teto do piloto (5000ms)`);
  }

  const ok = errors.length === 0;
  return {
    ok,
    effectiveEnabled: ok && config.enabled && !config.killSwitch,
    errors,
    config,
  };
}

/** A ordem do pipeline é contrato, não preferência. */
export function validateVoiceOnda2Pipeline(stages: readonly string[]): string[] {
  const expected: readonly string[] = VOICE_ONDA2_PIPELINE;
  const same =
    stages.length === expected.length &&
    stages.every((stage, index) => stage === expected[index]);
  return same
    ? []
    : [`pipeline: esperado ${expected.join(' -> ')}, recebido ${stages.join(' -> ')}`];
}

export interface VoiceOnda2Segment {
  organizationId: string;
  sessionId: string;
  /** Piloto só admite dado sintético; dado real exige outra decisão. */
  dataClassification: string;
  /** Opt-in explícito do participante da sessão no navegador. */
  optIn: boolean;
  sampleRateHz: number;
  channels: number;
  durationMs: number;
}

export function validateVoiceOnda2Segment(segment: VoiceOnda2Segment): string[] {
  const errors: string[] = [];
  if (!segment.organizationId.trim()) errors.push('organizationId: obrigatório (tenancy)');
  if (!segment.sessionId.trim()) errors.push('sessionId: obrigatório');
  if (segment.dataClassification !== 'synthetic') {
    errors.push('dataClassification: piloto admite apenas "synthetic"');
  }
  if (!segment.optIn) errors.push('optIn: sessão sem opt-in explícito é recusada');
  if (segment.sampleRateHz !== 16_000) {
    errors.push('sampleRateHz: contrato do piloto é 16000 (VAD/STT locais)');
  }
  if (segment.channels !== 1) errors.push('channels: contrato do piloto é mono (1)');
  if (!(segment.durationMs > 0) || segment.durationMs > 30_000) {
    errors.push('durationMs: entre 1 e 30000 por segmento');
  }
  return errors;
}

export type VoiceOnda2Admission =
  | { admitted: true }
  | { admitted: false; reason: 'kill-switch' | 'disabled' | 'backpressure' | 'invalid' };

/**
 * Admissão determinística de segmento: kill-switch e default-off vencem
 * qualquer fila; fila cheia recusa (backpressure) em vez de acumular
 * áudio em memória.
 */
export function admitVoiceOnda2Segment(
  validation: VoiceOnda2Validation,
  segment: VoiceOnda2Segment,
  queuedSegments: number,
): VoiceOnda2Admission {
  if (validation.config.killSwitch) return { admitted: false, reason: 'kill-switch' };
  if (!validation.effectiveEnabled) return { admitted: false, reason: 'disabled' };
  if (validateVoiceOnda2Segment(segment).length > 0) {
    return { admitted: false, reason: 'invalid' };
  }
  if (queuedSegments >= validation.config.maxQueuedSegments) {
    return { admitted: false, reason: 'backpressure' };
  }
  return { admitted: true };
}

export interface VoiceOnda2TelemetryInput {
  sessionId: string;
  stage: VoiceOnda2Stage;
  status: 'ok' | 'timeout' | 'error' | 'rejected';
  durationMs: number;
  queuedSegments: number;
  /** Campos sensíveis podem vir no objeto de origem; nunca saem daqui. */
  transcript?: string;
  audioBase64?: string;
  [key: string]: unknown;
}

/**
 * Observabilidade sem vazar conteúdo: o evento emitido carrega só
 * metadado operacional. Transcrição, áudio e qualquer campo extra do
 * objeto de origem são descartados por construção (allowlist).
 */
export function buildVoiceOnda2TelemetryEvent(input: VoiceOnda2TelemetryInput) {
  return {
    event: 'voice.onda2.stage',
    sessionId: input.sessionId,
    stage: input.stage,
    status: input.status,
    durationMs: input.durationMs,
    queuedSegments: input.queuedSegments,
  } as const;
}
