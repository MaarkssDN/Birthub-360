import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import type { Boom } from '@hapi/boom';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  type WASocket,
} from '@whiskeysockets/baileys';
import pino from 'pino';
import qrcode from 'qrcode';
import { requestContext } from '../../../lib/async-context.js';
import { CircuitOpenError, circuitGuard } from '../../../lib/circuitGuard.js';
import { withTimeout } from '../../../lib/http.js';
import { whatsAppAntiBanThrottler } from '../../../lib/integrations/whatsapp/baileys.client.js';
import {
  EvolutionApiError,
  evolutionClientFromEnv,
  evolutionInstanceName,
  isEvolutionTransportEnabled,
  type EvolutionApiClient,
} from '../../../lib/integrations/whatsapp/evolution.client.js';
import { logger } from '../../../lib/logger.js';
import { toE164BR } from '../../../lib/phone.js';
import { recordDeadLetter } from '../../../lib/queue/deadLetter.js';
import {
  acquireDistributedLock,
  type DistributedLock,
} from '../../../lib/queue/distributedLock.js';
import { cacheConnection, isDedicatedWorkerProcess } from '../../../lib/queue/redis.js';
import {
  enqueueWhatsAppCommand,
  type SendWhatsAppMessageContext,
} from '../../../lib/queue/whatsappCommand.queue.js';
import {
  isWithinCadenceBusinessWindow,
  resolveBusinessTimeZone,
} from '../../../shared/domain/businessWindow.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { isOptedOut } from '../../cadence/application/optOutService.js';
import { prismaOptOutRepository } from '../../cadence/infra/PrismaOptOutRepository.js';
import { useRedisAuthState } from './useRedisAuthState.js';
import { hasWhatsAppOptIn } from './whatsappConsent.service.js';
import { extractMessageText, persistWhatsAppMessage } from './whatsappMessage.service.js';

const BAILEYS_CALL_TIMEOUT_MS = 15_000;

const whatsappEvents = new EventEmitter();

/**
 * Artefato de cópia (importação/IA/manual/fila legada) não é outro
 * tenant/lead/número: largura total dobra para ASCII (NFKC) e
 * zero-width/BOM/hífen suave somem na fronteira central de envio — sem
 * isso a sessão/opt-out/consentimento consultavam fantasma e o número
 * copiado perdia o identificador na checagem (R626-2, sem bypass).
 * Só-invisível vale como ausente.
 */
function cleanCopyId(value: string | null | undefined): string | null {
  const cleaned = value
    ?.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : null;
}

/** Texto livre preserva a grafia (inclusive fullwidth); só o invisível sai. */
function cleanCopyText(value: string): string {
  return value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

type WASocketLogger = Parameters<typeof makeWASocket>[0]['logger'];

const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_BASE_DELAY_MS = 2000;
const RECONNECT_MAX_DELAY_MS = 60000;

// RUN-011 (Onda 41/Agente 16): o WASocket é um objeto em memória por processo — sem trava, duas
// réplicas de `birthhub-360-worker` (worker.replicaCount > 1 + HPA) poderiam abrir, para a
// MESMA organização, duas conexões WhatsApp Web simultâneas do mesmo dispositivo vinculado. O
// protocolo do Baileys/WhatsApp não tolera isso bem (desconexões, mensagens perdidas/duplicadas,
// em casos extremos banimento do número). A trava distribuída abaixo garante posse exclusiva por
// organização; TTL curto + heartbeat de renovação garantem failover real se a réplica dona cair
// sem liberar a trava (não é um lock permanente).
const WHATSAPP_LOCK_TTL_SECONDS = 30;
const WHATSAPP_LOCK_HEARTBEAT_MS = 10_000; // renova a ~1/3 do TTL — folga de 2 tentativas perdidas
const MAX_LOCK_ACQUIRE_ATTEMPTS = 5;
const LOCK_RETRY_BASE_DELAY_MS = 3_000;
const LOCK_RETRY_MAX_DELAY_MS = 30_000;

function sessionLockKey(organizationId: string): string {
  return `whatsapp:session-lock:${organizationId}`;
}

interface TenantSession {
  sock: WASocket | null;
  currentQr: string | null;
  status: 'disconnected' | 'connecting' | 'connected';
  reconnectAttempts: number;
  lock: DistributedLock | null;
  lockHeartbeat: ReturnType<typeof setInterval> | null;
  lockRetryAttempts: number;
  initPromise: Promise<void> | null;
}

const sessions = new Map<string, TenantSession>();

function getSession(organizationId: string): TenantSession {
  let session = sessions.get(organizationId);
  if (!session) {
    session = {
      sock: null,
      currentQr: null,
      status: 'disconnected',
      reconnectAttempts: 0,
      lock: null,
      lockHeartbeat: null,
      lockRetryAttempts: 0,
      initPromise: null,
    };
    sessions.set(organizationId, session);
  }
  return session;
}

function stopLockHeartbeat(session: TenantSession): void {
  if (session.lockHeartbeat) {
    clearInterval(session.lockHeartbeat);
    session.lockHeartbeat = null;
  }
}

function startLockHeartbeat(organizationId: string, session: TenantSession): void {
  stopLockHeartbeat(session);
  const timer = setInterval(() => {
    void (async () => {
      const lock = session.lock;
      if (!lock) return;
      const renewed = await lock.renew(WHATSAPP_LOCK_TTL_SECONDS);
      if (renewed) return;
      // Fail-closed: se não confirmamos a renovação, tratamos como perda de posse (outra
      // réplica pode ter assumido após o TTL expirar). NUNCA seguimos operando o socket
      // local como se ainda fôssemos donos — isso é exatamente o cenário de duas conexões
      // simultâneas que a trava existe para prevenir.
      logger.error(
        { organizationId },
        'WhatsApp: perdeu a posse da trava distribuída da sessão (TTL expirado ou Redis indisponível); encerrando socket local para evitar conexão duplicada.',
      );
      stopLockHeartbeat(session);
      session.lock = null;
      const sock = session.sock;
      session.sock = null;
      session.status = 'disconnected';
      session.currentQr = null;
      if (sock) {
        try {
          sock.end(new Error('distributed lock lost'));
        } catch (err: any) {
          logger.warn(
            { err, organizationId },
            'WhatsApp: erro ao fechar socket após perda da trava',
          );
        }
      }
      await persistStatusToRedis(organizationId, session);
      whatsappEvents.emit('status', { organizationId, status: session.status });
    })();
  }, WHATSAPP_LOCK_HEARTBEAT_MS);
  timer.unref?.();
  session.lockHeartbeat = timer;
}

async function releaseSessionLock(organizationId: string, session: TenantSession): Promise<void> {
  stopLockHeartbeat(session);
  const lock = session.lock;
  session.lock = null;
  if (!lock) return;
  try {
    await lock.release();
  } catch (err: any) {
    logger.warn(
      { err, organizationId },
      'WhatsApp: falha ao liberar a trava distribuída da sessão; TTL fará a limpeza.',
    );
  }
}

function scheduleLockRetry(organizationId: string, session: TenantSession): void {
  if (session.lockRetryAttempts >= MAX_LOCK_ACQUIRE_ATTEMPTS) {
    logger.error(
      { organizationId, attempts: session.lockRetryAttempts },
      'WhatsApp: desistindo de adquirir a trava distribuída após múltiplas tentativas; outra réplica parece manter a sessão ativa.',
    );
    session.lockRetryAttempts = 0;
    return;
  }
  session.lockRetryAttempts += 1;
  const delay = Math.min(
    LOCK_RETRY_BASE_DELAY_MS * 2 ** (session.lockRetryAttempts - 1),
    LOCK_RETRY_MAX_DELAY_MS,
  );
  setTimeout(() => {
    initWhatsApp(organizationId).catch(() => undefined);
  }, delay).unref?.();
}

const WHATSAPP_STATUS_KEY_PREFIX = 'whatsapp:session-status';

async function persistStatusToRedis(organizationId: string, session: TenantSession): Promise<void> {
  try {
    await cacheConnection.set(
      `${WHATSAPP_STATUS_KEY_PREFIX}:${organizationId}`,
      JSON.stringify({ status: session.status, qr: session.currentQr }),
      'EX',
      // QR vive ~60s: connecting/qr com TTL de 24h serviria QR morto por um dia se o
      // processo dono morresse. TTL curto nesse estado; connected mantém 24h.
      session.status === 'connecting' || session.currentQr ? 180 : 60 * 60 * 24,
    );
  } catch (err: any) {
    logger.warn({ err, organizationId }, 'WhatsApp: falha ao espelhar status no Redis');
  }
}

function authFolderFor(organizationId: string): string {
  const safeId = organizationId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(process.cwd(), 'whatsapp_auth', safeId);
}

/**
 * Blueprint 45 Onda 1 (Agente 56): transporte Evolution API 2.3.8 atrás da mesma interface.
 * A flag `WHATSAPP_TRANSPORT=evolution` troca só o transporte (conectar/status/logout/enviar);
 * gates de domínio (opt-out, opt-in, janela), throttler anti-ban e circuit breaker continuam
 * neste serviço, antes/ao redor do transporte nos dois drivers. Default = Baileys embutido.
 */
function evolutionClientOrThrow(): EvolutionApiClient {
  const client = evolutionClientFromEnv();
  if (!client) {
    throw new AppError(
      'Transporte Evolution selecionado, mas EVOLUTION_API_URL/EVOLUTION_API_KEY não estão configurados.',
      503,
    );
  }
  return client;
}

/**
 * Eli R1: sem webhook configurado o envio Evolution funcionaria, mas o STOP inbound nunca
 * entraria — opt-out furado por configuração. Com `WHATSAPP_TRANSPORT=evolution`, URL e
 * segredo do webhook são obrigatórios: init e envio falham 503 antes de chamar a Evolution.
 * Com Baileys (default) nada muda.
 */
function evolutionWebhookConfigOrThrow(): { url: string; secret: string } {
  const url = process.env.EVOLUTION_WEBHOOK_URL?.trim();
  const secret = process.env.EVOLUTION_WEBHOOK_SECRET?.trim();
  if (!url || !secret) {
    throw new AppError(
      'Transporte Evolution selecionado, mas EVOLUTION_WEBHOOK_URL/EVOLUTION_WEBHOOK_SECRET não estão configurados — sem webhook o opt-out (STOP) não entra.',
      503,
    );
  }
  return { url, secret };
}

function mapEvolutionError(err: unknown, fallbackMessage: string): AppError {
  if (err instanceof AppError) return err;
  if (err instanceof EvolutionApiError) {
    if (err.status === 404) return new AppError('WhatsApp não está conectado.', 409);
    if (err.status === 422) {
      return new AppError('O número fornecido não está registrado no WhatsApp.', 422);
    }
    return new AppError(fallbackMessage, 502);
  }
  return new AppError(fallbackMessage, 502);
}

async function initWhatsAppEvolution(organizationId: string): Promise<void> {
  const session = getSession(organizationId);
  const client = evolutionClientOrThrow();
  const instanceName = evolutionInstanceName(organizationId);
  session.status = 'connecting';
  await persistStatusToRedis(organizationId, session);
  try {
    const webhook = evolutionWebhookConfigOrThrow();
    await circuitGuard.execute('whatsapp', () => client.createInstance(instanceName, webhook));
    // Instância pré-existente mantém o webhook antigo (create devolve created:false):
    // reaplicar sempre cobre rotação de URL/segredo e é idempotente (Eli R1).
    await circuitGuard.execute('whatsapp', () => client.setWebhook(instanceName, webhook));
    const state = await circuitGuard.execute('whatsapp', () =>
      client.connectionState(instanceName),
    );
    if (state === 'open') {
      session.status = 'connected';
      session.currentQr = null;
      circuitGuard.recordSuccess('whatsapp');
    } else {
      const { qr } = await circuitGuard.execute('whatsapp', () => client.connect(instanceName));
      session.status = 'connecting';
      session.currentQr = qr;
    }
    await persistStatusToRedis(organizationId, session);
    whatsappEvents.emit('status', { organizationId, status: session.status });
  } catch (err: any) {
    session.status = 'disconnected';
    session.currentQr = null;
    await persistStatusToRedis(organizationId, session);
    if (err instanceof CircuitOpenError) {
      throw new AppError(
        'WhatsApp temporariamente indisponível — novas tentativas serão retomadas automaticamente em instantes.',
        503,
      );
    }
    circuitGuard.recordFailure('whatsapp', err);
    logger.error({ organizationId }, 'WhatsApp (Evolution): falha ao inicializar instância.');
    throw mapEvolutionError(err, 'Não foi possível conectar o WhatsApp agora (Evolution).');
  }
}

export async function initWhatsApp(rawOrganizationId: string) {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) throw new AppError('organizationId é obrigatório.', 400);
  if (isEvolutionTransportEnabled()) {
    await initWhatsAppEvolution(organizationId);
    return;
  }
export async function initWhatsApp(organizationId: string): Promise<void> {
  const session = getSession(organizationId);
  if (session.status === 'connected') return;
  // Dedupe de connect concorrente por tenant: sem isto, dois comandos simultâneos com
  // status 'connecting' criavam dois WASockets para a mesma organização (o segundo
  // sobrescrevia session.sock e vazava o primeiro, cujos handlers ainda alteravam
  // status/lock da sessão nova).
  if (session.initPromise) return session.initPromise;
  const promise = initWhatsAppInternal(organizationId, session).finally(() => {
    if (session.initPromise === promise) session.initPromise = null;
  });
  session.initPromise = promise;
  return promise;
}

async function initWhatsAppInternal(organizationId: string, session: TenantSession): Promise<void> {
  if (session.status === 'connected') return;

  // Posse exclusiva do WASocket por organização entre réplicas. Se já detemos a trava (ex.:
  // reconexão automática após um `close` recuperável na mesma réplica), não tentamos readquirir
  // — um SET NX contra a própria chave que já detemos falharia (contended) e nos faria desistir
  // de reconectar por engano.
  if (!session.lock?.acquired) {
    const lock = await acquireDistributedLock(
      sessionLockKey(organizationId),
      WHATSAPP_LOCK_TTL_SECONDS,
    );
    if (!lock.acquired) {
      logger.warn(
        { organizationId, reason: lock.reason },
        'WhatsApp: outra réplica já detém a trava da sessão desta organização; conexão NÃO será aberta aqui para evitar WASocket duplicado.',
      );
      session.status = 'disconnected';
      await persistStatusToRedis(organizationId, session);
      scheduleLockRetry(organizationId, session);
      return;
    }
    session.lock = lock;
    session.lockRetryAttempts = 0;
    startLockHeartbeat(organizationId, session);
  }

  session.status = 'connecting';
  await persistStatusToRedis(organizationId, session);
  const authFolder = authFolderFor(organizationId);

  let sock: WASocket;
  let saveCreds: () => Promise<void>;
  try {
    if (fs.existsSync(authFolder)) {
      fs.rmSync(authFolder, { recursive: true, force: true });
    }

    // useRedisAuthState não é um hook React — é uma função de infra (Baileys/Redis) cujo nome
    // começa com "use" por coincidência.
    // biome-ignore lint/correctness/useHookAtTopLevel: ver comentário acima
    const authState = await useRedisAuthState(cacheConnection, organizationId);
    saveCreds = authState.saveCreds;
    const { version } = await withTimeout(fetchLatestBaileysVersion(), 15_000);

    sock = makeWASocket({
      auth: authState.state,
      version,
      printQRInTerminal: false,
      browser: Browsers.macOS('Desktop'),
      syncFullHistory: false,
      logger: pino({ level: 'silent' }) as unknown as WASocketLogger,
    });
  } catch (err: any) {
    session.status = 'disconnected';
    await persistStatusToRedis(organizationId, session);
    await releaseSessionLock(organizationId, session);
    // MEL-42: falha ao subir o socket/estado de auth = sinal de saúde do provedor WhatsApp
    // para o circuitGuard compartilhado (observabilidade + fail-fast nos envios).
    circuitGuard.recordFailure('whatsapp', err);
    logger.error({ err, organizationId }, 'WhatsApp: falha ao inicializar sessão.');
    throw err;
  }
  session.sock = sock;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    // Handler de socket substituído (reconexão/logout) não pode alterar a sessão atual.
    if (session.sock !== sock) return;
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      session.currentQr = await qrcode.toDataURL(qr);
      await persistStatusToRedis(organizationId, session);
      whatsappEvents.emit('qr', { organizationId, qr: session.currentQr });
    }

    if (connection === 'close') {
      const shouldReconnect =
        (lastDisconnect?.error as Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
      session.status = 'disconnected';
      session.currentQr = null;
      await persistStatusToRedis(organizationId, session);
      if (shouldReconnect && session.reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
        // Ainda vamos reconectar nesta mesma réplica — mantemos a trava e o heartbeat
        // vivos (não é uma perda de posse, é o mesmo dono reabrindo o socket).
        session.reconnectAttempts += 1;
        const delay = Math.min(
          RECONNECT_BASE_DELAY_MS * 2 ** (session.reconnectAttempts - 1),
          RECONNECT_MAX_DELAY_MS,
        );
        setTimeout(() => {
          initWhatsApp(organizationId).catch(() => undefined);
        }, delay);
      } else {
        // Desistimos de vez (logout definitivo ou esgotamos as tentativas de reconexão
        // automática): liberamos a trava explicitamente para permitir failover imediato de
        // outra réplica, em vez de depender só do TTL expirar.
        await releaseSessionLock(organizationId, session);
        if (!shouldReconnect) {
          const keys = await cacheConnection.keys(`wa-auth:${organizationId}:*`);
          if (keys.length > 0) await cacheConnection.del(...keys);
        }
      }
      whatsappEvents.emit('status', { organizationId, status: session.status });
    } else if (connection === 'open') {
      session.status = 'connected';
      session.currentQr = null;
      session.reconnectAttempts = 0;
      // MEL-42: socket aberto = provedor WhatsApp saudável — fecha o circuito compartilhado.
      circuitGuard.recordSuccess('whatsapp');
      await persistStatusToRedis(organizationId, session);
      whatsappEvents.emit('status', { organizationId, status: session.status });
    }
  });

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (session.sock !== sock) return;
    if (type !== 'notify' && type !== 'append') return;
    await requestContext.run({ tenantId: organizationId }, async () => {
      for (const message of messages) {
        if (!message.key.id) continue;
        try {
          await persistWhatsAppMessage({
            organizationId,
            waMessageId: message.key.id,
            direction: message.key.fromMe ? 'outbound' : 'inbound',
            remoteJid: message.key.remoteJid,
            body: extractMessageText(message),
          });
        } catch (error: any) {
          logger.error({ err: error, organizationId }, 'Falha ao persistir mensagem de WhatsApp.');
          // Achado real (auditoria de release-readiness, integration-audit): sem isto, uma falha
          // de persistência aqui (ex.: blip de banco) descartava a mensagem recebida do lead sem
          // nenhum rastro consultável depois — Baileys não redelivera o evento, e não há
          // fila/retry para mensagens inbound (diferente do envio, que já passa por BullMQ com
          // `attempts:3`). Reaproveita o mesmo mecanismo de dead-letter dos workers de fila (
          // `bitrixSync.worker.ts` etc.) para tornar a perda investigável e reprocessável
          // manualmente, mesmo não sendo um job de fila de verdade.
          await recordDeadLetter({
            queue: 'whatsapp-inbound',
            jobId: message.key.id,
            jobName: 'persistWhatsAppMessage',
            organizationId,
            attemptsMade: 1,
            error,
            data: { remoteJid: message.key.remoteJid, fromMe: message.key.fromMe },
          });
        }
      }
    });
  });
}

/**
 * Espelha no Redis o status/QR vindos do webhook da Evolution (CONNECTION_UPDATE /
 * QRCODE_UPDATED), no mesmo formato que a UI já consome via `getWhatsAppStatus`.
 */
export async function recordEvolutionWhatsAppStatus(
  organizationId: string,
  status: TenantSession['status'],
  qr: string | null,
): Promise<void> {
  const session = getSession(organizationId);
  session.status = status;
  session.currentQr = status === 'connected' ? null : qr;
  await persistStatusToRedis(organizationId, session);
  whatsappEvents.emit('status', { organizationId, status: session.status });
}

export async function getWhatsAppStatus(rawOrganizationId: string) {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) return { status: 'disconnected' as const, qr: null };
  if (isEvolutionTransportEnabled()) {
    const session = getSession(organizationId);
    try {
      const client = evolutionClientOrThrow();
      const state = await client.connectionState(evolutionInstanceName(organizationId));
      if (state === 'open') {
        session.status = 'connected';
        session.currentQr = null;
      } else if (state === 'connecting') {
        session.status = 'connecting';
        // QR vigente vem do espelho no Redis (webhook QRCODE_UPDATED / init), como no Baileys.
        try {
          const raw = await cacheConnection.get(`${WHATSAPP_STATUS_KEY_PREFIX}:${organizationId}`);
          session.currentQr = raw ? (JSON.parse(raw).qr ?? null) : session.currentQr;
        } catch {
          // mantém o QR local; status não pode cair por falha de leitura do espelho
        }
      } else {
        session.status = 'disconnected';
        session.currentQr = null;
      }
      await persistStatusToRedis(organizationId, session);
      return { status: session.status, qr: session.currentQr };
    } catch (err: any) {
      // Evolution inacessível/não configurada: devolve o último estado conhecido em vez de
      // inventar "connected" — e nunca mascara a falha como sucesso.
      logger.warn({ organizationId }, 'WhatsApp (Evolution): falha ao consultar status');
      if (err instanceof AppError && err.statusCode === 503) {
        return { status: 'disconnected' as const, qr: null };
      }
      return { status: session.status, qr: session.currentQr };
    }
  }
  try {
    const raw = await cacheConnection.get(`${WHATSAPP_STATUS_KEY_PREFIX}:${organizationId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as { status: TenantSession['status']; qr: string | null };
      return { status: parsed.status, qr: parsed.qr };
    }
  } catch (err: any) {
    logger.warn(
      { err, organizationId },
      'WhatsApp: falha ao ler status do Redis, usando estado local',
    );
  }
  const session = getSession(organizationId);
  return { status: session.status, qr: session.currentQr };
}

export async function logoutWhatsApp(rawOrganizationId: string) {
  const organizationId = cleanCopyId(rawOrganizationId);
  if (!organizationId) return;
  if (isEvolutionTransportEnabled()) {
    const session = getSession(organizationId);
    try {
      const client = evolutionClientOrThrow();
      await client.logout(evolutionInstanceName(organizationId));
    } catch (err: any) {
      // Instância inexistente (404) já é "desconectado"; outro erro precisa ficar visível.
      if (!(err instanceof EvolutionApiError && err.status === 404)) {
        throw mapEvolutionError(err, 'Não foi possível desconectar o WhatsApp agora (Evolution).');
      }
    }
    session.status = 'disconnected';
    session.currentQr = null;
    await persistStatusToRedis(organizationId, session);
    return;
export async function logoutWhatsApp(organizationId: string) {
  // organizationId entra em padrão KEYS `wa-auth:<org>:*`: curinga/':' aqui apagaria
  // auth de OUTROS tenants. Fail-closed antes de qualquer acesso ao Redis.
  if (!/^[A-Za-z0-9_-]+$/.test(organizationId)) {
    throw new AppError('organizationId inválido para a sessão do WhatsApp.', 400);
  }
  const session = sessions.get(organizationId);
  if (!session?.sock) {
    // Verdade de desconexão: sem socket local, o job NÃO pode concluir com sucesso
    // silencioso se outra réplica detém a sessão (status connected/connecting no
    // Redis) — quem deve desconectar é a dona do socket. Sem sessão ativa em lugar
    // nenhum, o logout é idempotente: limpa auth/status residuais e conclui.
    const remote = await getWhatsAppStatus(organizationId);
    if (remote.status === 'connected' || remote.status === 'connecting') {
      throw new AppError(
        'Sessão do WhatsApp ativa em outra réplica; desconexão deve ser executada pela réplica dona do socket.',
        409,
      );
    }
    const keys = await cacheConnection.keys(`wa-auth:${organizationId}:*`);
    if (keys.length > 0) await cacheConnection.del(...keys);
    const local = getSession(organizationId);
    local.status = 'disconnected';
    local.currentQr = null;
    await persistStatusToRedis(organizationId, local);
    return;
  }
  try {
    await session.sock.logout();
  } finally {
    // Mesmo se o logout remoto falhar, a sessão local não pode seguir "connected"
    // com credenciais válidas no Redis.
    session.sock = null;
    session.status = 'disconnected';
    session.currentQr = null;
    session.reconnectAttempts = MAX_RECONNECT_ATTEMPTS;
    await releaseSessionLock(organizationId, session);
    const keys = await cacheConnection.keys(`wa-auth:${organizationId}:*`);
    if (keys.length > 0) await cacheConnection.del(...keys);
    await persistStatusToRedis(organizationId, session);
  }
}

export async function shutdownWhatsAppSessions(): Promise<void> {
  await Promise.allSettled(
    [...sessions.entries()].map(async ([organizationId, session]) => {
      session.reconnectAttempts = MAX_RECONNECT_ATTEMPTS;
      session.status = 'disconnected';
      session.currentQr = null;
      // Shutdown gracioso (requisito 4): libera a trava explicitamente em vez de deixar o
      // TTL expirar, para que outra réplica assuma a sessão sem esperar o TTL inteiro.
      await releaseSessionLock(organizationId, session);
      const sock = session.sock;
      session.sock = null;
      if (sock) {
        try {
          sock.end(new Error('process shutdown'));
        } catch (err: any) {
          logger.warn({ err, organizationId }, 'WhatsApp: erro ao fechar socket no shutdown');
        }
      }
      await persistStatusToRedis(organizationId, session);
    }),
  );
}

/**
 * Política centralizada de consentimento (decisão Marcelo 17/12/2026, R626-2): OBRIGATÓRIA
 * em todos os caminhos — manual, Copiloto/aiPendingAction, automações, retries e
 * reprocessamentos. Nenhum perfil ignora; aprovação humana não substitui o consentimento
 * do destinatário. Validada imediatamente antes do envio e também antes de enfileirar
 * (o worker revalida ao consumir, então STOP posterior bloqueia o já enfileirado).
 * Indisponibilidade do serviço de consentimento = fail-closed.
 */
async function assertWhatsAppConsentPolicy(
  organizationId: string,
  number: string,
  context?: SendWhatsAppMessageContext,
): Promise<void> {
  let blocked: boolean;
  let consented: boolean;
  try {
    blocked = await requestContext.run({ tenantId: organizationId }, () =>
      isOptedOut(
        prismaOptOutRepository,
        organizationId,
        {
          leadId: context?.leadId ?? null,
          email: context?.email ?? null,
          phoneE164: toE164BR(number),
        },
        'whatsapp',
      ),
    );
    consented = await requestContext.run({ tenantId: organizationId }, () =>
      hasWhatsAppOptIn(organizationId, {
        leadId: context?.leadId ?? null,
        phoneE164: toE164BR(number),
      }),
    );
  } catch (err) {
    logger.error(
      { err, organizationId },
      '[whatsapp] Serviço de consentimento indisponível — envio bloqueado (fail-closed).',
    );
    throw new AppError(
      'Envio de WhatsApp bloqueado: não foi possível verificar o consentimento do destinatário. Tente novamente em instantes.',
      503,
    );
  }
  if (blocked) {
    logger.info(
      { organizationId, leadId: context?.leadId ?? null },
      '[whatsapp] Envio bloqueado por opt-out do destinatário — mensagem NÃO enviada (skipped).',
    );
    throw new AppError(
      'Destinatário optou por não receber mensagens (opt-out registrado). Não envie novamente; regularize apenas com nova manifestação do titular.',
      409,
    );
  }
  if (!consented) {
    logger.info(
      { organizationId, leadId: context?.leadId ?? null },
      '[whatsapp] Envio bloqueado: destinatário sem consentimento opt-in de WhatsApp registrado.',
    );
    throw new AppError(
      'Envio de WhatsApp bloqueado: destinatário não possui consentimento opt-in registrado. Registre a evidência da manifestação do titular antes de enviar.',
      409,
    );
  }
}

export async function sendWhatsAppMessage(
  rawOrganizationId: string,
  rawNumber: string,
  rawText: string,
  rawButtons?: string[],
  rawContext?: SendWhatsAppMessageContext,
) {
  const organizationId = cleanCopyId(rawOrganizationId);
  // Sem tenant real não há prova de elegibilidade: erro visível, nunca
  // enfileirar/enviar consultando tenant fantasma ou só-invisível.
  if (!organizationId) throw new AppError('organizationId é obrigatório.', 400);
  const number = cleanCopyId(rawNumber);
  if (!number || !/\d/.test(number)) throw new AppError('Número de WhatsApp inválido.', 400);
  const text = cleanCopyText(rawText);
  if (!text.trim()) throw new AppError('Texto da mensagem é obrigatório.', 400);
  const buttons = rawButtons
    ?.map((button) => cleanCopyText(button))
    .filter((button) => button.trim());
  const context: SendWhatsAppMessageContext | undefined = rawContext
    ? {
        ...rawContext,
        leadId: cleanCopyId(rawContext.leadId),
        email: cleanCopyId(rawContext.email)?.toLowerCase() ?? null,
      }
    : undefined;
  const evolution = isEvolutionTransportEnabled();
  // Eli R1: fail-closed antes de enfileirar ou chamar a Evolution (ver evolutionWebhookConfigOrThrow).
  if (evolution) evolutionWebhookConfigOrThrow();
export type WhatsAppSendReceipt =
  | { status: 'queued'; jobId: string; correlationId: string }
  | { status: 'sent'; providerMessageId: string };

async function sendWhatsAppMessageInternal(
  organizationId: string,
  number: string,
  text: string,
  buttons?: string[],
  context?: SendWhatsAppMessageContext,
): Promise<WhatsAppSendReceipt> {
  const session = sessions.get(organizationId);

  // RUN-007b (Sprint 02/Onda 14): o gate original comparava `NODE_ENV === 'production'`
  // (string exata) — em qualquer ambiente que não usasse esse valor exato (staging, homolog,
  // ou simplesmente uma env var diferente), uma réplica web sem socket local caía direto no
  // AppError abaixo em vez de usar o broker, mesmo sendo tecnicamente uma "réplica web sem
  // WASocket" (o cenário exato que o broker existe para resolver). O sinal correto é
  // `isDedicatedWorkerProcess`: só o worker dedicado é dono do WASocket de verdade — qualquer
  // outro processo (web, em qualquer ambiente) sem sessão local deve enfileirar via broker.
  // `context?.fromWorker` garante defesa em profundidade: o próprio consumer da fila nunca
  // reenfileira recursivamente um job `send` quando a sessão estiver desconectada.
  // Com Evolution o caminho via fila permanece (contrato de rota/idempotência intactos);
  // quem executa o job chama a Evolution por HTTP em vez do socket local.
  if (
    !isDedicatedWorkerProcess &&
    !context?.fromWorker &&
    (evolution || !session?.sock || session.status !== 'connected')
  ) {
    await assertWhatsAppConsentPolicy(organizationId, number, context);
    await enqueueWhatsAppCommand({
    const enqueued = await enqueueWhatsAppCommand({
      type: 'send',
      organizationId,
      number,
      text,
      buttons,
      context,
    });
    // Verdade de envio: enfileirado NÃO é enviado. O recibo distingue os dois estados
    // para o caller não gravar 'sent' sem providerMessageId.
    return {
      status: 'queued',
      jobId: enqueued?.jobId ?? '',
      correlationId: enqueued?.correlationId ?? context?.correlationId ?? '',
    };
  }

  // Gates de domínio ANTES de qualquer chamada ao transporte, nos dois drivers
  // (Blueprint 45 Onda 1): opt-out, opt-in e janela comercial são regra do Birthub e
  // bloqueiam sem depender de sessão viva. Mudança observável vs. ordem anterior no
  // Baileys (antes "não conectado" 409 saía antes dos gates) — registrada na especificação
  // do lote e coberta por teste; o bloqueio em si não muda.
  if (!context?.skipOptOutCheck) {
    const blocked = await requestContext.run({ tenantId: organizationId }, () =>
      isOptedOut(
        prismaOptOutRepository,
        organizationId,
        {
          leadId: context?.leadId ?? null,
          email: context?.email ?? null,
          phoneE164: toE164BR(number),
        },
        'whatsapp',
      ),
    );
    if (blocked) {
      logger.info(
        { organizationId, leadId: context?.leadId ?? null },
        '[whatsapp] Envio bloqueado por opt-out do destinatário — mensagem NÃO enviada (skipped).',
      );
      throw new AppError('Destinatário optou por não receber mensagens (opt-out registrado).', 409);
    }
  }

  // PEND-135: consentimento opt-in do titular — ver comentário em
  // `SendWhatsAppMessageContext.requireOptInConsent`. Fail-closed: sem contato resolvível ou
  // sem grant ativo, o envio é bloqueado antes de qualquer chamada ao transporte.
  if (context?.requireOptInConsent) {
    const consented = await requestContext.run({ tenantId: organizationId }, () =>
      hasWhatsAppOptIn(organizationId, {
        leadId: context?.leadId ?? null,
        phoneE164: toE164BR(number),
      }),
    );
    if (!consented) {
      logger.info(
        { organizationId, leadId: context?.leadId ?? null },
        '[whatsapp] Envio bloqueado: destinatário sem consentimento opt-in de WhatsApp registrado (PEND-135).',
      );
      throw new AppError(
        'Envio de WhatsApp bloqueado: destinatário não possui consentimento opt-in registrado.',
        409,
      );
    }
  }
  if (!session?.sock || session.status !== 'connected') {
    throw new AppError('WhatsApp não está conectado.', 409);
  await assertWhatsAppConsentPolicy(organizationId, number, context);

  // ONDA-022/P1-01b: janela de silêncio por destinatário — ver comentário em
  // `SendWhatsAppMessageContext.enforceBusinessWindow`. Import dinâmico do prisma de propósito:
  // o client estendido (src/lib/prisma.ts) instancia Pool/valida env no module load e este
  // arquivo é importado por testes de unidade que não exercitam este caminho.
  if (context?.enforceBusinessWindow && context?.leadId) {
    const { prisma } = await import('../../../lib/prisma.js');
    const lead = await prisma.lead.findFirst({
      where: { id: context.leadId, organizationId },
      select: {
        customFields: true,
        company: { select: { state: true } },
      },
    });
    const customFields =
      lead?.customFields && typeof lead.customFields === 'object'
        ? Object.fromEntries(
            Object.entries(lead.customFields as Record<string, unknown>).flatMap(([key, value]) => {
              const cleaned = cleanCopyId(key);
              return cleaned ? [[cleaned, value]] : [];
            }),
          )
        : null;
    const customTimeZone = customFields?.timezone;
    const recipientTimeZone = resolveBusinessTimeZone({
      explicitTimeZone: typeof customTimeZone === 'string' ? cleanCopyId(customTimeZone) : null,
      state: cleanCopyId(lead?.company?.state),
    });
    if (!isWithinCadenceBusinessWindow(new Date(), recipientTimeZone)) {
      logger.info(
        {
          organizationId,
          leadId: context.leadId,
          recipientTimeZone,
        },
        '[whatsapp] Envio bloqueado: fora da janela comercial do destinatário (09h–18h seg–sex no fuso resolvido).',
      );
      throw new AppError(
        'Envio de WhatsApp bloqueado: fora do horário comercial permitido para o destinatário.',
        409,
      );
    }
  }

  let finalMessage = text;
  if (buttons && buttons.length > 0) {
    finalMessage += `\n\n${buttons.map((b, i) => `[${i + 1}] ${b}`).join('\n')}`;
  }
  const digits = number.replace(/\D/g, '');

  if (evolution) {
    const client = evolutionClientOrThrow();
    const instanceName = evolutionInstanceName(organizationId);
    try {
      const state = await circuitGuard.execute('whatsapp', () =>
        client.connectionState(instanceName),
      );
      if (state !== 'open') {
        throw new AppError('WhatsApp não está conectado.', 409);
      }
      const numbers = await circuitGuard.execute('whatsapp', () =>
        client.whatsappNumbers(instanceName, [digits]),
      );
      if (!numbers[0]?.exists) {
        throw new AppError('O número fornecido não está registrado no WhatsApp.', 422);
      }
    } catch (err: any) {
      if (err instanceof AppError) throw err;
      if (err instanceof CircuitOpenError) {
        logger.warn({ organizationId }, '[whatsapp] Circuit breaker aberto — envio fail-fast');
        throw new AppError(
          'WhatsApp temporariamente indisponível — novas tentativas serão retomadas automaticamente em instantes.',
          503,
        );
      }
      logger.warn({ organizationId }, '[whatsapp] Falha ao verificar número na Evolution');
      throw mapEvolutionError(
        err,
        'Não foi possível verificar esse número no WhatsApp agora (timeout ou falha de conexão).',
      );
    }

    // Anti-ban (B-08, Agente 56): mesmo throttler serializado por organização do Baileys —
    // a Evolution não substitui a regra do Birthub.
    await whatsAppAntiBanThrottler.throttle(organizationId);
    try {
      await client.sendPresence(instanceName, digits);
    } catch {
      // Presença é cosmética — uma falha aqui nunca pode impedir o envio da mensagem em si.
      logger.warn({ organizationId }, '[whatsapp] Falha ao enviar presença (Evolution)');
    }

    try {
      await circuitGuard.execute('whatsapp', () =>
        client.sendText(instanceName, digits, finalMessage),
      );
    } catch (err: any) {
      if (err instanceof CircuitOpenError) {
        logger.warn({ organizationId }, '[whatsapp] Circuit breaker aberto — envio fail-fast');
        throw new AppError(
          'WhatsApp temporariamente indisponível — novas tentativas serão retomadas automaticamente em instantes.',
          503,
        );
      }
      logger.warn({ organizationId }, '[whatsapp] Falha ao enviar mensagem via Evolution');
      throw mapEvolutionError(
        err,
        'Não foi possível enviar a mensagem agora (timeout ou falha de conexão).',
      );
    }
    return true;
  }

  if (!session?.sock || session.status !== 'connected') {
    throw new AppError('WhatsApp não está conectado.', 409);
  }

  const sock = session.sock;
  let formattedNumber = digits;
  if (!formattedNumber.endsWith('@s.whatsapp.net')) {
    formattedNumber = `${formattedNumber}@s.whatsapp.net`;
  }

  let results: Awaited<ReturnType<WASocket['onWhatsApp']>>;
  try {
    // MEL-42: circuit breaker compartilhado — com o circuito 'whatsapp' aberto, falhamos
    // rápido (sem queimar o timeout de 15s do Baileys) enquanto o provedor está instável.
    results = await circuitGuard.execute('whatsapp', () =>
      withTimeout(sock.onWhatsApp(formattedNumber), BAILEYS_CALL_TIMEOUT_MS),
    );
  } catch (err: any) {
    if (err instanceof CircuitOpenError) {
      logger.warn({ organizationId }, '[whatsapp] Circuit breaker aberto — envio fail-fast');
      throw new AppError(
        'WhatsApp temporariamente indisponível — novas tentativas serão retomadas automaticamente em instantes.',
        503,
      );
    }
    logger.warn(
      { err, organizationId },
      '[whatsapp] Falha/timeout ao verificar número no WhatsApp',
    );
    throw new AppError(
      'Não foi possível verificar esse número no WhatsApp agora (timeout ou falha de conexão).',
      502,
    );
  }
  const result = results?.[0];
  if (!result?.exists) {
    throw new AppError('O número fornecido não está registrado no WhatsApp.', 422);
  }

  // Anti-ban (B-08, Agente 56): delay humanizado serializado por organização antes do disparo
  // + sinal de "digitando..." — sem isso, envios em rajada via Baileys têm perfil robótico e o
  // número arrisca bloqueio. O throttler é no-op no 1º disparo da org e serializa chamadas
  // concorrentes da MESMA org (ver WhatsAppAntiBanThrottler); orgs diferentes seguem paralelas.
  // Cobre tanto o envio direto do worker quanto o reenviado via fila — todos convergem aqui.
  await whatsAppAntiBanThrottler.throttle(organizationId);
  try {
    await withTimeout(sock.sendPresenceUpdate('composing', result.jid), BAILEYS_CALL_TIMEOUT_MS);
  } catch (err: any) {
    // Presença é cosmética — uma falha aqui nunca pode impedir o envio da mensagem em si.
    logger.warn({ err, organizationId }, '[whatsapp] Falha ao enviar presença (composing)');
  }

  let providerMessageId = '';
  try {
    // MEL-42: mesmo circuit breaker 'whatsapp' — sendMessage é a operação que de fato consome
    // o socket; falhas consecutivas aqui (além das de onWhatsApp/init) abrem o circuito.
    // Idempotência de retry: o job da fila carrega correlationId estável entre tentativas;
    // derivar o messageId dele faz o retry pós-timeout reusar o MESMO ID no WhatsApp em
    // vez de gerar uma segunda mensagem. Sem correlationId, o Baileys gera o ID.
    const deterministicMessageId = context?.correlationId
      ? createHash('sha256')
          .update(`${organizationId}:${context.correlationId}`)
          .digest('hex')
          .slice(0, 32)
          .toUpperCase()
      : undefined;
    const sentMessage = await circuitGuard.execute('whatsapp', () =>
      withTimeout(
        sock.sendMessage(
          result.jid,
          { text: finalMessage },
          deterministicMessageId ? { messageId: deterministicMessageId } : undefined,
        ),
        BAILEYS_CALL_TIMEOUT_MS,
      ),
    );
    providerMessageId = sentMessage?.key?.id ?? '';
    if (!providerMessageId) {
      // Sem confirmação do provedor não há verdade de envio: falha observável (retry/DLQ
      // decidem), nunca sucesso silencioso.
      throw new AppError('WhatsApp não confirmou o envio da mensagem.', 502);
    }
  } catch (err: any) {
    if (err instanceof CircuitOpenError) {
      logger.warn({ organizationId }, '[whatsapp] Circuit breaker aberto — envio fail-fast');
      throw new AppError(
        'WhatsApp temporariamente indisponível — novas tentativas serão retomadas automaticamente em instantes.',
        503,
      );
    }
    logger.warn({ err, organizationId }, '[whatsapp] Falha/timeout ao enviar mensagem');
    throw new AppError(
      'Não foi possível enviar a mensagem agora (timeout ou falha de conexão).',
      502,
    );
  }
  return { status: 'sent', providerMessageId };
}

/** Recibo honesto: 'queued' (broker) × 'sent' (confirmado pelo provedor). */
export async function sendWhatsAppMessageWithReceipt(
  organizationId: string,
  number: string,
  text: string,
  buttons?: string[],
  context?: SendWhatsAppMessageContext,
): Promise<WhatsAppSendReceipt> {
  return sendWhatsAppMessageInternal(organizationId, number, text, buttons, context);
}

/**
 * @deprecated Retorna true tanto para enfileirado quanto para enviado — caller que
 * registra prova de envio deve usar sendWhatsAppMessageWithReceipt.
 */
export async function sendWhatsAppMessage(
  organizationId: string,
  number: string,
  text: string,
  buttons?: string[],
  context?: SendWhatsAppMessageContext,
): Promise<boolean> {
  await sendWhatsAppMessageInternal(organizationId, number, text, buttons, context);
  return true;
}
