import { describe, expect, it } from 'vitest';
import {
  createSyntheticAgentStats,
  liveKitTokenExpiresAt,
  msUntilLiveKitTokenRefresh,
  recordSyntheticAgentEvent,
} from '../../../../src/features/voice/livekit-client.js';

describe('agente sintético LiveKit (estatísticas de homologação)', () => {
  it('começa zerado e contabiliza participantes e tracks de áudio', () => {
    const stats = createSyntheticAgentStats();
    expect(stats).toEqual({
      participantsJoined: 0,
      audioTracksSubscribed: 0,
      audioTracksUnsubscribed: 0,
    });

    recordSyntheticAgentEvent(stats, 'participantJoined');
    recordSyntheticAgentEvent(stats, 'participantJoined');
    recordSyntheticAgentEvent(stats, 'audioTrackSubscribed');
    recordSyntheticAgentEvent(stats, 'audioTrackUnsubscribed');

    expect(stats).toEqual({
      participantsJoined: 2,
      audioTracksSubscribed: 1,
      audioTracksUnsubscribed: 1,
    });
  });

  it('instâncias são independentes (sem estado compartilhado entre salas)', () => {
    const a = createSyntheticAgentStats();
    const b = createSyntheticAgentStats();
    recordSyntheticAgentEvent(a, 'participantJoined');
    expect(a.participantsJoined).toBe(1);
    expect(b.participantsJoined).toBe(0);
  });
});

describe('janela de renovação do token LiveKit no cliente', () => {
  const tokenComExp = (expSeconds: number) =>
    `cabecalho.${Buffer.from(JSON.stringify({ exp: expSeconds })).toString('base64url')}.assinatura`;

  it('lê a expiração e agenda o refresh 60 s antes do vencimento', () => {
    const agora = 1_700_000_000_000;
    const token = tokenComExp(agora / 1000 + 600);
    expect(liveKitTokenExpiresAt(token)).toBe(agora + 600_000);
    expect(msUntilLiveKitTokenRefresh(token, agora)).toBe(540_000);
  });

  it('token vencido, ilegível ou sem exp renova já (0 ms)', () => {
    const agora = 1_700_000_000_000;
    expect(msUntilLiveKitTokenRefresh(tokenComExp(agora / 1000 - 10), agora)).toBe(0);
    expect(msUntilLiveKitTokenRefresh('token-invalido', agora)).toBe(0);
    expect(liveKitTokenExpiresAt('a..c')).toBeNull();
  });
});
