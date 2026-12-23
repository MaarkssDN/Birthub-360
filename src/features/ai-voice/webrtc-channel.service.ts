import { logger } from '../../lib/logger.js';
import { sipWebRtcBridgeService } from '../voice/sip-webrtc-bridge.service.js';
import type { AudioPacket, BridgeHandshakeResponse } from '../voice/types.js';

/**
 * WebRTCChannelService
 *
 * Manages real-time WebRTC audio media streams and connects them to the SIP bridge.
 */
export class WebRTCChannelService {
  /**
   * Initializes a WebRTC connection and handshake for a given session.
   */
  async connectSession(
    sessionId: string,
    targetNumber: string,
    sipOptions?: {
      callId?: string;
      extension?: string;
      pbxUrl?: string;
      organizationId?: string;
      leadId?: string;
    },
  ): Promise<BridgeHandshakeResponse> {
    logger.info({ sessionId, targetNumber }, 'Connecting WebRTC channel (LiveKit)...');

    // Identidade nunca é fabricada: sem tenant/callId/ramal/PBX reais
    // (origem SIP/3CX) a chamada não nasce — default inventado viraria
    // evidência falsa na Activity/auditoria do bridge.
    const organizationId = sipOptions?.organizationId?.trim();
    const callId = sipOptions?.callId?.trim();
    const extension = sipOptions?.extension?.trim();
    const pbxUrl = sipOptions?.pbxUrl?.trim();
    if (!organizationId || !callId || !extension || !pbxUrl) {
      throw new Error(
        'organizationId, callId, extension e pbxUrl reais são obrigatórios para conectar sessão WebRTC/SIP.',
      );
    }
    const callId = sipOptions?.callId || `sip-call-${sessionId}`;
    // Sem fallback de tenant: sessão sem organização não faz handshake
    // (o bridge rejeita organizationId ausente) em vez de operar num
    // tenant fictício e gravar atividade fora de qualquer organização real.
    const organizationId = sipOptions?.organizationId || '';

    const handshakeRes = await sipWebRtcBridgeService.handshake({
      sessionId,
      sipInfo: {
        callId,
        extension,
        pbxUrl,
        destinationNumber: targetNumber,
        organizationId,
        leadId: sipOptions?.leadId,
      },
    });

    return handshakeRes;
  }

  /**
   * Sends audio packet to the bridge session.
   */
  async pushAudio(sessionId: string, packet: AudioPacket): Promise<void> {
    if (packet.direction === 'inbound_lead') {
      await sipWebRtcBridgeService.handleInboundAudio(sessionId, packet);
    } else {
      await sipWebRtcBridgeService.handleOutboundAudio(sessionId, packet);
    }
  }

  /**
   * Terminates the WebRTC connection and persists call metrics.
   */
  async disconnectSession(sessionId: string, reason = 'client_disconnected'): Promise<void> {
    logger.info({ sessionId }, 'Disconnecting WebRTC channel (LiveKit)...');
    if (sipWebRtcBridgeService.getSession(sessionId)) {
      await sipWebRtcBridgeService.terminateSession(sessionId, reason);
    }
  }
}

export const webRTCChannelService = new WebRTCChannelService();
