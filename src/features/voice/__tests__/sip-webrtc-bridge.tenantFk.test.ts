import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Continuação do resíduo FK tenant (FIX-AUTORIZACAO-3-20261215): o handshake
 * SIP/WebRTC aceitava organizationId/leadId do chamador sem conferir o lead
 * no tenant, e o encerramento gravava Activity/VoiceCallLog com FK simples.
 * O canal WebRTC ainda caía num tenant fictício ('default-org') sem org.
 */
const m = vi.hoisted(() => ({ leadFindFirst: vi.fn() }));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: m.leadFindFirst },
    activity: { findFirst: vi.fn(), create: vi.fn() },
    voiceCallLog: { upsert: vi.fn() },
  },
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { WebRTCChannelService } from '../../ai-voice/webrtc-channel.service.js';
import { SipWebRtcBridgeService } from '../sip-webrtc-bridge.service.js';

const handshake = (leadId?: string) => ({
  sessionId: 'sess-1',
  sipInfo: {
    callId: 'call-1',
    extension: '100',
    pbxUrl: 'https://pbx.example.com',
    destinationNumber: '11999998888',
    organizationId: 'org-a',
    leadId,
  },
});

beforeEach(() => vi.clearAllMocks());

describe('SipWebRtcBridgeService.handshake — guarda de FK por tenant', () => {
  it('lead de outro tenant: handshake rejeitado, nenhuma sessão criada', async () => {
    m.leadFindFirst.mockResolvedValue(null);
    const bridge = new SipWebRtcBridgeService();
    await expect(bridge.handshake(handshake('lead-de-outro-tenant'))).rejects.toThrow(
      'Lead vinculado não encontrado nesta organização.',
    );
    expect(bridge.getSession('sess-1')).toBeUndefined();
  });

  it('lead do próprio tenant: handshake estabelece a sessão', async () => {
    m.leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    const bridge = new SipWebRtcBridgeService();
    const res = await bridge.handshake(handshake('lead-1'));
    expect(res.sessionId).toBe('sess-1');
    expect(bridge.getSession('sess-1')).toBeDefined();
  });

  it('sem leadId: handshake segue sem consulta de lead', async () => {
    const bridge = new SipWebRtcBridgeService();
    await bridge.handshake(handshake(undefined));
    expect(m.leadFindFirst).not.toHaveBeenCalled();
  });
});

describe('WebRTCChannelService — sem tenant fictício', () => {
  it('sem organizationId: handshake rejeitado em vez de operar em default-org', async () => {
    const channel = new WebRTCChannelService();
    await expect(channel.connectSession('sess-2', '11999998888')).rejects.toThrow(
      'Dados de chamada SIP/3CX incompletos',
    );
  });
});
