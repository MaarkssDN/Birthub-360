import { createHash, createHmac, randomUUID } from 'node:crypto';
import { AppError } from '../../shared/middlewares/errorHandler.js';

/**
 * Emissão de token de sala LiveKit para o navegador (WebRTC navegador↔agente).
 *
 * Sem SIP/PSTN, sem Egress/gravação. Fail-closed em três camadas:
 * 1. Kill switch: só emite com LIVEKIT_WEBRTC_ENABLED=true (ligado por padrão
 *    até a homologação — qualquer outro valor mantém desligado).
 * 2. Configuração obrigatória: LIVEKIT_API_KEY, LIVEKIT_API_SECRET e
 *    LIVEKIT_URL (ws/wss) precisam existir; sem elas, erro 503 explícito.
 *    Nenhum token, URL ou tenant é fabricado como fallback.
 * 3. Tenant vem da sessão autenticada (quem chama passa organizationId/userId
 *    já resolvidos); a sala é nomeada por hash do tenant + sessão, então um
 *    tenant não entra na sala de outro nem descobre o id da organização.
 *
 * O token é o JWT HS256 que o LiveKit Server valida (claim `video` com
 * roomJoin e grants mínimos de áudio). Assinado aqui com node:crypto para
 * não adicionar dependência nova sem §15; o formato é o contrato público do
 * LiveKit (iss=apiKey, sub=identidade, video.room/roomJoin/canPublish/
 * canSubscribe).
 */

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_TTL_SECONDS = 600;
const MAX_TTL_SECONDS = 3600;
const MIN_SECRET_LENGTH = 16;

export interface LiveKitTokenRequest {
  organizationId: string;
  userId: string;
  sessionId: string;
  ttlSeconds?: number;
}

export interface LiveKitTokenResult {
  token: string;
  serverUrl: string;
  roomName: string;
  identity: string;
  expiresAt: string;
}

interface LiveKitConfig {
  apiKey: string;
  apiSecret: string;
  serverUrl: string;
}

export interface LiveKitConfigStatus {
  enabled: boolean;
  apiKeyConfigured: boolean;
  apiSecretConfigured: boolean;
  serverUrlConfigured: boolean;
  ready: boolean;
}

/**
 * Status de configuração para homologação: somente booleanos. Nunca expõe
 * chave, segredo ou URL (custódia Marcelo + Safira, ressalva R1 do G4) —
 * serve para a gestão conferir o que falta sem tocar em credencial.
 */
export function liveKitConfigStatus(env: NodeJS.ProcessEnv = process.env): LiveKitConfigStatus {
  const serverUrl = env.LIVEKIT_URL?.trim() ?? '';
  const status: LiveKitConfigStatus = {
    enabled: env.LIVEKIT_WEBRTC_ENABLED === 'true',
    apiKeyConfigured: Boolean(env.LIVEKIT_API_KEY?.trim()),
    apiSecretConfigured: (env.LIVEKIT_API_SECRET?.trim().length ?? 0) >= MIN_SECRET_LENGTH,
    serverUrlConfigured: /^wss?:\/\//.test(serverUrl),
    ready: false,
  };
  status.ready =
    status.enabled &&
    status.apiKeyConfigured &&
    status.apiSecretConfigured &&
    status.serverUrlConfigured;
  return status;
}

function readConfig(env: NodeJS.ProcessEnv): LiveKitConfig {
  if (env.LIVEKIT_WEBRTC_ENABLED !== 'true') {
    throw new AppError(
      'LiveKit WebRTC desligado (kill switch). Defina LIVEKIT_WEBRTC_ENABLED=true após a homologação.',
      503,
    );
  }
  const apiKey = env.LIVEKIT_API_KEY?.trim();
  const apiSecret = env.LIVEKIT_API_SECRET?.trim();
  const serverUrl = env.LIVEKIT_URL?.trim();
  if (!apiKey || !apiSecret || !serverUrl) {
    throw new AppError(
      'LiveKit não configurado: LIVEKIT_API_KEY, LIVEKIT_API_SECRET e LIVEKIT_URL são obrigatórias.',
      503,
    );
  }
  if (apiSecret.length < MIN_SECRET_LENGTH) {
    throw new AppError('LIVEKIT_API_SECRET muito curta para assinar tokens de sala.', 503);
  }
  let parsed: URL;
  try {
    parsed = new URL(serverUrl);
  } catch {
    throw new AppError('LIVEKIT_URL inválida.', 503);
  }
  if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') {
    throw new AppError('LIVEKIT_URL deve usar ws:// ou wss://.', 503);
  }
  return { apiKey, apiSecret, serverUrl };
}

function tenantHash(organizationId: string): string {
  return createHash('sha256').update(organizationId).digest('hex').slice(0, 16);
}

function base64Url(input: string): string {
  return Buffer.from(input).toString('base64url');
}

export function liveKitRoomName(organizationId: string, sessionId: string): string {
  return `bh-${tenantHash(organizationId)}-${sessionId}`;
}

export interface ParsedLiveKitRoomName {
  tenantHash: string;
  sessionId: string;
}

/**
 * Parse/validação do nome de sala para correlação em webhook e logs.
 * Retorna só o hash do tenant (nunca o organizationId) e o sessionId;
 * nome fora do formato emitido aqui retorna null — evento de sala
 * desconhecida não é correlacionado a tenant nenhum.
 */
export function parseLiveKitRoomName(roomName: string): ParsedLiveKitRoomName | null {
  const match = /^bh-([0-9a-f]{16})-([A-Za-z0-9_-]{1,64})$/.exec(roomName);
  if (!match) return null;
  return { tenantHash: match[1] as string, sessionId: match[2] as string };
}

export function issueLiveKitToken(
  request: LiveKitTokenRequest,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): LiveKitTokenResult {
  return issueToken('browser', request, env, now);
}

/**
 * Token do participante agente (worker de voz) da mesma sala do navegador.
 * Mesmas travas fail-closed e mesmo escopo de tenant/sessão; identidade e
 * metadata distinguem o agente do usuário. Sem grant de gravação
 * (roomRecord ausente): gravação/retenção seguem o consentimento já
 * decidido e não são ligadas por este token (ressalva R2 do G4).
 * A custódia de LIVEKIT_API_KEY/SECRET é do Marcelo com a Safira (R1):
 * nenhum valor em código, documento ou log — só env do ambiente.
 */
export function issueLiveKitAgentToken(
  request: LiveKitTokenRequest,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): LiveKitTokenResult {
  return issueToken('agent', request, env, now);
}

function issueToken(
  role: 'browser' | 'agent',
  request: LiveKitTokenRequest,
  env: NodeJS.ProcessEnv,
  now: Date,
): LiveKitTokenResult {
  const { organizationId, userId, sessionId } = request;
  if (!organizationId?.trim() || !userId?.trim()) {
    throw new AppError(
      'Tenant e usuário da sessão são obrigatórios para emitir token LiveKit.',
      403,
    );
  }
  if (!SESSION_ID_PATTERN.test(sessionId ?? '')) {
    throw new AppError('sessionId inválido para sala LiveKit (1-64 chars [A-Za-z0-9_-]).', 400);
  }
  const config = readConfig(env);
  const ttl = Math.min(
    Math.max(Math.trunc(request.ttlSeconds ?? DEFAULT_TTL_SECONDS), 60),
    MAX_TTL_SECONDS,
  );
  const roomName = liveKitRoomName(organizationId, sessionId);
  const identity = `${role === 'agent' ? 'agent' : 'user'}-${createHash('sha256')
    .update(`${organizationId}:${role}:${userId}:${sessionId}`)
    .digest('hex')
    .slice(0, 16)}`;
  const iat = Math.floor(now.getTime() / 1000);
  const exp = iat + ttl;

  const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64Url(
    JSON.stringify({
      iss: config.apiKey,
      sub: identity,
      iat,
      nbf: iat,
      exp,
      jti: randomUUID(),
      video: {
        room: roomName,
        roomJoin: true,
        canPublish: true,
        canSubscribe: true,
        canPublishData: false,
        canUpdateOwnMetadata: false,
      },
      metadata: JSON.stringify({
        tenant: tenantHash(organizationId),
        channel: 'browser-webrtc',
        role,
      }),
    }),
  );
  const signature = createHmac('sha256', config.apiSecret)
    .update(`${header}.${payload}`)
    .digest('base64url');

  return {
    token: `${header}.${payload}.${signature}`,
    serverUrl: config.serverUrl,
    roomName,
    identity,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}
