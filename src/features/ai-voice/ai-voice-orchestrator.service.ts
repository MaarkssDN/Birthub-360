import { randomUUID } from 'node:crypto';
import { logger } from '../../lib/logger.js';
import type {
  OutboundCallResult,
  VoiceAgentType,
} from '../integrations/birth-voice/birthVoice.service.js';
import { sipWebRtcBridgeService } from '../voice/sip-webrtc-bridge.service.js';
import type { VoiceCommandExecutionResult, VoiceCommandRequest } from '../voice/types.js';
import { flowiseRouterService } from './flowise-router.service.js';
import {
  type DetectionOptions,
  type ObjectionDetectionResult,
  objectionDetectionService,
  type StreamingTranscriptionChunk,
} from './objectionDetection.service.js';
import { webRTCChannelService } from './webrtc-channel.service.js';

/**
 * AiVoiceOrchestratorService
 *
 * Connects the real-time AI intelligence engine (WebRTC + Flowise)
 * with the underlying SIP/3CX telephony bridge and voice command executor.
 */
export class AiVoiceOrchestratorService {
  /**
   * Initializes a new AI voice session connected to SIP telephony and LiveKit.
   */
  async initializeCallSession(
    organizationId: string,
    leadId: string,
    targetNumber: string,
    agentType: VoiceAgentType,
    sipOptions?: {
      callId?: string;
      extension?: string;
      pbxUrl?: string;
    },
  ): Promise<OutboundCallResult> {
    if (!organizationId || !leadId || !targetNumber) {
      throw new Error('organizationId, leadId e targetNumber são obrigatórios.');
    }
    // callSid é identidade do provedor: sem callId/ramal/PBX reais não há
    // chamada — id determinístico por lead colidia entre chamadas e
    // fabricava evidência. sessionId interno é gerado único por tentativa.
    const callSid = sipOptions?.callId?.trim();
    const extension = sipOptions?.extension?.trim();
    const pbxUrl = sipOptions?.pbxUrl?.trim();
    if (!callSid || !extension || !pbxUrl) {
      throw new Error(
        'callId, extension e pbxUrl reais (SIP/3CX) são obrigatórios para iniciar chamada de voz.',
      );
    }
    const sessionId = `livekit-sess-${randomUUID()}`;

    logger.info(
      { organizationId, leadId, targetNumber, agentType, sessionId },
      'Initializing Real-time AI Voice session with SIP WebRTC Bridge...',
    );

    // 1. Establish WebRTC + SIP channel bridge
    const handshake = await webRTCChannelService.connectSession(sessionId, targetNumber, {
      callId: callSid,
      extension,
      pbxUrl,
      organizationId,
      leadId,
    });

    // Sem conexão comprovada não há chamada em andamento: desfaz a sessão e
    // falha de forma observável em vez de declarar 'in-progress' fabricado.
    if (handshake.state !== 'connected' && handshake.state !== 'streaming') {
      await webRTCChannelService.disconnectSession(sessionId, 'handshake_incomplete');
      throw new Error(
        `Chamada não estabelecida: handshake SIP/WebRTC em estado '${handshake.state}'.`,
      );
    }

    try {
      // 2. Prepare context for LLM routing (Flowise)
      const initialContext = {
        leadId,
        organizationId,
        agentType,
        sessionId,
      };

      // Initial system prompt routing
      await flowiseRouterService.routePrompt(sessionId, 'SYSTEM_INIT', initialContext);
    } catch (err) {
      // Falha no roteamento não deixa sessão de voz vazando no bridge.
      await webRTCChannelService.disconnectSession(sessionId, 'routing_failed');
      throw err;
    }

    return {
      sessionId,
      callSid,
      status: 'in-progress',
    };
  }

  /**
   * Executes a business action command emitted by the voice assistant during the call.
   */
  async executeCommand(
    sessionId: string,
    command: Omit<VoiceCommandRequest, 'sessionId' | 'organizationId' | 'leadId'>,
  ): Promise<VoiceCommandExecutionResult> {
    return sipWebRtcBridgeService.executeVoiceCommand(sessionId, command);
  }

  /**
   * Analyzes live streaming transcription for objections and recommends real-time rebuttals.
   */
  async detectStreamingObjections(
    chunk: StreamingTranscriptionChunk,
    options?: DetectionOptions,
  ): Promise<ObjectionDetectionResult | null> {
    return objectionDetectionService.processChunk(chunk, options);
  }

  /**
   * Ends the real-time AI Voice session and persists call activities.
   */
  async endCallSession(sessionId: string, reason = 'normal_completion'): Promise<void> {
    logger.info({ sessionId, reason }, 'Ending Real-time AI Voice session...');
    objectionDetectionService.clearSession(sessionId);
    await webRTCChannelService.disconnectSession(sessionId, reason);
  }
}

export const aiVoiceOrchestratorService = new AiVoiceOrchestratorService();
