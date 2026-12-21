import type { Room } from 'livekit-client';

/**
 * Cliente navegador da sala LiveKit (WebRTC navegador↔agente, sem SIP/PSTN).
 *
 * O token vem de POST /api/voice/livekit/token (autenticado, escopado por
 * tenant, fail-closed no servidor). Este módulo só conecta e, quando pedido,
 * publica um tom sintético (oscilador WebAudio) para homologação com mídia
 * sintética — nenhum áudio real de microfone é capturado aqui.
 */
export interface LiveKitBrowserSession {
  room: Room;
  disconnect: () => Promise<void>;
}

interface SyntheticTone {
  stop: () => Promise<void>;
}

async function publishSyntheticTone(room: Room, frequencyHz: number): Promise<SyntheticTone> {
  const { LocalAudioTrack, Track } = await import('livekit-client');
  const audioContext = new AudioContext();
  const oscillator = audioContext.createOscillator();
  oscillator.frequency.value = frequencyHz;
  const gain = audioContext.createGain();
  gain.gain.value = 0.05;
  const destination = audioContext.createMediaStreamDestination();
  oscillator.connect(gain).connect(destination);
  oscillator.start();
  const [mediaTrack] = destination.stream.getAudioTracks();
  if (!mediaTrack) {
    oscillator.stop();
    await audioContext.close();
    throw new Error('Não foi possível gerar a mídia sintética para a sala LiveKit.');
  }
  await room.localParticipant.publishTrack(new LocalAudioTrack(mediaTrack), {
    source: Track.Source.Microphone,
    name: 'synthetic-tone',
  });
  return {
    stop: async () => {
      oscillator.stop();
      await audioContext.close().catch(() => undefined);
    },
  };
}

export async function connectLiveKitBrowserRoom(options: {
  serverUrl: string;
  token: string;
  publishSyntheticTone?: boolean;
}): Promise<LiveKitBrowserSession> {
  const { Room: LiveKitRoom } = await import('livekit-client');
  const room = new LiveKitRoom();
  await room.connect(options.serverUrl, options.token);

  let tone: SyntheticTone | undefined;
  if (options.publishSyntheticTone) {
    try {
      tone = await publishSyntheticTone(room, 440);
    } catch (error) {
      await room.disconnect();
      throw error;
    }
  }

  return {
    room,
    disconnect: async () => {
      await tone?.stop();
      await room.disconnect();
    },
  };
}

/**
 * Estatísticas do agente sintético de homologação: conta participantes e
 * tracks de áudio assinadas, sem gravar nem transcrever nada (gravação e
 * retenção seguem o consentimento já decidido — ressalva R2 do G4).
 */
export interface SyntheticAgentStats {
  participantsJoined: number;
  audioTracksSubscribed: number;
  audioTracksUnsubscribed: number;
}

export function createSyntheticAgentStats(): SyntheticAgentStats {
  return { participantsJoined: 0, audioTracksSubscribed: 0, audioTracksUnsubscribed: 0 };
}

export function recordSyntheticAgentEvent(
  stats: SyntheticAgentStats,
  event: 'participantJoined' | 'audioTrackSubscribed' | 'audioTrackUnsubscribed',
): SyntheticAgentStats {
  if (event === 'participantJoined') stats.participantsJoined++;
  if (event === 'audioTrackSubscribed') stats.audioTracksSubscribed++;
  if (event === 'audioTrackUnsubscribed') stats.audioTracksUnsubscribed++;
  return stats;
}

export interface LiveKitSyntheticAgentSession extends LiveKitBrowserSession {
  stats: () => SyntheticAgentStats;
}

/**
 * Participante agente sintético para homologação ponta a ponta sem PSTN e
 * sem custo: entra na sala com o token de agente (POST
 * /api/voice/livekit/agent-token, somente ADMIN/GESTOR), publica um tom
 * sintético (660 Hz, distinto do tom do navegador) e contabiliza quem entra
 * e quais tracks de áudio chegam. Não é o worker Agents de produção — é a
 * prova de sala/mídia que antecede STT/TTS locais no próximo lote.
 */
export async function connectLiveKitSyntheticAgent(options: {
  serverUrl: string;
  token: string;
}): Promise<LiveKitSyntheticAgentSession> {
  const { Room: LiveKitRoom, RoomEvent, Track } = await import('livekit-client');
  const room = new LiveKitRoom();
  const stats = createSyntheticAgentStats();

  room.on(RoomEvent.ParticipantConnected, () => {
    recordSyntheticAgentEvent(stats, 'participantJoined');
  });
  room.on(RoomEvent.TrackSubscribed, (track) => {
    if (track.kind === Track.Kind.Audio) {
      recordSyntheticAgentEvent(stats, 'audioTrackSubscribed');
    }
  });
  room.on(RoomEvent.TrackUnsubscribed, (track) => {
    if (track.kind === Track.Kind.Audio) {
      recordSyntheticAgentEvent(stats, 'audioTrackUnsubscribed');
    }
  });

  await room.connect(options.serverUrl, options.token);
  let tone: SyntheticTone;
  try {
    tone = await publishSyntheticTone(room, 660);
  } catch (error) {
    await room.disconnect();
    throw error;
  }

  return {
    room,
    stats: () => ({ ...stats }),
    disconnect: async () => {
      await tone.stop();
      await room.disconnect();
    },
  };
}

/**
 * Janela de renovação do token de sala: o cliente deve pedir um token novo
 * antes do vencimento (TTL padrão de 600 s no servidor) para reconectar sem
 * cair da sala. Funções puras — quem agenda o timer e chama
 * POST /api/voice/livekit/token é a UI (65). Token ilegível ou sem `exp`
 * retorna null: nesse caso renova já, nunca assume validade.
 */
export function liveKitTokenExpiresAt(token: string): number | null {
  const payloadSegment = token.split('.')[1];
  if (!payloadSegment) return null;
  try {
    const payload = JSON.parse(atob(payloadSegment.replace(/-/g, '+').replace(/_/g, '/'))) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function msUntilLiveKitTokenRefresh(
  token: string,
  now: number = Date.now(),
  refreshBeforeMs = 60_000,
): number {
  const expiresAt = liveKitTokenExpiresAt(token);
  if (expiresAt === null) return 0;
  return Math.max(0, expiresAt - refreshBeforeMs - now);
}
