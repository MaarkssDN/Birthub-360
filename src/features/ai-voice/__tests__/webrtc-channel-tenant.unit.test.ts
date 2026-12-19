import { beforeEach, describe, expect, it, vi } from 'vitest';

const handshake = vi.hoisted(() => vi.fn());

vi.mock('../../voice/sip-webrtc-bridge.service.js', () => ({
  sipWebRtcBridgeService: { handshake, getSession: vi.fn(), terminateSession: vi.fn() },
}));
vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { requestContext } = await import('../../../lib/async-context.js');
const { WebRTCChannelService } = await import('../webrtc-channel.service.js');

describe('WebRTCChannelService.connectSession — tenant fail-closed (lote 42, Nilo 13)', () => {
  const service = new WebRTCChannelService();

  beforeEach(() => {
    handshake.mockReset();
    handshake.mockResolvedValue({ success: true });
  });

  it('sem organizationId e sem contexto rejeita sem handshake (nada de default-org)', async () => {
    await expect(service.connectSession('sess-1', '+5511999990000')).rejects.toThrow(
      /organizationId é obrigatório/,
    );
    expect(handshake).not.toHaveBeenCalled();
  });

  it('usa o tenant do contexto quando o explícito está ausente', async () => {
    await requestContext.run({ tenantId: 'org-ctx' }, () =>
      service.connectSession('sess-2', '+5511999990000'),
    );
    expect(handshake).toHaveBeenCalledWith(
      expect.objectContaining({
        sipInfo: expect.objectContaining({ organizationId: 'org-ctx' }),
      }),
    );
  });

  it('rejeita organizationId divergente do tenant do contexto', async () => {
    await expect(
      requestContext.run({ tenantId: 'org-ctx' }, () =>
        service.connectSession('sess-3', '+5511999990000', { organizationId: 'org-outro' }),
      ),
    ).rejects.toThrow(/divergente/);
    expect(handshake).not.toHaveBeenCalled();
  });

  it('aceita organizationId explícito sem contexto (caller interno)', async () => {
    await service.connectSession('sess-4', '+5511999990000', { organizationId: 'org-ok' });
    expect(handshake).toHaveBeenCalledWith(
      expect.objectContaining({
        sipInfo: expect.objectContaining({ organizationId: 'org-ok' }),
      }),
    );
  });
});
