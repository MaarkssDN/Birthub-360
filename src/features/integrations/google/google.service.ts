import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../../../config/env.js';
import { fetchWithTimeout, withTimeout } from '../../../lib/http.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { acquireDistributedLock } from '../../../lib/queue/distributedLock.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

/** Mesmo teto usado nas chamadas REST diretas (fetchWithTimeout) — google-auth-library não expõe
 * timeout próprio para getToken()/refreshAccessToken(), então sem isto uma travada no endpoint de
 * token do Google prende a requisição indefinidamente. */
const OAUTH_TOKEN_TIMEOUT_MS = 15_000;

/** GOOGLE_CLIENT_ID/SECRET ou PUBLIC_BASE_URL ausentes — sem eles não há como montar o fluxo OAuth. */
export class GoogleNotConfiguredError extends Error {}

/** A organização ainda não conectou uma conta Google Workspace. */
export class GoogleNotConnectedError extends Error {}

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'openid',
  'email',
];

/**
 * Redirect URI desta integração — DIFERENTE do usado pelo login "Entrar com Google" (esse é
 * gerenciado pelo better-auth em /api/auth/callback/google). Esta é uma concessão separada, com
 * escopos de dados (Gmail/Calendar), não de autenticação — precisa ser cadastrada à parte no
 * mesmo Client OAuth do Google Cloud Console.
 */
function redirectUri(): string {
  if (!env.PUBLIC_BASE_URL) {
    throw new GoogleNotConfiguredError(
      'PUBLIC_BASE_URL ausente — necessário para montar o redirect_uri do Google.',
    );
  }
  return `${env.PUBLIC_BASE_URL.replace(/\/$/, '')}/api/google/callback`;
}

function createOAuthClient(): OAuth2Client {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new GoogleNotConfiguredError('GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET ausentes.');
  }
  return new OAuth2Client(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, redirectUri());
}

/**
 * Assina um `state` sem estado (sem precisar de Redis/sessão): o próprio valor carrega o
 * organizationId e uma prova HMAC de que veio de nós, não de um callback forjado por outra
 * origem. `authenticateToken` já exige sessão válida no callback — isto é defesa adicional.
 */
const STATE_TTL_MS = 10 * 60_000;

function signState(organizationId: string, userId: string): string {
  if (!env.BETTER_AUTH_SECRET) {
    throw new GoogleNotConfiguredError(
      'BETTER_AUTH_SECRET ausente — necessário para assinar o state do OAuth.',
    );
  }
  // FIX-CALENDARIO-REUNIOES-3: state vinculado ao usuário que iniciou, com expiração de 10 min
  // e nonce aleatório — antes era só org + timestamp, reutilizável indefinidamente por qualquer
  // gestor da organização.
  const expiresAt = Date.now() + STATE_TTL_MS;
  const nonce = randomBytes(16).toString('hex');
  const payload = [organizationId, userId, String(expiresAt), nonce]
    .map(encodeURIComponent)
    .join('.');
  const signature = createHmac('sha256', env.BETTER_AUTH_SECRET).update(payload).digest('hex');
  return Buffer.from(`${payload}.${signature}`, 'utf8').toString('base64url');
}

/** Verifica o `state`: HMAC, organização, usuário iniciador e expiração. */
export function verifyState(
  state: string,
  expectedOrganizationId: string,
  expectedUserId: string,
): boolean {
  if (!env.BETTER_AUTH_SECRET) return false;
  try {
    const decoded = Buffer.from(state, 'base64url').toString('utf8');
    const parts = decoded.split('.');
    if (parts.length !== 5) return false;
    const [orgEnc, userEnc, expiresEnc, nonce, signature] = parts;
    const organizationId = decodeURIComponent(orgEnc);
    const userId = decodeURIComponent(userEnc);
    const expiresAt = Number(decodeURIComponent(expiresEnc));
    if (!organizationId || !userId || !nonce || !signature) return false;
    if (organizationId !== expectedOrganizationId || userId !== expectedUserId) return false;
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
    const payload = parts.slice(0, 4).join('.');
    const expected = createHmac('sha256', env.BETTER_AUTH_SECRET).update(payload).digest('hex');
    const receivedBuf = Buffer.from(signature, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    return receivedBuf.length === expectedBuf.length && timingSafeEqual(receivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

/** URL real de consentimento OAuth do Google — `state` prova que o callback corresponde a este pedido. */
export function getGoogleAuthUrl(organizationId: string, userId: string): string {
  const client = createOAuthClient();
  return client.generateAuthUrl({
    access_type: 'offline',
    // Sem isto, uma reconexão nunca devolveria um refresh_token novo (o Google só manda o
    // refresh_token na PRIMEIRA autorização de um usuário para um client, a menos que force).
    prompt: 'consent',
    scope: SCOPES,
    state: signState(organizationId, userId),
  });
}

async function fetchConnectedEmail(accessToken: string): Promise<string> {
  const response = await fetchWithTimeout(
    'https://www.googleapis.com/oauth2/v2/userinfo',
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    15_000,
    ['www.googleapis.com'],
  );
  if (!response.ok) {
    // AppError (não Error genérico): sem isso, o errorHandler global substitui a mensagem por
    // "Erro Interno do Servidor" em produção — o operador não consegue distinguir uma falha
    // real do Google de qualquer outro 500 (ver errorHandler.ts).
    throw new AppError(
      `Falha ao obter e-mail da conta Google conectada (HTTP ${response.status}).`,
      502,
    );
  }
  const data = (await response.json()) as { email?: string; email_verified?: boolean };
  if (!data.email || data.email_verified === false) {
    throw new AppError('Conta Google sem e-mail verificado — conexão recusada.', 502);
  }
  return data.email;
}

/** Troca o código de autorização por tokens reais e persiste a conexão desta organização. */
/**
 * Callback OAuth completo: exige `code` e um `state` com prova HMAC da organização autenticada e
 * só então troca o código por tokens. Entradas vêm cruas de `req.query` (unknown). Os erros são
 * AppError 400 com mensagens exibidas ao usuário na tela de Integrações.
 */
export async function completeGoogleCallback(
  organizationId: string,
  userId: string,
  rawCode: unknown,
  rawState: unknown,
): Promise<{ email: string }> {
  const code = typeof rawCode === 'string' ? rawCode : '';
  const state = typeof rawState === 'string' ? rawState : '';
  const stateIsValid = verifyState(state, organizationId, userId);
  if (!code || !state) {
    throw new AppError('Parâmetros ausentes no retorno do Google.', 400);
  }
  if (!stateIsValid) {
    throw new AppError('Não foi possível validar o retorno do Google (state inválido).', 400);
  }
  return processGoogleCallback(organizationId, code);
}

export async function processGoogleCallback(
  organizationId: string,
  code: string,
): Promise<{ email: string }> {
  const client = createOAuthClient();
  // `.catch` (em vez de try/catch em volta de uma `let` pré-tipada) deixa o TypeScript inferir o
  // tipo de sucesso (GetTokenResponse) direto da chamada real — evita o ReturnType<> de um
  // método sobrecarregado (getToken tem overloads) resolver pro tipo errado.
  const { tokens } = await withTimeout(client.getToken(code), OAUTH_TOKEN_TIMEOUT_MS).catch(
    (err) => {
      logger.warn(
        { err, organizationId },
        '[google] Falha/timeout ao trocar o código de autorização por tokens',
      );
      throw new AppError(
        'Não foi possível concluir a conexão com o Google agora (timeout ou falha de comunicação).',
        502,
      );
    },
  );

  if (!tokens.access_token || !tokens.refresh_token) {
    // O Google só devolve refresh_token na primeira concessão de consentimento — se a
    // organização reconectar sem revogar o acesso antes, prompt:'consent' acima ainda força
    // um novo, mas cobrimos o caso de faltar mesmo assim em vez de salvar uma conexão inútil.
    throw new AppError(
      'Google não devolveu um refresh_token. Revogue o acesso em myaccount.google.com e tente conectar de novo.',
      502,
    );
  }

  const email = await fetchConnectedEmail(tokens.access_token);

  await prisma.googleWorkspaceConnection.upsert({
    where: { organizationId },
    create: {
      organizationId,
      email,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      scope: tokens.scope || SCOPES.join(' '),
      expiresAt: new Date(tokens.expiry_date || Date.now() + 3600_000),
    },
    update: {
      email,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      scope: tokens.scope || SCOPES.join(' '),
      expiresAt: new Date(tokens.expiry_date || Date.now() + 3600_000),
    },
  });

  return { email };
}

export async function getGoogleStatus(
  organizationId: string,
): Promise<{ connected: boolean; email: string | null; hasCalendarWriteScope: boolean }> {
  const connection = await prisma.googleWorkspaceConnection.findUnique({
    where: { organizationId },
    select: { email: true, scope: true },
  });
  return {
    connected: !!connection,
    email: connection?.email ?? null,
    // Escopo `calendar.events` só existe em conexões feitas (ou reconectadas) depois da mudança
    // de escopo do CYC-004 — uma organização conectada antes disso ainda tem só
    // `calendar.readonly` até reconectar (o Google não amplia escopo de um token já emitido),
    // e a escrita real via Cadência falharia (403) silenciosamente sem este sinal.
    hasCalendarWriteScope: !!connection?.scope?.includes('calendar.events'),
  };
}

export async function disconnectGoogle(organizationId: string): Promise<void> {
  const connection = await prisma.googleWorkspaceConnection.findUnique({
    where: { organizationId },
    select: { refreshToken: true },
  });
  if (connection?.refreshToken) {
    // Revoga no Google (best-effort): apagar só a linha local deixava o refresh_token válido
    // na conta conectada. Falha de rede não impede a desconexão local.
    try {
      const response = await fetchWithTimeout(
        'https://oauth2.googleapis.com/revoke',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: connection.refreshToken }).toString(),
        },
        15_000,
        ['oauth2.googleapis.com'],
      );
      if (!response.ok) {
        logger.warn(
          { organizationId, status: response.status },
          '[google] Revogação do token recusada; desconectando localmente mesmo assim.',
        );
      }
    } catch (err) {
      logger.warn(
        { err, organizationId },
        '[google] Falha ao revogar token; desconectando localmente mesmo assim.',
      );
    }
  }
  await prisma.googleWorkspaceConnection.deleteMany({ where: { organizationId } });
}

/**
 * Access token válido para chamar as APIs do Google em nome desta organização — renova via
 * refresh_token quando o access_token salvo já expirou (ou expira nos próximos 60s).
 */
async function getValidAccessToken(organizationId: string, forceRefresh = false): Promise<string> {
  const connection = await prisma.googleWorkspaceConnection.findUnique({
    where: { organizationId },
  });
  if (!connection) {
    throw new GoogleNotConnectedError('Esta organização ainda não conectou uma conta Google.');
  }
  if (!forceRefresh && connection.expiresAt.getTime() > Date.now() + 60_000) {
    return connection.accessToken;
  }
  return refreshAccessTokenSerialized(organizationId, forceRefresh);
}

/**
 * FIX-CALENDARIO-REUNIOES-3: renovação serializada por tenant (lock distribuído + espera com
 * releitura). Sem isto, chamadas concorrentes renovavam com o mesmo refresh_token e se
 * sobrescreviam; a perdedora podia gravar token já invalidado.
 */
async function refreshAccessTokenSerialized(
  organizationId: string,
  forceRefresh: boolean,
): Promise<string> {
  const lock = await acquireDistributedLock(`google:token-refresh:${organizationId}`, 30);
  if (!lock.acquired) {
    // Outra réplica está renovando: aguarda e reaproveita o token novo, sem renovar de novo.
    for (let attempt = 0; attempt < 20; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      const current = await prisma.googleWorkspaceConnection.findUnique({
        where: { organizationId },
      });
      if (!current) {
        throw new GoogleNotConnectedError('Esta organização ainda não conectou uma conta Google.');
      }
      if (current.expiresAt.getTime() > Date.now() + 60_000) {
        return current.accessToken;
      }
    }
    throw new AppError(
      'Renovação da conexão com o Google em andamento — tente novamente em instantes.',
      409,
    );
  }
  try {
    // Releitura sob lock: outra renovação pode ter concluído entre a leitura inicial e o lock.
    const connection = await prisma.googleWorkspaceConnection.findUnique({
      where: { organizationId },
    });
    if (!connection) {
      throw new GoogleNotConnectedError('Esta organização ainda não conectou uma conta Google.');
    }
    if (!forceRefresh && connection.expiresAt.getTime() > Date.now() + 60_000) {
      return connection.accessToken;
    }
    const client = createOAuthClient();
    client.setCredentials({ refresh_token: connection.refreshToken });
    const { credentials } = await withTimeout(
      client.refreshAccessToken(),
      OAUTH_TOKEN_TIMEOUT_MS,
    ).catch((err) => {
      const message = err instanceof Error ? err.message : String(err);
      if (/invalid_grant/i.test(message)) {
        // Refresh revogado/expirado: erro acionável (reconectar), não 502 genérico repetido.
        throw new AppError(
          'Conexão com o Google expirada ou revogada — reconecte a conta em Integrações.',
          409,
        );
      }
      logger.warn({ err, organizationId }, '[google] Falha/timeout ao renovar o access_token');
      throw new AppError(
        'Não foi possível renovar a conexão com o Google agora (timeout ou falha de comunicação).',
        502,
      );
    });
    if (!credentials.access_token) {
      throw new AppError(
        'Falha ao renovar o access_token do Google (refresh_token pode ter sido revogado).',
        409,
      );
    }
    await prisma.googleWorkspaceConnection.update({
      where: { organizationId },
      data: {
        accessToken: credentials.access_token,
        expiresAt: new Date(credentials.expiry_date || Date.now() + 3600_000),
        ...(credentials.refresh_token ? { refreshToken: credentials.refresh_token } : {}),
      },
    });
    return credentials.access_token;
  } finally {
    await lock.release();
  }
}

export interface UpcomingCalendarEvent {
  id: string;
  summary: string;
  start: string | null;
  end: string | null;
  /** Link do Google Meet do evento (`hangoutLink`), quando o evento tem videochamada anexada —
   * usado pela extensão Chrome (Onda 7, item "calendário") para casar o Meet aberto agora com um
   * evento real da agenda, sem depender de heurística de horário/título. `null` quando o evento
   * não tem Meet vinculado. */
  hangoutLink: string | null;
  /** E-mails dos convidados do evento, exceto a própria conta conectada (`self: true` na resposta
   * do Google) — usado para sugerir automaticamente qual Lead vincular (`leads/lookup?q=<email>`),
   * nunca para vincular sozinho: a extensão só oferece a sugestão, o clique continua do usuário. */
  attendees: string[];
  /** true quando o Google devolve `date` (dia inteiro) em vez de `dateTime` — sem isto o
   * consumidor tratava '2026-08-03' como instante e deslocava o evento conforme o fuso local. */
  allDay: boolean;
}

/** Próximos eventos reais do Google Calendar da conta conectada — prova de que a integração funciona de verdade. */
export async function getUpcomingCalendarEvents(
  organizationId: string,
  maxResults = 5,
): Promise<UpcomingCalendarEvent[]> {
  let accessToken = await getValidAccessToken(organizationId);

  const params = new URLSearchParams({
    timeMin: new Date().toISOString(),
    // Teto no serviço (não só no caller): maxResults cru permitia pedir a agenda inteira.
    maxResults: String(Math.min(50, Math.max(1, Math.trunc(maxResults) || 5))),
    singleEvents: 'true',
    orderBy: 'startTime',
    timeZone: 'America/Sao_Paulo',
  });
  let response = await fetchWithTimeout(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
    15_000,
    ['www.googleapis.com'],
  );

  if (response.status === 401) {
    logger.warn({ organizationId }, 'Google Calendar retornou 401 — forçando renovação de token');
    accessToken = await getValidAccessToken(organizationId, true);
    response = await fetchWithTimeout(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      15_000,
      ['www.googleapis.com'],
    );
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logger.error(
      { status: response.status, body, organizationId },
      'Falha ao buscar eventos do Google Calendar.',
    );
    throw new AppError(`Falha ao consultar o Google Calendar (HTTP ${response.status}).`, 502);
  }

  const data = (await response.json()) as {
    items?: Array<{
      id: string;
      summary?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
      hangoutLink?: string;
      attendees?: Array<{ email?: string; self?: boolean }>;
    }>;
  };
  return (data.items || []).map((item) => ({
    id: item.id,
    summary: item.summary || '(Sem título)',
    start: item.start?.dateTime || item.start?.date || null,
    end: item.end?.dateTime || item.end?.date || null,
    hangoutLink: item.hangoutLink || null,
    attendees: (item.attendees || [])
      .filter((attendee) => !attendee.self && attendee.email)
      .map((attendee) => attendee.email as string),
    allDay: !item.start?.dateTime && !!item.start?.date,
  }));
}

export interface CreateCalendarEventInput {
  summary: string;
  start: Date;
  end: Date;
  attendees?: string[];
  /** Fuso IANA do evento (default America/Sao_Paulo) — enviado ao Google junto do dateTime. */
  timeZone?: string;
  /**
   * Chave de idempotência do caller (ex.: `booking:<activityId>`). Com ela, o ID do evento é
   * determinístico por tenant: retry após timeout ambíguo recebe 409 do Google e devolve o
   * evento já criado, em vez de duplicar a reunião.
   */
  idempotencyKey?: string;
  description?: string;
  location?: string;
  /** Lembretes popup em minutos antes do início (0–40320, máx. 5). */
  reminderMinutes?: number[];
  /** RRULE única validada (ex.: 'RRULE:FREQ=WEEKLY;COUNT=4'). */
  recurrenceRule?: string;
}

const DEFAULT_CALENDAR_TIMEZONE = 'America/Sao_Paulo';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateCreateInput(input: CreateCalendarEventInput): {
  summary: string;
  attendees: string[];
  timeZone: string;
} {
  const summary = input.summary?.trim();
  if (!summary || summary.length > 1024) {
    throw new AppError('Título do evento é obrigatório (máx. 1024 caracteres).', 400);
  }
  if (
    !(input.start instanceof Date) ||
    !(input.end instanceof Date) ||
    Number.isNaN(input.start.getTime()) ||
    Number.isNaN(input.end.getTime()) ||
    input.end <= input.start
  ) {
    throw new AppError('Intervalo do evento inválido: fim deve ser posterior ao início.', 400);
  }
  const attendees = [...new Set((input.attendees ?? []).map((e) => e.trim().toLowerCase()))];
  if (attendees.length > 100 || attendees.some((e) => !EMAIL_RE.test(e))) {
    throw new AppError('Lista de participantes inválida (e-mails válidos, máx. 100).', 400);
  }
  if (input.description && input.description.length > 8192) {
    throw new AppError('Descrição do evento excede 8192 caracteres.', 400);
  }
  if (input.location && input.location.length > 1024) {
    throw new AppError('Local do evento excede 1024 caracteres.', 400);
  }
  const reminderMinutes = input.reminderMinutes ?? [];
  if (
    reminderMinutes.length > 5 ||
    reminderMinutes.some((m) => !Number.isInteger(m) || m < 0 || m > 40320)
  ) {
    throw new AppError('Lembretes inválidos (inteiros 0–40320 min, máx. 5).', 400);
  }
  if (
    input.recurrenceRule &&
    (!/^RRULE:[A-Z0-9;=,\-]+$/.test(input.recurrenceRule) || input.recurrenceRule.length > 512)
  ) {
    throw new AppError('Regra de recorrência inválida.', 400);
  }
  const timeZone = input.timeZone ?? DEFAULT_CALENDAR_TIMEZONE;
  try {
    new Intl.DateTimeFormat('pt-BR', { timeZone });
  } catch {
    throw new AppError(`Fuso horário inválido: ${timeZone}.`, 400);
  }
  return { summary, attendees, timeZone };
}

/** ID determinístico tenant-scoped: mesma chave em outra organização gera outro ID (sem colisão
 * nem vazamento de existência entre tenants). Hex é subconjunto do alfabeto aceito pelo Google. */
function deterministicEventId(organizationId: string, idempotencyKey: string): string {
  const hash = createHash('sha256').update(`${organizationId}:${idempotencyKey}`).digest('hex');
  return `bh${hash.slice(0, 40)}`;
}

export interface CreateCalendarEventResult {
  googleEventId: string;
  /** Link real do Google Meet (`hangoutLink`) — `null` quando a videochamada não ficou pronta a
   * tempo (evento em si foi criado normalmente; quem chamou decide se tenta de novo depois). */
  meetUrl: string | null;
  /** FIX-CALENDARIO-REUNIOES-6: 'pending' = evento criado, sala Meet ainda provisionando
   * (caller deve reconsultar, não tratar como sem Meet); 'ready' = meetUrl presente. */
  meetStatus: 'ready' | 'pending';
  /** UID usado pelo Google para este evento — vira o UID do convite ICS enviado por e-mail, para
   * o cliente de calendário do destinatário reconhecer o mesmo evento. */
  iCalUID: string | null;
}

const MEET_READY_POLL_ATTEMPTS = 5;
const MEET_READY_POLL_DELAY_MS = 1_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Cria um evento no calendário primário com videochamada Google Meet anexada. `sendUpdates=none`
 * de propósito (mesmo achado documentado no protótipo `ATLAS_MEETING_HUB`): o convite ao
 * participante vai pelo e-mail HTML+ICS desta aplicação (`email/meetingInvite.ts`), nunca pelo
 * e-mail nativo do Google — evitar duas origens de convite para a mesma reunião. */
export async function createCalendarEvent(
  organizationId: string,
  input: CreateCalendarEventInput,
): Promise<CreateCalendarEventResult> {
  const { summary, attendees, timeZone } = validateCreateInput(input);
  let accessToken = await getValidAccessToken(organizationId);

  const eventId = input.idempotencyKey
    ? deterministicEventId(organizationId, input.idempotencyKey)
    : `atlascic${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const eventPayload = {
    id: eventId,
    summary,
    start: { dateTime: input.start.toISOString(), timeZone },
    end: { dateTime: input.end.toISOString(), timeZone },
    attendees: attendees.length ? attendees.map((email) => ({ email })) : undefined,
    description: input.description,
    location: input.location,
    reminders: input.reminderMinutes?.length
      ? {
          useDefault: false,
          overrides: input.reminderMinutes.map((minutes) => ({ method: 'popup', minutes })),
        }
      : undefined,
    recurrence: input.recurrenceRule ? [input.recurrenceRule] : undefined,
    conferenceData: {
      createRequest: {
        requestId: eventId,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    },
  };
  const createUrl =
    'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1&sendUpdates=none';

  let response = await fetchWithTimeout(
    createUrl,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(eventPayload),
    },
    15_000,
    ['www.googleapis.com'],
  );

  if (response.status === 401) {
    logger.warn(
      { organizationId },
      'Google Calendar retornou 401 ao criar evento — forçando renovação de token',
    );
    accessToken = await getValidAccessToken(organizationId, true);
    response = await fetchWithTimeout(
      createUrl,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(eventPayload),
      },
      15_000,
      ['www.googleapis.com'],
    );
  }

  if (!response.ok && response.status === 409 && input.idempotencyKey) {
    // Replay idempotente: o evento desta chave já existe (retry após timeout ambíguo).
    const existing = await fetchWithTimeout(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${eventId}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      15_000,
      ['www.googleapis.com'],
    );
    if (existing.ok) {
      response = existing;
    }
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    logger.error(
      { status: response.status, body, organizationId },
      'Falha ao criar evento no Google Calendar.',
    );
    throw new AppError(`Falha ao criar evento no Google Calendar (HTTP ${response.status}).`, 502);
  }

  let event = (await response.json()) as {
    id: string;
    hangoutLink?: string;
    iCalUID?: string;
    conferenceData?: {
      createRequest?: { status?: { statusCode?: string } };
      entryPoints?: Array<{ entryPointType?: string; uri?: string }>;
    };
  };

  // A criação da sala do Meet é assíncrona no Google — o evento volta sem `hangoutLink` na
  // resposta do POST. Espera curta e limitada (mesmo padrão validado no protótipo standalone
  // ATLAS_MEETING_HUB): se não ficar pronto a tempo, devolve o evento sem Meet em vez de travar a
  // requisição indefinidamente — quem chamou decide se isso é aceitável (best-effort).
  for (
    let attempt = 0;
    attempt < MEET_READY_POLL_ATTEMPTS &&
    !event.hangoutLink &&
    event.conferenceData?.createRequest?.status?.statusCode !== 'failure';
    attempt++
  ) {
    await sleep(MEET_READY_POLL_DELAY_MS);
    const pollResponse = await fetchWithTimeout(
      `https://www.googleapis.com/calendar/v3/calendars/primary/events/${event.id}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
      15_000,
      ['www.googleapis.com'],
    );
    if (!pollResponse.ok) break;
    event = await pollResponse.json();
  }

  const meetUrl =
    event.hangoutLink ||
    event.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri ||
    null;
  if (meetUrl && !/^https:\/\/meet\.google\.com\//.test(meetUrl)) {
    logger.error(
      { organizationId, meetUrl },
      'Google devolveu um link de Meet fora do domínio esperado.',
    );
    return { googleEventId: event.id, meetUrl: null, meetStatus: 'pending', iCalUID: event.iCalUID ?? null };
  }

  return { googleEventId: event.id, meetUrl, meetStatus: meetUrl ? 'ready' : 'pending', iCalUID: event.iCalUID ?? null };
}

/**
 * FIX-CALENDARIO-REUNIOES-4: cancelamento idempotente no Google (404/410 = já cancelado,
 * sucesso). Sem isto, cancelar no CRM deixava a reunião viva na agenda/Meet.
 */
export async function cancelCalendarEvent(
  organizationId: string,
  googleEventId: string,
): Promise<{ cancelled: true; alreadyGone: boolean }> {
  if (!googleEventId?.trim()) {
    throw new AppError('googleEventId é obrigatório para cancelar.', 400);
  }
  const accessToken = await getValidAccessToken(organizationId);
  const response = await fetchWithTimeout(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(googleEventId)}?sendUpdates=none`,
    { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } },
    15_000,
    ['www.googleapis.com'],
  );
  if (response.status === 404 || response.status === 410) {
    return { cancelled: true, alreadyGone: true };
  }
  if (!response.ok) {
    throw new AppError(
      `Falha ao cancelar evento no Google Calendar (HTTP ${response.status}).`,
      502,
    );
  }
  return { cancelled: true, alreadyGone: false };
}

/** Reagendamento (PATCH só de start/end) com a mesma validação de intervalo/fuso da criação. */
export async function rescheduleCalendarEvent(
  organizationId: string,
  googleEventId: string,
  input: { start: Date; end: Date; timeZone?: string },
): Promise<{ googleEventId: string }> {
  if (!googleEventId?.trim()) {
    throw new AppError('googleEventId é obrigatório para reagendar.', 400);
  }
  const { timeZone } = validateCreateInput({
    summary: 'reagendamento',
    start: input.start,
    end: input.end,
    timeZone: input.timeZone,
  });
  const accessToken = await getValidAccessToken(organizationId);
  const response = await fetchWithTimeout(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(googleEventId)}?sendUpdates=none`,
    {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        start: { dateTime: input.start.toISOString(), timeZone },
        end: { dateTime: input.end.toISOString(), timeZone },
      }),
    },
    15_000,
    ['www.googleapis.com'],
  );
  if (!response.ok) {
    throw new AppError(
      `Falha ao reagendar evento no Google Calendar (HTTP ${response.status}).`,
      502,
    );
  }
  const data = (await response.json()) as { id?: string };
  return { googleEventId: data.id ?? googleEventId };
}

/**
 * FIX-CALENDARIO-REUNIOES-5: freebusy real da agenda conectada. Antes o conflito só era
 * checado contra Activity local — reunião criada direto no Google não bloqueava o booking.
 */
export async function checkCalendarFreeBusy(
  organizationId: string,
  input: { start: Date; end: Date; timeZone?: string },
): Promise<{ busy: { start: string; end: string }[]; hasConflict: boolean }> {
  const { timeZone } = validateCreateInput({
    summary: 'freebusy',
    start: input.start,
    end: input.end,
    timeZone: input.timeZone,
  });
  if (input.end.getTime() - input.start.getTime() > 31 * 24 * 3600_000) {
    throw new AppError('Janela de freebusy excede 31 dias.', 400);
  }
  const accessToken = await getValidAccessToken(organizationId);
  const response = await fetchWithTimeout(
    'https://www.googleapis.com/calendar/v3/freeBusy',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        timeMin: input.start.toISOString(),
        timeMax: input.end.toISOString(),
        timeZone,
        items: [{ id: 'primary' }],
      }),
    },
    15_000,
    ['www.googleapis.com'],
  );
  if (!response.ok) {
    throw new AppError(`Falha ao consultar disponibilidade no Google (HTTP ${response.status}).`, 502);
  }
  const data = (await response.json()) as {
    calendars?: Record<string, { busy?: { start: string; end: string }[]; errors?: unknown[] }>;
  };
  const primary = data.calendars?.primary;
  if (!primary || (primary.errors && primary.errors.length > 0)) {
    throw new AppError('Google não devolveu a disponibilidade da agenda conectada.', 502);
  }
  const busy = primary.busy ?? [];
  return { busy, hasConflict: busy.length > 0 };
}

/**
 * FIX-CALENDARIO-REUNIOES-8: reconsulta um evento (ex.: meetStatus 'pending' na criação).
 * Antes não havia como recuperar o link do Meet quando o provisionamento passava do poll.
 */
export async function getCalendarEvent(
  organizationId: string,
  googleEventId: string,
): Promise<{
  googleEventId: string;
  summary: string | null;
  status: string | null;
  start: string | null;
  end: string | null;
  meetUrl: string | null;
  meetStatus: 'ready' | 'pending';
  iCalUID: string | null;
}> {
  if (!googleEventId?.trim()) {
    throw new AppError('googleEventId é obrigatório.', 400);
  }
  const accessToken = await getValidAccessToken(organizationId);
  const response = await fetchWithTimeout(
    `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(googleEventId)}`,
    { headers: { Authorization: `Bearer ${accessToken}` } },
    15_000,
    ['www.googleapis.com'],
  );
  if (response.status === 404 || response.status === 410) {
    throw new AppError('Evento não encontrado no Google Calendar conectado.', 404);
  }
  if (!response.ok) {
    throw new AppError(`Falha ao consultar evento no Google Calendar (HTTP ${response.status}).`, 502);
  }
  const event = (await response.json()) as {
    id: string;
    summary?: string;
    status?: string;
    start?: { dateTime?: string; date?: string };
    end?: { dateTime?: string; date?: string };
    hangoutLink?: string;
    conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
    iCalUID?: string;
  };
  const rawMeet =
    event.hangoutLink ||
    event.conferenceData?.entryPoints?.find((e) => e.entryPointType === 'video')?.uri ||
    null;
  const meetUrl = rawMeet && /^https:\/\/meet\.google\.com\//.test(rawMeet) ? rawMeet : null;
  return {
    googleEventId: event.id,
    summary: event.summary ?? null,
    status: event.status ?? null,
    start: event.start?.dateTime ?? event.start?.date ?? null,
    end: event.end?.dateTime ?? event.end?.date ?? null,
    meetUrl,
    meetStatus: meetUrl ? 'ready' : 'pending',
    iCalUID: event.iCalUID ?? null,
  };
}
