import { describe, it, expect, vi } from 'vitest';
import { SipVoipDialer } from '../../../../src/features/voice-hub/voip/dialer.js';

describe('SipVoipDialer (61 Nando)', () => {
  it('timeout no re-INVITE retorna restarted:false sem pendurar', async () => {
    const dialer = new SipVoipDialer({ reInviteTimeoutMs: 20 });
    const session = {
      callId: 'sip-timeout',
      restartIce: vi.fn(),
      sendReInviteWithIceRestart: vi.fn(() => new Promise<{ sdpAccepted: boolean }>(() => {})),
    };
    const res = await dialer.handleNetworkOrIceTransition({ session, iceState: 'disconnected' });
    expect(res).toMatchObject({ restarted: false, attempt: 1 });
  });

  it('erro de sinalização retorna restarted:false', async () => {
    const dialer = new SipVoipDialer();
    const session = {
      callId: 'sip-erro',
      restartIce: vi.fn(),
      sendReInviteWithIceRestart: vi.fn().mockRejectedValue(new Error('503')),
    };
    const res = await dialer.handleNetworkOrIceTransition({ session, iceState: 'failed' });
    expect(res.restarted).toBe(false);
  });

  it('closed limpa tentativas da chamada', async () => {
    const dialer = new SipVoipDialer({ maxIceRestartAttempts: 1 });
    const session = {
      callId: 'sip-closed',
      restartIce: vi.fn(),
      sendReInviteWithIceRestart: vi.fn().mockResolvedValue({ sdpAccepted: true }),
    };
    await dialer.handleNetworkOrIceTransition({ session, iceState: 'disconnected' });
    const closed = await dialer.handleNetworkOrIceTransition({ session, iceState: 'closed' });
    expect(closed.attempt).toBe(0);
    const again = await dialer.handleNetworkOrIceTransition({ session, iceState: 'disconnected' });
    expect(again).toMatchObject({ restarted: true, attempt: 1 });
  });

  it('rejeita opções não positivas/finitas', () => {
    expect(() => new SipVoipDialer({ reInviteTimeoutMs: 0 })).toThrow();
    expect(() => new SipVoipDialer({ maxIceRestartAttempts: Number.NaN })).toThrow();
  });
  it('transições concorrentes não duplicam re-INVITE nem tentativa', async () => {
    const dialer = new SipVoipDialer();
    let resolveReInvite: (v: { sdpAccepted: boolean }) => void = () => {};
    const session = {
      callId: 'sip-concorrente',
      restartIce: vi.fn(),
      sendReInviteWithIceRestart: vi.fn(
        () => new Promise<{ sdpAccepted: boolean }>((resolve) => { resolveReInvite = resolve; }),
      ),
    };
    const first = dialer.handleNetworkOrIceTransition({ session, iceState: 'disconnected' });
    const second = await dialer.handleNetworkOrIceTransition({ session, iceState: 'failed' });
    expect(second).toMatchObject({ restarted: false, attempt: 1 });
    expect(session.sendReInviteWithIceRestart).toHaveBeenCalledTimes(1);
    expect(session.restartIce).toHaveBeenCalledTimes(1);
    resolveReInvite({ sdpAccepted: true });
    await expect(first).resolves.toMatchObject({ restarted: true, attempt: 1 });
  });
});
