import { describe, it, expect, vi, beforeEach } from 'vitest';

const handshake = vi.fn();

vi.mock('../../../../src/features/voice/sip-webrtc-bridge.service.js', () => ({
  sipWebRtcBridgeService: {
    handshake: (...args: unknown[]) => handshake(...args),
    getSession: vi.fn(),
    terminateSession: vi.fn(),
    handleInboundAudio: vi.fn(),
    handleOutboundAudio: vi.fn(),
  },
}));

import { WebRTCChannelService } from '../../../../src/features/ai-voice/webrtc-channel.service.js';

describe('WebRTCChannelService identidade (61 Nando)', () => {
  const svc = new WebRTCChannelService();
  beforeEach(() => vi.clearAllMocks());

  it('sem callId/ramal/PBX reais não fabrica identidade nem chama o bridge', async () => {
    await expect(
      svc.connectSession('sess-1', '+5511999999999', { organizationId: 'org-1' }),
    ).rejects.toThrow(/callId, extension e pbxUrl reais/);
    await expect(
      svc.connectSession('sess-1', '+5511999999999', {
        organizationId: 'org-1',
        callId: 'sip-real-1',
        extension: ' ',
        pbxUrl: 'https://pbx.exemplo',
      }),
    ).rejects.toThrow(/callId, extension e pbxUrl reais/);
    expect(handshake).not.toHaveBeenCalled();
  });

  it('repasse fiel da identidade real ao bridge', async () => {
    handshake.mockResolvedValue({ state: 'handshaking' });
    await svc.connectSession('sess-1', '+5511999999999', {
      organizationId: 'org-1',
      callId: 'sip-real-1',
      extension: '101',
      pbxUrl: 'https://pbx.exemplo',
      leadId: 'lead-1',
    });
    expect(handshake).toHaveBeenCalledWith({
      sessionId: 'sess-1',
      sipInfo: {
        callId: 'sip-real-1',
        extension: '101',
        pbxUrl: 'https://pbx.exemplo',
        destinationNumber: '+5511999999999',
        organizationId: 'org-1',
        leadId: 'lead-1',
      },
    });
  });
});
