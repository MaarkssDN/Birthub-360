import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { parseLiveKitRoomName } from './livekit-token.service.js';

/**
 * Verificação de webhook do LiveKit (eventos de sala/participante).
 *
 * O LiveKit assina cada webhook com um JWT HS256 no header Authorization:
 * `iss` = API key e claim `sha256` = base64 do SHA-256 do corpo bruto.
 * Aqui a verificação é fail-closed, no mesmo padrão da emissão de token:
 * kill switch desligado ou chave/segredo ausentes recusam com 503;
 * assinatura, emissor, expiração ou hash divergentes recusam com 401.
 * Nenhum valor de chave/segredo em código ou log (custódia Marcelo +
 * Safira, ressalva R1 do G4). Sem SIP/PSTN e sem gravação: o evento só é
 * registrado (tipo/sala/identidade), nenhum áudio é persistido (R2).
 */
/**
 * Eventos de webhook que esta integração conhece (sala/participante/track).
 * Evento fora da lista é aceito e registrado como desconhecido — nunca
 * dispara efeito colateral nem é tratado como erro do LiveKit.
 */
export const KNOWN_LIVEKIT_WEBHOOK_EVENTS: ReadonlySet<string> = new Set([
  'room_started',
  'room_finished',
  'participant_joined',
  'participant_left',
  'participant_connection_aborted',
  'track_published',
  'track_unpublished',
]);

export interface LiveKitWebhookEvent {
  event: string;
  knownEvent: boolean;
  roomName?: string;
  participantIdentity?: string;
  /** Sessão correlacionada quando a sala segue o formato emitido aqui. */
  sessionId?: string;
}

function base64UrlDecode(segment: string): Buffer {
  return Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function verifyLiveKitWebhook(
  rawBody: Buffer,
  authorizationHeader: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): LiveKitWebhookEvent {
  if (env.LIVEKIT_WEBRTC_ENABLED !== 'true') {
    throw new AppError('LiveKit WebRTC desligado (kill switch).', 503);
  }
  const apiKey = env.LIVEKIT_API_KEY?.trim();
  const apiSecret = env.LIVEKIT_API_SECRET?.trim();
  if (!apiKey || !apiSecret || apiSecret.length < 16) {
    throw new AppError('LiveKit não configurado neste ambiente.', 503);
  }

  const token = authorizationHeader?.replace(/^Bearer\s+/i, '').trim();
  const parts = token?.split('.') ?? [];
  if (parts.length !== 3) {
    throw new AppError('Webhook LiveKit sem assinatura válida.', 401);
  }
  const [headerSegment, payloadSegment, signatureSegment] = parts as [string, string, string];

  const expectedSignature = createHmac('sha256', apiSecret)
    .update(`${headerSegment}.${payloadSegment}`)
    .digest('base64url');
  if (!safeEqual(signatureSegment, expectedSignature)) {
    throw new AppError('Assinatura do webhook LiveKit inválida.', 401);
  }

  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(base64UrlDecode(payloadSegment).toString('utf8')) as Record<
      string,
      unknown
    >;
  } catch {
    throw new AppError('Webhook LiveKit com payload inválido.', 401);
  }

  if (claims.iss !== apiKey) {
    throw new AppError('Emissor do webhook LiveKit inválido.', 401);
  }
  if (typeof claims.exp === 'number' && claims.exp * 1000 < now.getTime()) {
    throw new AppError('Assinatura do webhook LiveKit expirada.', 401);
  }
  const bodyHash = createHash('sha256').update(rawBody).digest('base64');
  if (typeof claims.sha256 !== 'string' || !safeEqual(claims.sha256, bodyHash)) {
    throw new AppError('Hash do corpo do webhook LiveKit divergente.', 401);
  }

  let payload: { event?: unknown; room?: { name?: unknown }; participant?: { identity?: unknown } };
  try {
    payload = JSON.parse(rawBody.toString('utf8')) as typeof payload;
  } catch {
    throw new AppError('Corpo do webhook LiveKit inválido.', 400);
  }
  if (typeof payload.event !== 'string' || !payload.event) {
    throw new AppError('Webhook LiveKit sem tipo de evento.', 400);
  }

  const roomName = typeof payload.room?.name === 'string' ? payload.room.name : undefined;
  return {
    event: payload.event,
    knownEvent: KNOWN_LIVEKIT_WEBHOOK_EVENTS.has(payload.event),
    roomName,
    sessionId: roomName ? (parseLiveKitRoomName(roomName)?.sessionId ?? undefined) : undefined,
    participantIdentity:
      typeof payload.participant?.identity === 'string' ? payload.participant.identity : undefined,
  };
}
