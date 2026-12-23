import { describe, it, expect, vi, beforeEach } from 'vitest';

const connectSession = vi.fn();
const disconnectSession = vi.fn();
const routePrompt = vi.fn();

vi.mock('../../../../src/features/ai-voice/webrtc-channel.service.js', () => ({
  webRTCChannelService: {
    connectSession: (...args: unknown[]) => connectSession(...args),
    disconnectSession: (...args: unknown[]) => disconnectSession(...args),
  },
}));
vi.mock('../../../../src/features/ai-voice/flowise-router.service.js', () => ({
  flowiseRouterService: { routePrompt: (...args: unknown[]) => routePrompt(...args) },
}));
vi.mock('../../../../src/features/ai-voice/objectionDetection.service.js', () => ({
  objectionDetectionService: { processChunk: vi.fn(), clearSession: vi.fn() },
}));

import { AiVoiceOrchestratorService } from '../../../../src/features/ai-voice/ai-voice-orchestrator.service.js';

const SIP_REAL = { callId: 'sip-real-1', extension: '101', pbxUrl: 'https://pbx.exemplo' };

describe('AiVoiceOrchestratorService (61 Nando)', () => {
  const svc = new AiVoiceOrchestratorService();
  beforeEach(() => vi.clearAllMocks());

  it('handshake incompleto não declara in-progress e desfaz a sessão', async () => {
    connectSession.mockResolvedValue({ state: 'handshaking' });
    await expect(
      svc.initializeCallSession('org-1', 'lead-1', '+5511999999999', 'sdr' as never, SIP_REAL),
    ).rejects.toThrow(/não estabelecida/);
    expect(disconnectSession).toHaveBeenCalledWith(expect.any(String), 'handshake_incomplete');
    expect(routePrompt).not.toHaveBeenCalled();
  });

  it('falha de roteamento limpa a sessão do bridge', async () => {
    connectSession.mockResolvedValue({ state: 'connected' });
    routePrompt.mockRejectedValue(new Error('flowise fora'));
    await expect(
      svc.initializeCallSession('org-1', 'lead-1', '+5511999999999', 'sdr' as never, SIP_REAL),
    ).rejects.toThrow('flowise fora');
    expect(disconnectSession).toHaveBeenCalledWith(expect.any(String), 'routing_failed');
  });

  it('conectado de verdade retorna in-progress', async () => {
    connectSession.mockResolvedValue({ state: 'connected' });
    routePrompt.mockResolvedValue(undefined);
    const res = await svc.initializeCallSession(
      'org-1',
      'lead-1',
      '+5511999999999',
      'sdr' as never,
      SIP_REAL,
    );
    expect(res.status).toBe('in-progress');
    expect(res.callSid).toBe('sip-real-1');
    expect(disconnectSession).not.toHaveBeenCalled();
  });

  it('sem identidade SIP real não fabrica callSid nem conecta', async () => {
    await expect(
      svc.initializeCallSession('org-1', 'lead-1', '+5511999999999', 'sdr' as never),
    ).rejects.toThrow(/callId, extension e pbxUrl reais/);
    await expect(
      svc.initializeCallSession('org-1', 'lead-1', '+5511999999999', 'sdr' as never, {
        callId: '  ',
        extension: '101',
        pbxUrl: 'https://pbx.exemplo',
      }),
    ).rejects.toThrow(/callId, extension e pbxUrl reais/);
    expect(connectSession).not.toHaveBeenCalled();
  });

  it('exige tenant, lead e destino', async () => {
    await expect(svc.initializeCallSession('', 'lead-1', '+55', 'sdr' as never)).rejects.toThrow(
      /obrigatórios/,
    );
    expect(connectSession).not.toHaveBeenCalled();
  });
});
