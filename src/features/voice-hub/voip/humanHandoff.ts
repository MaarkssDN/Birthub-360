/**
 * N40 — Handoff humano durante a ligação (61 Nando, Squad 60).
 *
 * Núcleo puro da transferência quente (warm transfer): o agente de voz pede
 * um humano, o humano recebe o pacote de contexto e aceita ANTES de o
 * chamador ser ponteado, e a transferência só é afirmada com evidência da
 * ponte SIP/WebRTC (B-07 — nunca dizer "transferido" sem prova).
 *
 * Hoje `TRANSFER_CALL` (voice-command-executor) é fail-closed porque não há
 * executor nem contexto; este módulo é a regra que o executor SIP (61) e a
 * tela do atendente (65) consomem. Sem rede/banco/relógio: `now` é injetado.
 */

export type HandoffReason =
  | 'caller-requested-human'
  | 'ai-low-confidence'
  | 'negative-sentiment'
  | 'complex-negotiation'
  | 'compliance'
  | 'technical-failure';

export type HandoffState =
  | 'ringing' // humano selecionado, chamando; chamador ainda com a IA/em espera
  | 'accepted' // humano aceitou e confirmou leitura do contexto
  | 'bridged' // ponte com evidência — só aqui a transferência é afirmável
  | 'completed'
  | 'no-answer'
  | 'declined'
  | 'caller-hangup'
  | 'failed'
  | 'exhausted'; // tentativas acabaram → fallback (callback)

export interface HumanCandidate {
  agentId: string;
  tenantId: string;
  extension: string;
  skills: string[];
  available: boolean;
  activeCalls: number;
  maxConcurrentCalls: number;
  /** epoch ms de quando ficou livre; desempate por espera maior. */
  idleSince: number;
}

export interface HandoffContextInput {
  tenantId: string;
  callId: string;
  leadId?: string;
  dealId?: string;
  reason: HandoffReason;
  intent?: string;
  sentiment?: 'positive' | 'neutral' | 'negative';
  summary?: string;
  /** Trechos recentes da conversa (já transcritos); truncados e redigidos. */
  transcriptExcerpt?: string[];
  requiredSkill?: string;
  recordingConsent: boolean;
  optOut: boolean;
  /** Qualquer outro campo é descartado pelo allowlist (nunca atravessa). */
  [extra: string]: unknown;
}

export interface HandoffContextPacket {
  tenantId: string;
  callId: string;
  leadId: string | null;
  dealId: string | null;
  reason: HandoffReason;
  intent: string | null;
  sentiment: 'positive' | 'neutral' | 'negative' | null;
  summary: string | null;
  transcriptExcerpt: string[];
  requiredSkill: string | null;
  recordingConsent: boolean;
  optOut: boolean;
}

export interface BridgeEvidence {
  /** ID do diálogo SIP / sala WebRTC da ponte — prova, não promessa. */
  sipDialogId: string;
  bridgedAt: number;
}

export interface HandoffAuditEvent {
  at: number;
  handoffId: string;
  callId: string;
  from: HandoffState | 'none';
  to: HandoffState;
  agentId: string | null;
  attempt: number;
}

export interface HumanHandoff {
  handoffId: string;
  packet: HandoffContextPacket;
  state: HandoffState;
  agentId: string | null;
  extension: string | null;
  attempt: number;
  ringDeadline: number | null;
  triedAgentIds: string[];
  bridge: BridgeEvidence | null;
  /** O que fazer quando não há humano: nunca deixar o chamador no vácuo. */
  fallback: 'none' | 'callback-task' | 'return-to-ai';
  audit: HandoffAuditEvent[];
}

export class HandoffError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'HandoffError';
    this.code = code;
  }
}

const SUMMARY_MAX = 600;
const EXCERPT_MAX_LINES = 6;
const EXCERPT_LINE_MAX = 240;

/** Redação mínima de PII em texto livre antes de exibir ao atendente. */
export function redactHandoffText(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[e-mail omitido]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[documento omitido]')
    .replace(/(\+?55[\s-]?)?(\(?\d{2}\)?[\s-]?)?9?\d{4}[\s-]?\d{4}\b/g, '[telefone omitido]');
}

function clean(value: string | undefined, max: number): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return redactHandoffText(trimmed).slice(0, max);
}

/** Pacote allowlist: só campos conhecidos, truncados e redigidos. */
export function buildContextPacket(input: HandoffContextInput): HandoffContextPacket {
  if (!input.tenantId?.trim() || !input.callId?.trim()) {
    throw new HandoffError('HANDOFF_CONTEXT_INCOMPLETE', 'tenantId e callId são obrigatórios.');
  }
  return {
    tenantId: input.tenantId,
    callId: input.callId,
    leadId: input.leadId ?? null,
    dealId: input.dealId ?? null,
    reason: input.reason,
    intent: clean(input.intent, 120),
    sentiment: input.sentiment ?? null,
    summary: clean(input.summary, SUMMARY_MAX),
    transcriptExcerpt: (input.transcriptExcerpt ?? [])
      .slice(-EXCERPT_MAX_LINES)
      .map((line) => clean(line, EXCERPT_LINE_MAX) ?? '')
      .filter(Boolean),
    requiredSkill: input.requiredSkill ?? null,
    recordingConsent: input.recordingConsent === true,
    optOut: input.optOut === true,
  };
}

/**
 * Seleção do humano: mesmo tenant, disponível, com a skill, com capacidade,
 * ainda não tentado nesta ligação. Ordena por menor carga e maior espera.
 */
export function selectHuman(
  packet: HandoffContextPacket,
  candidates: HumanCandidate[],
  excludeAgentIds: string[] = [],
): HumanCandidate | null {
  const eligible = candidates.filter(
    (c) =>
      c.tenantId === packet.tenantId &&
      c.available &&
      c.extension.trim() !== '' &&
      c.activeCalls < c.maxConcurrentCalls &&
      (!packet.requiredSkill || c.skills.includes(packet.requiredSkill)) &&
      !excludeAgentIds.includes(c.agentId),
  );
  eligible.sort(
    (a, b) => a.activeCalls - b.activeCalls || a.idleSince - b.idleSince,
  );
  return eligible[0] ?? null;
}

export interface HandoffOptions {
  ringTimeoutMs?: number;
  maxAttempts?: number;
}

export class HumanHandoffService {
  private byCall = new Map<string, HumanHandoff>();
  private readonly ringTimeoutMs: number;
  private readonly maxAttempts: number;

  constructor(options: HandoffOptions = {}) {
    this.ringTimeoutMs = options.ringTimeoutMs ?? 30_000;
    this.maxAttempts = options.maxAttempts ?? 3;
  }

  /**
   * Pede handoff. Idempotente por ligação: pedido repetido com handoff ativo
   * devolve o mesmo (a IA não dispara duas transferências).
   * Opt-out: só transfere se o próprio chamador pediu humano; nos demais
   * motivos a ligação deve encerrar, não insistir (N42).
   */
  request(
    input: HandoffContextInput,
    candidates: HumanCandidate[],
    now: number,
  ): HumanHandoff {
    const packet = buildContextPacket(input);
    const existing = this.byCall.get(packet.callId);
    if (existing && ['ringing', 'accepted', 'bridged'].includes(existing.state)) {
      if (existing.packet.tenantId !== packet.tenantId) {
        throw new HandoffError('HANDOFF_TENANT_MISMATCH', 'Ligação pertence a outro tenant.');
      }
      return existing;
    }
    if (packet.optOut && packet.reason !== 'caller-requested-human') {
      throw new HandoffError(
        'HANDOFF_OPT_OUT',
        'Chamador em opt-out: encerrar a ligação, não transferir nem insistir.',
      );
    }
    const handoff: HumanHandoff = {
      handoffId: `handoff-${packet.callId}`,
      packet,
      state: 'exhausted',
      agentId: null,
      extension: null,
      attempt: 0,
      ringDeadline: null,
      triedAgentIds: [],
      bridge: null,
      fallback: 'none',
      audit: [],
    };
    this.byCall.set(packet.callId, handoff);
    this.ringNext(handoff, candidates, now);
    return handoff;
  }

  private ringNext(handoff: HumanHandoff, candidates: HumanCandidate[], now: number): void {
    const from = handoff.attempt === 0 ? 'none' : handoff.state;
    if (handoff.attempt >= this.maxAttempts) return this.exhaust(handoff, now, from);
    const next = selectHuman(handoff.packet, candidates, handoff.triedAgentIds);
    if (!next) return this.exhaust(handoff, now, from);
    handoff.attempt += 1;
    handoff.triedAgentIds.push(next.agentId);
    handoff.agentId = next.agentId;
    handoff.extension = next.extension;
    handoff.state = 'ringing';
    handoff.ringDeadline = now + this.ringTimeoutMs;
    handoff.fallback = 'none';
    this.log(handoff, now, from);
  }

  private exhaust(
    handoff: HumanHandoff,
    now: number,
    from: HandoffState | 'none',
  ): void {
    handoff.state = 'exhausted';
    handoff.agentId = null;
    handoff.extension = null;
    handoff.ringDeadline = null;
    // Quem pediu humano não volta para a IA contra a vontade: vira callback.
    handoff.fallback =
      handoff.packet.reason === 'caller-requested-human' || handoff.packet.optOut
        ? 'callback-task'
        : 'return-to-ai';
    this.log(handoff, now, from);
  }

  private log(handoff: HumanHandoff, now: number, from: HandoffState | 'none'): void {
    handoff.audit.push({
      at: now,
      handoffId: handoff.handoffId,
      callId: handoff.packet.callId,
      from,
      to: handoff.state,
      agentId: handoff.agentId,
      attempt: handoff.attempt,
    });
  }

  private mustGet(callId: string, tenantId: string): HumanHandoff {
    const handoff = this.byCall.get(callId);
    if (!handoff) throw new HandoffError('HANDOFF_NOT_FOUND', 'Handoff não encontrado.');
    if (handoff.packet.tenantId !== tenantId) {
      throw new HandoffError('HANDOFF_TENANT_MISMATCH', 'Handoff pertence a outro tenant.');
    }
    return handoff;
  }

  /** Humano aceita e confirma que leu o contexto (warm: antes da ponte). */
  accept(callId: string, tenantId: string, agentId: string, now: number): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (handoff.state !== 'ringing' || handoff.agentId !== agentId) {
      throw new HandoffError('HANDOFF_NOT_RINGING', 'Aceite fora da chamada ao humano.');
    }
    if (handoff.ringDeadline !== null && now > handoff.ringDeadline) {
      throw new HandoffError('HANDOFF_RING_EXPIRED', 'Tempo de toque esgotado; tentar o próximo.');
    }
    handoff.state = 'accepted';
    handoff.ringDeadline = null;
    this.log(handoff, now, 'ringing');
    return handoff;
  }

  /**
   * Ponte executada pelo provedor SIP/WebRTC. Sem evidência, não ponteia e
   * ninguém pode afirmar ao chamador que foi transferido (B-07).
   */
  markBridged(
    callId: string,
    tenantId: string,
    evidence: BridgeEvidence,
    now: number,
  ): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (handoff.state !== 'accepted') {
      throw new HandoffError('HANDOFF_NOT_ACCEPTED', 'Ponte exige aceite prévio do humano.');
    }
    if (!evidence?.sipDialogId?.trim() || !Number.isFinite(evidence.bridgedAt)) {
      throw new HandoffError(
        'HANDOFF_BRIDGE_EVIDENCE_REQUIRED',
        'Transferência sem evidência da ponte não é afirmável (B-07).',
      );
    }
    handoff.state = 'bridged';
    handoff.bridge = evidence;
    this.log(handoff, now, 'accepted');
    return handoff;
  }

  /** Recusa/sem resposta/falha: tenta o próximo humano ou cai no fallback. */
  failAttempt(
    callId: string,
    tenantId: string,
    outcome: 'declined' | 'no-answer' | 'failed',
    candidates: HumanCandidate[],
    now: number,
  ): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (handoff.state !== 'ringing' && handoff.state !== 'accepted') {
      throw new HandoffError('HANDOFF_NOT_ACTIVE', 'Sem tentativa ativa para encerrar.');
    }
    handoff.state = outcome;
    handoff.ringDeadline = null;
    this.log(handoff, now, 'ringing');
    this.ringNext(handoff, candidates, now);
    return handoff;
  }

  /** Varredura de timeout de toque (chamada pelo worker/bridge). */
  tick(callId: string, tenantId: string, candidates: HumanCandidate[], now: number): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (handoff.state === 'ringing' && handoff.ringDeadline !== null && now > handoff.ringDeadline) {
      return this.failAttempt(callId, tenantId, 'no-answer', candidates, now);
    }
    return handoff;
  }

  callerHangup(callId: string, tenantId: string, now: number): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (['completed', 'exhausted', 'caller-hangup'].includes(handoff.state)) return handoff;
    const from = handoff.state;
    handoff.state = 'caller-hangup';
    handoff.ringDeadline = null;
    handoff.fallback = 'callback-task';
    this.log(handoff, now, from);
    return handoff;
  }

  complete(callId: string, tenantId: string, now: number): HumanHandoff {
    const handoff = this.mustGet(callId, tenantId);
    if (handoff.state !== 'bridged') {
      throw new HandoffError('HANDOFF_NOT_BRIDGED', 'Só conclui handoff ponteado.');
    }
    handoff.state = 'completed';
    this.log(handoff, now, 'bridged');
    return handoff;
  }

  /** Verdade operacional: só é "transferido" com ponte evidenciada. */
  isTransferred(callId: string, tenantId: string): boolean {
    const handoff = this.mustGet(callId, tenantId);
    return (handoff.state === 'bridged' || handoff.state === 'completed') && handoff.bridge !== null;
  }
}
