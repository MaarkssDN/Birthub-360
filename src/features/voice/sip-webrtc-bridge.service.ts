import { AuditService, type AuditAction } from '../../lib/audit/audit.service.js';
import { randomUUID } from 'node:crypto';
import { type AuditAction, AuditService } from '../../lib/audit/audit.service.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { assertLeadInTenant } from '../../lib/tenantFkGuard.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { redactResidualPii } from '../../shared/security/piiRedaction.js';
import {
  type CallOutcomeState,
  callMarker,
  callResultedInConversation,
  classifyCallOutcome,
} from '../integrations/birth-voice/birthVoice.helpers.js';
import { AudioStreamBridge } from './audio-stream-bridge.js';
import type {
  AudioCodec,
  AudioPacket,
  BargeInEvent,
  BridgeCallResult,
  BridgeHandshakeRequest,
  BridgeHandshakeResponse,
  BridgeSessionState,
  SIPConnectionInfo,
  VoiceCommandExecutionResult,
  VoiceCommandRequest,
  WebRTCSessionInfo,
} from './types.js';
import { voiceCommandExecutorService } from './voice-command-executor.service.js';

export const MANDATORY_VOICE_AI_DISCLOSURE =
  'Esta ligação é realizada com auxílio de inteligência artificial e poderá ser gravada para fins de atendimento e segurança. Diga "opt-out" a qualquer momento para revogar o consentimento.';

export interface ActiveBridgeSession {
  sessionId: string;
  state: BridgeSessionState;
  sipInfo: SIPConnectionInfo;
  webrtcInfo: WebRTCSessionInfo;
  audioCodec: AudioCodec;
  sampleRate: number;
  channels: number;
  audioBridge: AudioStreamBridge;
  commandsExecuted: VoiceCommandExecutionResult[];
  transcriptionParts: string[];
  startedAt: Date;
  lastActivityAt: Date;
}

/**
 * SipWebRtcBridgeService
 *
 * Orchestrates the bidirectional bridge between SIP/3CX telephony sessions
 * and LiveKit / WebRTC AI Voice Orchestration.
 * Ensures zero false voice commands (eliminates B-07) and real call outcome persistence.
 */
const DEFAULT_SESSION_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const MAX_TRANSCRIPTION_PARTS = 2_000;
const MAX_TRANSCRIPTION_PART_CHARS = 2_000;

export class SipWebRtcBridgeService {
  private activeSessions = new Map<string, ActiveBridgeSession>();
  private readonly sessionIdleTimeoutMs: number;
  private readonly pruneIntervalMs: number;
  private pruneTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options?: { sessionIdleTimeoutMs?: number; pruneIntervalMs?: number }) {
    const value = options?.sessionIdleTimeoutMs;
    this.sessionIdleTimeoutMs =
      value && Number.isFinite(value) && value > 0 && value <= 24 * 60 * 60 * 1000
        ? value
        : DEFAULT_SESSION_IDLE_TIMEOUT_MS;
    const interval = options?.pruneIntervalMs;
    this.pruneIntervalMs =
      interval && Number.isFinite(interval) && interval > 0 && interval <= 60_000
        ? interval
        : Math.min(60_000, Math.max(1_000, Math.floor(this.sessionIdleTimeoutMs / 2)));
  }

  /**
   * Varredura periódica: sem timer, sessão expirada só era podada na
   * próxima operação do bridge — serviço ocioso segurava sessão morta
   * (e a Activity/auditoria dela) por tempo indeterminado. Timer com
   * unref não segura o processo; para sozinho quando não há sessões.
   */
  private ensurePruneTimer(): void {
    if (this.pruneTimer || this.activeSessions.size === 0) return;
    this.pruneTimer = setInterval(() => {
      this.pruneExpiredSessions();
      if (this.activeSessions.size === 0) this.stopPruneTimer();
    }, this.pruneIntervalMs);
    this.pruneTimer.unref?.();
  }

  private stopPruneTimer(): void {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
  }

  /**
   * Expira sessões ociosas além do timeout sem apagar a evidência:
   * reivindica cada sessão de forma síncrona (sem duplicar Activity) e
   * finaliza pelo mesmo caminho do terminateSession, com motivo
   * 'idle_timeout' — sessão conectada abandonada persiste Activity/
   * auditoria honestas em vez de sumir em silêncio.
   */
  private pruneExpiredSessions(now = Date.now()): void {
    for (const [id, session] of this.activeSessions) {
      if (now - session.lastActivityAt.getTime() > this.sessionIdleTimeoutMs) {
        this.activeSessions.delete(id);
        void this.finalizeSession(session, 'idle_timeout').catch((err: any) => {
          logger.warn(
            { err, sessionId: id },
            '[SipWebRtcBridge] Falha ao finalizar sessão expirada por ociosidade',
          );
        });
      }
    }
  }

  private requireActiveSession(sessionId: string): ActiveBridgeSession {
    this.pruneExpiredSessions();
    const session = this.activeSessions.get(sessionId);
    if (!session) {
      throw new AppError(`Sessão de voz ${sessionId} não encontrada no bridge.`, 404);
    }
    return session;
  }

  /**
   * Áudio, transcrição e comando de negócio exigem conexão comprovada:
   * sessão em 'handshaking' (sem token/serverUrl reais) não transmite,
   * não transcreve e não executa comando como se a chamada existisse.
   */
  private requireConnectedSession(sessionId: string): ActiveBridgeSession {
    const session = this.requireActiveSession(sessionId);
    if (
      session.state !== 'connected' &&
      session.state !== 'streaming' &&
      session.state !== 'interrupted'
    ) {
      throw new AppError(
        `Sessão de voz ${sessionId} sem conexão comprovada (estado '${session.state}').`,
        409,
      );
    }
    return session;
  }

  /**
   * Performs handshake between active 3CX/SIP call and LiveKit WebRTC session.
   */
  async handshake(request: BridgeHandshakeRequest): Promise<BridgeHandshakeResponse> {
    const { sessionId, sipInfo, webrtcInfo } = request;

    if (
      !sessionId?.trim() ||
      sessionId.trim().length > 200 ||
      !sipInfo.callId?.trim() ||
      !sipInfo.organizationId?.trim() ||
      !sipInfo.extension?.trim() ||
      !sipInfo.pbxUrl?.trim() ||
      !sipInfo.destinationNumber?.trim() ||
      [sipInfo.callId, sipInfo.organizationId, sipInfo.extension, sipInfo.pbxUrl, sipInfo.destinationNumber].some((v) => v.trim().length > 500)
    ) {
      throw new AppError('Dados de chamada SIP/3CX incompletos para handshake.', 400);
    }

    this.pruneExpiredSessions();
    // Nunca sobrescrever sessão ativa: mesmo sessionId de outro tenant/chamada
    // é conflito, não substituição silenciosa.
    if (this.activeSessions.has(sessionId)) {
      throw new AppError(`Sessão de voz ${sessionId} já ativa no bridge.`, 409);
    }

    // Sala/participante só existem se o provedor WebRTC os declarar:
    // nome derivado localmente não é evidência de sala real.
    const roomName = webrtcInfo?.roomName || '';
    const participantId = webrtcInfo?.participantId || '';
    // Sem token/serverUrl reais não há conexão comprovada: nada é fabricado
    // e o estado verdadeiro é 'handshaking', não 'connected'.
    const token = webrtcInfo?.token || '';
    const serverUrl = webrtcInfo?.serverUrl || '';
    const state: BridgeSessionState = token && serverUrl ? 'connected' : 'handshaking';
    // Parâmetros de áudio declarados são validados, não ecoados como
    // negociados: codec fora da allowlist, sampleRate não suportado ou
    // channels inválido não criam sessão com estado fabricado.
    const audioCodec: AudioCodec = request.audioCodec ?? 'opus';
    if (!['opus', 'pcmu', 'pcma', 'g711', 'pcm16'].includes(audioCodec)) {
      throw new AppError(`Codec de áudio não suportado: ${String(audioCodec)}.`, 400);
    }
    const sampleRate = request.sampleRate ?? 48000;
    if (![8000, 16000, 24000, 44100, 48000].includes(sampleRate)) {
      throw new AppError(`Sample rate não suportado: ${String(sampleRate)}.`, 400);
    }
    const channels = request.channels ?? 1;
    if (channels !== 1 && channels !== 2) {
      throw new AppError(`Channels inválido: ${String(channels)}.`, 400);
    }
    // organizationId/leadId vêm do chamador e o encerramento grava
    // Activity/VoiceCallLog com FK simples leadId: lead de outra organização
    // é rejeitado no handshake, antes de qualquer sessão/escrita.
    if (sipInfo.leadId) {
      await assertLeadInTenant(sipInfo.organizationId, sipInfo.leadId);
    const roomName = webrtcInfo?.roomName || `livekit-room-${sipInfo.callId}`;
    const participantId = webrtcInfo?.participantId || `sip-agent-${sipInfo.extension}`;
    const token = webrtcInfo?.token || `livekit-jwt-${randomUUID().slice(0, 12)}`;
    const audioCodec: AudioCodec = request.audioCodec || 'opus';
    const sampleRate = request.sampleRate || 48000;
    const channels = request.channels || 1;

    logger.info(
      {
        sessionId,
        callId: sipInfo.callId,
        organizationId: sipInfo.organizationId,
        roomName,
        participantId,
      },
      '[SipWebRtcBridge] Handshake estabelecido com sucesso',
    );

    const audioBridge = new AudioStreamBridge(sessionId);

    // Register barge-in listener
    audioBridge.on('barge_in', (evt: BargeInEvent) => {
      const session = this.activeSessions.get(sessionId);
      if (session && (session.state === 'connected' || session.state === 'streaming')) {
        session.state = 'interrupted';
        logger.info(
          { sessionId, triggerEnergy: evt.triggerEnergy },
          '[SipWebRtcBridge] Barge-In detectado: áudio do assistente interrompido',
        );
      }
    });

    const activeSession: ActiveBridgeSession = {
      sessionId,
      state,
      sipInfo,
      webrtcInfo: {
        roomName,
        token,
        participantId,
        serverUrl,
      },
      audioCodec,
      sampleRate,
      channels,
      audioBridge,
      commandsExecuted: [],
      transcriptionParts: [],
      startedAt: new Date(),
      lastActivityAt: new Date(),
    };

    this.activeSessions.set(sessionId, activeSession);
    this.ensurePruneTimer();

    return {
      // Sucesso e connectedAt só com conexão comprovada: em 'handshaking'
      // declarar success/connectedAt seria estado fabricado no contrato.
      success: state === 'connected',
      sessionId,
      state,
      sipCallId: sipInfo.callId,
      webrtcRoomName: roomName,
      webrtcToken: token,
      participantId,
      audioCodec,
      sampleRate,
      channels,
      connectedAt: state === 'connected' ? activeSession.startedAt : null,
    };
  }

  /**
   * Pushes inbound audio frame from SIP/3CX lead into the WebRTC stream.
   */
  async handleInboundAudio(sessionId: string, packet: AudioPacket): Promise<void> {
    const session = this.requireConnectedSession(sessionId);
    // Pacote de outra sessão é descartado pela bridge: não promove estado
    // nem renova a atividade (keep-alive) desta sessão.
    if (packet.sessionId !== sessionId) return;
    // Pacote inválido não é áudio: direction errada, duração não positiva
    // ou payload vazio não promovem a sessão a 'streaming' nem renovam
    // atividade — seria tráfego fabricado no contrato.
    const payloadSize =
      typeof packet.payload === 'string' ? packet.payload.length : packet.payload?.byteLength;
    if (
      packet.direction !== 'inbound_lead' ||
      !Number.isFinite(packet.durationMs) ||
      packet.durationMs <= 0 ||
      (!payloadSize || payloadSize > 1_048_576)
    ) {
      return;
    }
    session.lastActivityAt = new Date();
    session.state = 'streaming';
    session.audioBridge.pushInboundPacket(packet);
  }

  /**
   * Pushes outbound TTS audio frame from WebRTC / AI into SIP/3CX caller stream.
   */
  async handleOutboundAudio(sessionId: string, packet: AudioPacket): Promise<boolean> {
    const session = this.requireConnectedSession(sessionId);
    // Mesmo contrato do inbound: pacote inválido não é áudio do agente.
    const payloadSize =
      typeof packet.payload === 'string' ? packet.payload.length : packet.payload?.byteLength;
    if (
      packet.direction !== 'outbound_agent' ||
      !Number.isFinite(packet.durationMs) ||
      packet.durationMs <= 0 ||
      (!payloadSize || payloadSize > 1_048_576)
    ) {
      return false;
    }
    const pushed = session.audioBridge.pushOutboundPacket(packet);
    // Pacote recusado (outra sessão ou fila cheia) não vira 'streaming'
    // nem renova a atividade da sessão.
    if (pushed) {
      session.lastActivityAt = new Date();
      session.state = 'streaming';
    }
    return pushed;
  }

  /**
   * Appends live transcription chunk to session summary.
   */
  appendTranscription(sessionId: string, speaker: 'agent' | 'lead', text: string): void {
    this.pruneExpiredSessions();
    const session = this.activeSessions.get(sessionId);
    if (
      session &&
      (session.state === 'connected' ||
        session.state === 'streaming' ||
        session.state === 'interrupted') &&
      text.trim() &&
      session.transcriptionParts.length < MAX_TRANSCRIPTION_PARTS
    ) {
      session.lastActivityAt = new Date();
      session.transcriptionParts.push(
        `${speaker === 'agent' ? 'IA' : 'Lead'}: ${text.trim().slice(0, MAX_TRANSCRIPTION_PART_CHARS)}`,
      );
    }
  }

  /**
   * Executes a verified voice command emitted during the call (B-07 elimination).
   */
  async executeVoiceCommand(
    sessionId: string,
    command: Omit<VoiceCommandRequest, 'sessionId' | 'organizationId' | 'leadId'>,
  ): Promise<VoiceCommandExecutionResult> {
    const session = this.requireConnectedSession(sessionId);
    session.lastActivityAt = new Date();

    const fullCommand: VoiceCommandRequest = {
      ...command,
      sessionId,
      organizationId: session.sipInfo.organizationId,
      leadId: session.sipInfo.leadId,
    };

    // Idempotência na sessão: reentrega do mesmo command.id não reexecuta.
    const prior = session.commandsExecuted.find((c) => c.commandId === command.id);
    if (prior) return prior;

    const result = await voiceCommandExecutorService.executeCommand(fullCommand);
    session.commandsExecuted.push(result);

    if (command.type === 'HANGUP' && result.executed) {
      try {
        await this.terminateSession(sessionId, 'hangup_requested', 'completed');
        return { ...result, verified: true, message: 'Chamada encerrada.' };
      } catch (err) {
        return {
          ...result,
          executed: false,
          verified: false,
          message: 'Falha ao encerrar a chamada no bridge.',
          error: err instanceof Error ? err.message : 'HANGUP_TERMINATE_FAILED',
        };
      }
    }

    return result;
  }

  /**
   * Terminates the bridge session, persists real call Activity and logs audit record.
   */
  async terminateSession(
    sessionId: string,
    reason: string = 'normal_clearing',
    outcomeOverride?: CallOutcomeState,
  ): Promise<BridgeCallResult> {
    const session = sessionId && sessionId.trim().length <= 200 ? this.activeSessions.get(sessionId.trim()) : undefined;
    if (!session) {
      throw new AppError('Sessão já encerrada ou inexistente.', 404);
    }
    // Reivindica a sessão de forma síncrona, antes de qualquer await:
    // encerramentos concorrentes não duplicam Activity/auditoria.
    this.activeSessions.delete(sessionId.trim());
    if (this.activeSessions.size === 0) this.stopPruneTimer();
    return this.finalizeSession(session, reason?.trim().slice(0, 200) || 'normal_clearing', outcomeOverride);
  }

  /**
   * Finaliza uma sessão já reivindicada (fora do mapa ativo): persiste
   * Activity/auditoria com a verdade do estado e limpa a bridge de áudio.
   * Usado pelo encerramento explícito e pela expiração ociosa.
   */
  private async finalizeSession(
    session: ActiveBridgeSession,
    reason: string,
    outcomeOverride?: CallOutcomeState,
  ): Promise<BridgeCallResult> {
    const sessionId = session.sessionId;
    // Captura a verdade da conexão antes de sobrescrever o estado:
    // 'handshaking' nunca conectou — não houve chamada nem conversa.
    const wasConnected = session.state !== 'handshaking';
    session.state = 'terminating';

    const endedAt = new Date();
    const sessionAgeSeconds = Math.max(
      0,
      Math.round((endedAt.getTime() - session.startedAt.getTime()) / 1000),
    );
    // Duração de chamada só existe com conexão comprovada; idade da sessão
    // em handshaking não é duração de conversa.
    const durationSeconds = wasConnected ? Math.max(1, sessionAgeSeconds) : 0;
    const audioStats = session.audioBridge.getStats();
    const rawTranscription = session.transcriptionParts.join('\n');
    const sanitizedTranscription = rawTranscription
      ? redactResidualPii(rawTranscription).redactedText
      : '';

    // Sem conexão comprovada nenhum sinal declara desfecho de chamada:
    // nem o motivo/override do chamador nem a heurística de duração
    // (sessão handshaking antiga classificaria 'completed'). O desfecho
    // honesto da tentativa é 'failed', sem conversa.
    const determinedOutcome: CallOutcomeState = !wasConnected
      ? 'failed'
      : (['completed','voicemail','no-answer','busy','invalid-number','failed','cancelled','timeout','unknown'].includes(outcomeOverride as string) ? outcomeOverride : undefined) ||
        classifyCallOutcome({
          providerOutcome: reason,
          machineDetected: false,
          durationSeconds,
          text: sanitizedTranscription,
        });

    const hadConversation = callResultedInConversation(determinedOutcome);
    const marker = callMarker(session.sipInfo.callId);

    // Persist Activity if leadId exists
    if (session.sipInfo.leadId) {
      try {
        const obsParts = [
          wasConnected
            ? `Chamada de Voz via Bridge WebRTC/LiveKit <-> 3CX.`
            : `Tentativa de chamada de voz via Bridge WebRTC/LiveKit <-> 3CX sem conexão comprovada (handshaking): nenhuma conversa ocorreu.`,
          `Ramal: ${session.sipInfo.extension} | Destino: ${session.sipInfo.destinationNumber}`,
          wasConnected
            ? `Duração: ${durationSeconds}s | Motivo: ${reason}`
            : `Duração da chamada: 0s (${sessionAgeSeconds}s em handshaking) | Motivo: ${reason}`,
          `Resultado: ${determinedOutcome}`,
          session.commandsExecuted.length > 0
            ? `Comandos executados:\n${session.commandsExecuted.map((c) => `- [${c.type}] ${c.message}`).join('\n')}`
            : null,
          sanitizedTranscription
            ? `\n--- Transcrição (LGPD Sanitizada) ---\n${sanitizedTranscription}`
            : null,
          marker,
        ]
          .filter(Boolean)
          .join('\n');

        await prisma.activity.create({
          data: {
            organizationId: session.sipInfo.organizationId,
            leadId: session.sipInfo.leadId,
            type: 'Ligacao' as never,
            status: (hadConversation ? 'Concluida' : 'Cancelada') as never,
            owner: `SDR IA (3CX Ramal ${session.sipInfo.extension})`,
            date: session.startedAt,
            observations: obsParts,
          },
        });
      } catch (err: any) {
        logger.warn(
          { err, sessionId, leadId: session.sipInfo.leadId },
          '[SipWebRtcBridge] Falha ao persistir Activity de chamada no banco',
        );
      }
    }

    try {
      await AuditService.log({
        action: 'AGENT_EXECUTED' as AuditAction,
        entity: 'VoiceBridgeSession',
        entityId: sessionId,
        organizationId: session.sipInfo.organizationId,
        afterState: {
          sessionId,
          callId: session.sipInfo.callId,
          connected: wasConnected,
          outcome: determinedOutcome,
          durationSeconds,
          bargeInCount: audioStats.bargeInCount,
          commandsCount: session.commandsExecuted.length,
          audioRetentionDays: 90, // Política de retenção LGPD (Art. 16)
          transcriptionLength: sanitizedTranscription.length,
        },
      });
    } catch (err: any) {
      logger.warn(
        { err, sessionId },
        '[SipWebRtcBridge] Falha ao registrar auditoria de encerramento',
      );
    }

    session.audioBridge.clear();

    logger.info(
      {
        sessionId,
        callId: session.sipInfo.callId,
        outcome: determinedOutcome,
        durationSeconds,
        bargeInCount: audioStats.bargeInCount,
      },
      '[SipWebRtcBridge] Sessão finalizada com sucesso',
    );

    return {
      sessionId,
      sipCallId: session.sipInfo.callId,
      organizationId: session.sipInfo.organizationId,
      leadId: session.sipInfo.leadId,
      state: wasConnected ? 'completed' : 'failed',
      outcome: determinedOutcome,
      durationSeconds,
      transcriptionSummary: sanitizedTranscription || null,
      commandsExecuted: session.commandsExecuted,
      bargeInCount: audioStats.bargeInCount,
      startedAt: session.startedAt,
      endedAt,
    };
  }

  getSession(sessionId: string): ActiveBridgeSession | undefined {
    this.pruneExpiredSessions();
    return this.activeSessions.get(sessionId);
  }

  getActiveSessionsCount(): number {
    this.pruneExpiredSessions();
    return this.activeSessions.size;
  }
}

export const sipWebRtcBridgeService = new SipWebRtcBridgeService();
