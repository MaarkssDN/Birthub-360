import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyLiveKitWebhook } from '../../../../src/features/voice/livekit-webhook.service.js';

// Credenciais 100% sintéticas, só para teste.
const SYNTHETIC_ENV = {
  LIVEKIT_WEBRTC_ENABLED: 'true',
  LIVEKIT_API_KEY: 'synthetic-key',
  LIVEKIT_API_SECRET: 'synthetic-secret-for-tests-only',
} as NodeJS.ProcessEnv;

function signWebhook(body: string, overrides: Record<string, unknown> = {}): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const claims = {
    iss: 'synthetic-key',
    exp: Math.floor(Date.now() / 1000) + 300,
    sha256: createHash('sha256').update(body).digest('base64'),
    ...overrides,
  };
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signature = createHmac('sha256', 'synthetic-secret-for-tests-only')
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

const BODY = JSON.stringify({
  event: 'participant_joined',
  room: { name: 'bh-0123456789abcdef-sess-1' },
  participant: { identity: 'agent-sintetico' },
});

describe('webhook LiveKit fail-closed', () => {
  it('aceita evento com assinatura e hash válidos', () => {
    const event = verifyLiveKitWebhook(Buffer.from(BODY), signWebhook(BODY), SYNTHETIC_ENV);
    expect(event).toEqual({
      event: 'participant_joined',
      knownEvent: true,
      roomName: 'bh-0123456789abcdef-sess-1',
      participantIdentity: 'agent-sintetico',
      sessionId: 'sess-1',
    });
  });

  it('recusa corpo adulterado (hash divergente) com 401', () => {
    const token = signWebhook(BODY);
    expect(() =>
      verifyLiveKitWebhook(Buffer.from('{"event":"room_finished"}'), token, SYNTHETIC_ENV),
    ).toThrowError(expect.objectContaining({ statusCode: 401 }));
  });

  it('recusa assinatura inválida e emissor errado com 401', () => {
    expect(() => verifyLiveKitWebhook(Buffer.from(BODY), 'a.b.c', SYNTHETIC_ENV)).toThrowError(
      expect.objectContaining({ statusCode: 401 }),
    );
    expect(() =>
      verifyLiveKitWebhook(Buffer.from(BODY), signWebhook(BODY, { iss: 'outra-chave' }), SYNTHETIC_ENV),
    ).toThrowError(expect.objectContaining({ statusCode: 401 }));
  });

  it('kill switch desligado ou sem configuração recusa com 503', () => {
    const token = signWebhook(BODY);
    expect(() =>
      verifyLiveKitWebhook(Buffer.from(BODY), token, {
        ...SYNTHETIC_ENV,
        LIVEKIT_WEBRTC_ENABLED: 'false',
      } as NodeJS.ProcessEnv),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
    expect(() =>
      verifyLiveKitWebhook(Buffer.from(BODY), token, {
        LIVEKIT_WEBRTC_ENABLED: 'true',
      } as NodeJS.ProcessEnv),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
  });
  it('evento desconhecido é aceito e sinalizado, sem efeito colateral', () => {
    const body = JSON.stringify({ event: 'evento_futuro_do_livekit' });
    const event = verifyLiveKitWebhook(Buffer.from(body), signWebhook(body), SYNTHETIC_ENV);
    expect(event.knownEvent).toBe(false);
    expect(event.sessionId).toBeUndefined();
  });
});
