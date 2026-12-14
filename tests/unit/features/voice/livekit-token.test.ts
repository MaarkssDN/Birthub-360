import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  issueLiveKitAgentToken,
  issueLiveKitToken,
  liveKitConfigStatus,
  liveKitRoomName,
  parseLiveKitRoomName,
} from '../../../../src/features/voice/livekit-token.service.js';

// Mídia/credenciais 100% sintéticas: segredo de teste, URL loopback.
const SYNTHETIC_ENV = {
  LIVEKIT_WEBRTC_ENABLED: 'true',
  LIVEKIT_API_KEY: 'synthetic-api-key',
  LIVEKIT_API_SECRET: 'synthetic-secret-for-tests-only-0123456789',
  LIVEKIT_URL: 'ws://127.0.0.1:7880',
} as NodeJS.ProcessEnv;

function decodeSegment(segment: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe('issueLiveKitToken (fail-closed)', () => {
  it('emite JWT HS256 real com grants mínimos de áudio e sala escopada por tenant', () => {
    const result = issueLiveKitToken(
      { organizationId: 'org-a', userId: 'user-1', sessionId: 'sess-1' },
      SYNTHETIC_ENV,
      new Date('2026-12-13T00:00:00Z'),
    );
    const [header, payload, signature] = result.token.split('.');
    expect(decodeSegment(header as string)).toEqual({ alg: 'HS256', typ: 'JWT' });
    const claims = decodeSegment(payload as string);
    expect(claims.iss).toBe('synthetic-api-key');
    expect(claims.sub).toBe(result.identity);
    expect(claims.exp as number).toBe((claims.iat as number) + 600);
    expect(claims.video).toEqual({
      room: result.roomName,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      canPublishData: false,
      canUpdateOwnMetadata: false,
    });
    const expected = createHmac('sha256', SYNTHETIC_ENV.LIVEKIT_API_SECRET as string)
      .update(`${header}.${payload}`)
      .digest('base64url');
    expect(signature).toBe(expected);
    expect(result.serverUrl).toBe('ws://127.0.0.1:7880');
    expect(result.roomName).not.toContain('org-a');
  });

  it('tenant A e tenant B nunca caem na mesma sala com a mesma sessão', () => {
    expect(liveKitRoomName('org-a', 'sess-1')).not.toBe(liveKitRoomName('org-b', 'sess-1'));
    const a = issueLiveKitToken({ organizationId: 'org-a', userId: 'u', sessionId: 's' }, SYNTHETIC_ENV);
    const b = issueLiveKitToken({ organizationId: 'org-b', userId: 'u', sessionId: 's' }, SYNTHETIC_ENV);
    expect(a.roomName).not.toBe(b.roomName);
    expect(a.identity).not.toBe(b.identity);
  });

  it('kill switch ligado por padrão: sem LIVEKIT_WEBRTC_ENABLED=true, recusa 503', () => {
    const env = { ...SYNTHETIC_ENV, LIVEKIT_WEBRTC_ENABLED: undefined } as NodeJS.ProcessEnv;
    expect(() =>
      issueLiveKitToken({ organizationId: 'org-a', userId: 'u', sessionId: 's' }, env),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
  });

  it('sem configuração completa, recusa 503 em vez de fabricar token/URL', () => {
    for (const missing of ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL'] as const) {
      const env = { ...SYNTHETIC_ENV, [missing]: '' } as NodeJS.ProcessEnv;
      expect(() =>
        issueLiveKitToken({ organizationId: 'org-a', userId: 'u', sessionId: 's' }, env),
      ).toThrowError(expect.objectContaining({ statusCode: 503 }));
    }
  });

  it('recusa URL não-ws/wss, segredo curta, tenant ausente e sessionId inválido', () => {
    const base = { organizationId: 'org-a', userId: 'u', sessionId: 's' };
    expect(() =>
      issueLiveKitToken(base, { ...SYNTHETIC_ENV, LIVEKIT_URL: 'https://example.invalid' }),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
    expect(() =>
      issueLiveKitToken(base, { ...SYNTHETIC_ENV, LIVEKIT_API_SECRET: 'curta' }),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
    expect(() => issueLiveKitToken({ ...base, organizationId: '' }, SYNTHETIC_ENV)).toThrowError(
      expect.objectContaining({ statusCode: 403 }),
    );
    expect(() =>
      issueLiveKitToken({ ...base, sessionId: '../outra-sala' }, SYNTHETIC_ENV),
    ).toThrowError(expect.objectContaining({ statusCode: 400 }));
  });
  it('token do agente entra na mesma sala do navegador, com identidade própria e sem grant de gravação', () => {
    const browser = issueLiveKitToken(
      { organizationId: 'org-a', userId: 'user-1', sessionId: 'sess-1' },
      SYNTHETIC_ENV,
    );
    const agent = issueLiveKitAgentToken(
      { organizationId: 'org-a', userId: 'user-1', sessionId: 'sess-1' },
      SYNTHETIC_ENV,
    );
    expect(agent.roomName).toBe(browser.roomName);
    expect(agent.identity).toMatch(/^agent-/);
    expect(agent.identity).not.toBe(browser.identity);
    const claims = decodeSegment(agent.token.split('.')[1] as string);
    const video = claims.video as Record<string, unknown>;
    expect(video.roomJoin).toBe(true);
    // R2 do G4: nenhum grant de gravação/egress neste token.
    expect(video.roomRecord).toBeUndefined();
    expect(video.roomAdmin).toBeUndefined();
    expect(JSON.parse(claims.metadata as string)).toMatchObject({ role: 'agent' });
    // Outro tenant, mesma sessão: sala diferente também para o agente.
    const other = issueLiveKitAgentToken(
      { organizationId: 'org-b', userId: 'user-1', sessionId: 'sess-1' },
      SYNTHETIC_ENV,
    );
    expect(other.roomName).not.toBe(agent.roomName);
  });

  it('token do agente respeita o mesmo kill switch fail-closed', () => {
    const env = { ...SYNTHETIC_ENV, LIVEKIT_WEBRTC_ENABLED: 'false' } as NodeJS.ProcessEnv;
    expect(() =>
      issueLiveKitAgentToken({ organizationId: 'org-a', userId: 'u', sessionId: 's' }, env),
    ).toThrowError(expect.objectContaining({ statusCode: 503 }));
  });
  it('status de configuração expõe só booleanos, nunca credencial ou URL', () => {
    const status = liveKitConfigStatus(SYNTHETIC_ENV);
    expect(status).toEqual({
      enabled: true,
      apiKeyConfigured: true,
      apiSecretConfigured: true,
      serverUrlConfigured: true,
      ready: true,
    });
    expect(JSON.stringify(status)).not.toContain('synthetic');

    const off = liveKitConfigStatus({} as NodeJS.ProcessEnv);
    expect(off.ready).toBe(false);
    expect(off.enabled).toBe(false);
  });
  it('parse do nome de sala correlaciona sessão sem expor o tenant', () => {
    const room = liveKitRoomName('org-a', 'sess-1');
    const parsed = parseLiveKitRoomName(room);
    expect(parsed?.sessionId).toBe('sess-1');
    expect(parsed?.tenantHash).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(parsed)).not.toContain('org-a');
    expect(parseLiveKitRoomName('sala-qualquer')).toBeNull();
    expect(parseLiveKitRoomName('bh-xyz-sess-1')).toBeNull();
  });
});
