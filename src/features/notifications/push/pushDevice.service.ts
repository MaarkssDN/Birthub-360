import { createHash } from 'node:crypto';
import { decryptField, encryptField } from '../../../lib/crypto/secretFields.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';

/**
 * Registro de device tokens de push (FIX-PUSH-MOBILE-20261215, Agente 84 — Pia).
 *
 * Recorte seguro: só o registro por tenant/usuário. NÃO envia push — FCM/APNS exigem
 * credencial/serviço externo (ver docs/mobile/PUSH-DEEP-LINK-EXTERNAL-REQUIREMENTS.md)
 * e nenhum estado aqui afirma entrega.
 *
 * Invariantes:
 * - organizationId/userId vêm SEMPRE da autenticação (rota), nunca do body.
 * - Token é credencial do dispositivo: gravado cifrado (enc:v1, secretFields) e
 *   localizado por hash SHA-256; nunca devolvido em listagem nem logado.
 * - tokenHash é único global: o mesmo aparelho não pode estar registrado para dois
 *   donos. Re-registro pelo mesmo dono atualiza lastSeenAt (rotação idempotente);
 *   token de outro dono retorna conflito genérico, sem revelar quem é o dono —
 *   o cliente deve desregistrar no logout antes de outro usuário entrar no aparelho.
 */

export type PushPlatform = 'android' | 'ios' | 'web';

export interface RegisterPushDeviceInput {
  organizationId: string;
  userId: string;
  platform: PushPlatform;
  token: string;
  appVersion?: string | null;
  enabled?: boolean;
  showBodyOnLockScreen?: boolean;
  quietHours?: QuietHours | null;
  disabledKinds?: string[];
  /** Token anterior do mesmo aparelho (rotação): removido se pertencer ao mesmo dono. */
  previousToken?: string | null;
}

export interface QuietHours {
  startHour: number;
  endHour: number;
  utcOffsetMinutes: number;
}

export interface PushDeviceSummary {
  id: string;
  platform: string;
  appVersion: string | null;
  enabled: boolean;
  showBodyOnLockScreen: boolean;
  quietHours: QuietHours | null;
  disabledKinds: string[];
  createdAt: Date;
  lastSeenAt: Date;
}

export function validateQuietHours(value: QuietHours | null | undefined): QuietHours | null {
  if (value == null) return null;
  const { startHour, endHour, utcOffsetMinutes } = value;
  const hourOk = (h: number) => Number.isInteger(h) && h >= 0 && h <= 23;
  if (
    !hourOk(startHour) ||
    !hourOk(endHour) ||
    !Number.isInteger(utcOffsetMinutes) ||
    utcOffsetMinutes < -720 ||
    utcOffsetMinutes > 840
  ) {
    throw new PushDeviceValidationError('quietHours inválido (horas 0–23, offset -720..840).');
  }
  return { startHour, endHour, utcOffsetMinutes };
}

export const PUSH_KINDS: ReadonlySet<string> = new Set(['Info', 'Success', 'Warning', 'Alert']);

export function validateDisabledKinds(value: string[] | undefined): string[] {
  if (!value) return [];
  const kinds = [...new Set(value)];
  if (kinds.some((kind) => !PUSH_KINDS.has(kind))) {
    throw new PushDeviceValidationError('disabledKinds deve conter só Info/Success/Warning/Alert.');
  }
  return kinds;
}

function quietColumns(q: QuietHours | null) {
  return {
    quietStartHour: q?.startHour ?? null,
    quietEndHour: q?.endHour ?? null,
    utcOffsetMinutes: q?.utcOffsetMinutes ?? null,
  };
}

export class PushDeviceConflictError extends Error {
  constructor() {
    super(
      'Este dispositivo já está registrado para outra conta. Faça logout da conta anterior neste aparelho e tente novamente.',
    );
    this.name = 'PushDeviceConflictError';
  }
}

export class PushDeviceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PushDeviceValidationError';
  }
}

const PLATFORMS: ReadonlySet<string> = new Set(['android', 'ios', 'web']);
const MIN_TOKEN_LENGTH = 16;
const MAX_TOKEN_LENGTH = 4096;
const MAX_DEVICES_PER_USER = 10;
/** Token sem uso por este período é considerado morto (LGPD: minimização/retenção). */
export const PUSH_DEVICE_RETENTION_DAYS = 180;

export function pushDeviceRetentionCutoff(now = new Date()): Date {
  return new Date(now.getTime() - PUSH_DEVICE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
}

export function hashPushToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function validateToken(token: unknown, platform?: PushPlatform): string {
  if (typeof token !== 'string') {
    throw new PushDeviceValidationError('token é obrigatório.');
  }
  const trimmed = token.trim();
  if (trimmed.length < MIN_TOKEN_LENGTH || trimmed.length > MAX_TOKEN_LENGTH) {
    throw new PushDeviceValidationError('token com tamanho inválido.');
  }
  if (platform === 'web') {
    // Web Push: subscription JSON com endpoint https e chaves p256dh/auth.
    let parsed: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    try {
      parsed = JSON.parse(trimmed) as typeof parsed;
    } catch {
      throw new PushDeviceValidationError('token web deve ser a subscription JSON do navegador.');
    }
    if (
      typeof parsed.endpoint !== 'string' ||
      !parsed.endpoint.startsWith('https://') ||
      typeof parsed.keys?.p256dh !== 'string' ||
      typeof parsed.keys?.auth !== 'string'
    ) {
      throw new PushDeviceValidationError('subscription web sem endpoint https/chaves válidas.');
    }
    return trimmed;
  }
  if (/\s/.test(trimmed)) {
    throw new PushDeviceValidationError('token com formato inválido.');
  }
  // FCM/APNS: charset restrito; rejeita lixo/JSON colado na plataforma errada.
  if (platform && !/^[A-Za-z0-9_\-:.]+$/.test(trimmed)) {
    throw new PushDeviceValidationError('token com formato inválido para a plataforma.');
  }
  return trimmed;
}

interface PushDeviceDelegate {
  findUnique(args: unknown): Promise<Record<string, unknown> | null>;
  findMany(args: unknown): Promise<Array<Record<string, unknown>>>;
  count(args: unknown): Promise<number>;
  create(args: unknown): Promise<Record<string, unknown>>;
  update(args: unknown): Promise<Record<string, unknown>>;
  deleteMany(args: unknown): Promise<{ count: number }>;
  updateMany(args: unknown): Promise<{ count: number }>;
}

/**
 * Delegate via cast até o client Prisma ser regenerado com o model PushDeviceToken
 * na integração (mesmo padrão de notification.service.ts para Setting). A migração
 * 20261215183000_push_device_tokens cria a tabela; sem ela, as rotas falham fechado.
 */
function pushDeviceDelegate(): PushDeviceDelegate {
  const delegate = (prisma as unknown as { pushDeviceToken?: PushDeviceDelegate }).pushDeviceToken;
  if (!delegate) {
    throw new Error(
      'PushDeviceToken indisponível: client Prisma sem o model (regenerar na integração).',
    );
  }
  return delegate;
}

function toSummary(row: Record<string, unknown>): PushDeviceSummary {
  return {
    id: String(row.id),
    platform: String(row.platform),
    appVersion: (row.appVersion as string | null) ?? null,
    enabled: row.enabled !== false,
    showBodyOnLockScreen: row.showBodyOnLockScreen === true,
    quietHours:
      typeof row.quietStartHour === 'number' &&
      typeof row.quietEndHour === 'number' &&
      typeof row.utcOffsetMinutes === 'number'
        ? {
            startHour: row.quietStartHour,
            endHour: row.quietEndHour,
            utcOffsetMinutes: row.utcOffsetMinutes,
          }
        : null,
    disabledKinds: Array.isArray(row.disabledKinds)
      ? (row.disabledKinds as string[]).filter((kind) => PUSH_KINDS.has(kind))
      : [],
    createdAt: row.createdAt as Date,
    lastSeenAt: row.lastSeenAt as Date,
  };
}

export class PushDeviceService {
  async register(input: RegisterPushDeviceInput): Promise<PushDeviceSummary> {
    if (!PLATFORMS.has(input.platform)) {
      throw new PushDeviceValidationError('platform deve ser android, ios ou web.');
    }
    const token = validateToken(input.token, input.platform);
    const quietHours =
      input.quietHours === undefined ? undefined : validateQuietHours(input.quietHours);
    const disabledKinds =
      input.disabledKinds === undefined ? undefined : validateDisabledKinds(input.disabledKinds);
    const tokenHash = hashPushToken(token);
    const delegate = pushDeviceDelegate();
    const now = new Date();

    const existing = await delegate.findUnique({ where: { tokenHash } });
    if (existing) {
      if (existing.organizationId !== input.organizationId || existing.userId !== input.userId) {
        // Não revela o dono; RLS também pode ocultar a linha de outro tenant, caso em
        // que o create abaixo bate no unique e cai no mesmo conflito genérico.
        throw new PushDeviceConflictError();
      }
      const updated = await delegate.update({
        where: { tokenHash },
        data: {
          platform: input.platform,
          appVersion: input.appVersion ?? null,
          ...(typeof input.enabled === 'boolean' ? { enabled: input.enabled } : {}),
          ...(typeof input.showBodyOnLockScreen === 'boolean'
            ? { showBodyOnLockScreen: input.showBodyOnLockScreen }
            : {}),
          ...(quietHours !== undefined ? quietColumns(quietHours) : {}),
          ...(disabledKinds !== undefined ? { disabledKinds } : {}),
          lastSeenAt: now,
        },
      });
      await this.removePreviousToken(input, tokenHash);
      return toSummary(updated);
    }

    // Retenção: dispositivos do próprio dono sem uso há 180+ dias saem antes do
    // limite de 10, para aparelho trocado não bloquear registro legítimo.
    await delegate.deleteMany({
      where: {
        organizationId: input.organizationId,
        userId: input.userId,
        lastSeenAt: { lt: pushDeviceRetentionCutoff(now) },
      },
    });
    const deviceCount = await delegate.count({
      where: { organizationId: input.organizationId, userId: input.userId },
    });
    if (deviceCount >= MAX_DEVICES_PER_USER) {
      throw new PushDeviceValidationError(
        `Limite de ${MAX_DEVICES_PER_USER} dispositivos por usuário atingido. Remova um dispositivo antigo.`,
      );
    }

    try {
      const created = await delegate.create({
        data: {
          organizationId: input.organizationId,
          userId: input.userId,
          platform: input.platform,
          tokenHash,
          tokenEncrypted: encryptField(token),
          appVersion: input.appVersion ?? null,
          enabled: input.enabled ?? true,
          showBodyOnLockScreen: input.showBodyOnLockScreen ?? false,
          ...quietColumns(quietHours ?? null),
          disabledKinds: disabledKinds ?? [],
          lastSeenAt: now,
        },
      });
      await this.removePreviousToken(input, tokenHash);
      return toSummary(created);
    } catch (err) {
      if ((err as { code?: string })?.code === 'P2002') {
        throw new PushDeviceConflictError();
      }
      throw err;
    }
  }

  private async removePreviousToken(
    input: RegisterPushDeviceInput,
    currentTokenHash: string,
  ): Promise<void> {
    if (!input.previousToken) return;
    const previousHash = hashPushToken(validateToken(input.previousToken));
    if (previousHash === currentTokenHash) return;
    // Escopado ao dono: rotação nunca apaga token de outro usuário/tenant.
    await pushDeviceDelegate().deleteMany({
      where: {
        tokenHash: previousHash,
        organizationId: input.organizationId,
        userId: input.userId,
      },
    });
  }

  /** Desregistro (logout/troca de conta): só apaga se o token for do próprio dono. */
  async unregister(organizationId: string, userId: string, rawToken: string): Promise<boolean> {
    const tokenHash = hashPushToken(validateToken(rawToken));
    const { count } = await pushDeviceDelegate().deleteMany({
      where: { tokenHash, organizationId, userId },
    });
    if (count === 0) {
      logger.warn(
        { organizationId, userId },
        'Push device unregister sem correspondência para o dono (token de outro dono ou já removido).',
      );
    }
    return count > 0;
  }

  /** Lista os dispositivos do próprio usuário — sem token, sem hash. */
  async listOwn(organizationId: string, userId: string): Promise<PushDeviceSummary[]> {
    const rows = await pushDeviceDelegate().findMany({
      where: {
        organizationId,
        userId,
        lastSeenAt: { gte: pushDeviceRetentionCutoff() },
      },
      orderBy: { lastSeenAt: 'desc' },
      select: {
        id: true,
        platform: true,
        appVersion: true,
        // Preferências que o plano de despacho consome (opt-out, lock screen,
        // quiet hours, categorias silenciadas) — sem elas o plano decidia no escuro.
        enabled: true,
        showBodyOnLockScreen: true,
        quietStartHour: true,
        quietEndHour: true,
        utcOffsetMinutes: true,
        disabledKinds: true,
        createdAt: true,
        lastSeenAt: true,
      },
    });
    return rows.map(toSummary);
  }

  /** Quantos dispositivos habilitados o usuário tem (verdade de estado do despacho). */
  async countOwn(organizationId: string, userId: string): Promise<number> {
    return pushDeviceDelegate().count({
      where: {
        organizationId,
        userId,
        enabled: true,
        lastSeenAt: { gte: pushDeviceRetentionCutoff() },
      },
    });
  }

  /**
   * Preferência do próprio dispositivo (opt-out/lock screen). Escopado ao dono:
   * id de outro usuário/tenant retorna null, sem revelar existência.
   */
  async updatePreferences(
    organizationId: string,
    userId: string,
    deviceId: string,
    prefs: {
      enabled?: boolean;
      showBodyOnLockScreen?: boolean;
      quietHours?: QuietHours | null;
      disabledKinds?: string[];
    },
  ): Promise<boolean> {
    const data: Record<string, boolean | number | null | string[]> = {};
    if (typeof prefs.enabled === 'boolean') data.enabled = prefs.enabled;
    if (typeof prefs.showBodyOnLockScreen === 'boolean') {
      data.showBodyOnLockScreen = prefs.showBodyOnLockScreen;
    }
    if (prefs.quietHours !== undefined) {
      Object.assign(data, quietColumns(validateQuietHours(prefs.quietHours)));
    }
    if (prefs.disabledKinds !== undefined) {
      data.disabledKinds = validateDisabledKinds(prefs.disabledKinds);
    }
    if (Object.keys(data).length === 0) {
      throw new PushDeviceValidationError(
        'Informe enabled, showBodyOnLockScreen, quietHours e/ou disabledKinds.',
      );
    }
    const { count } = await pushDeviceDelegate().updateMany({
      where: { id: deviceId, organizationId, userId },
      data,
    });
    return count > 0;
  }

  /**
   * Resolve os tokens dos alvos do plano para o sender (OP-005, integração
   * Paco 68). Escopado ao dono + habilitado + dentro da retenção: aparelho de
   * outro tenant/usuário, desabilitado ou vencido simplesmente não volta.
   * Token só existe decifrado em memória, nunca em log/retorno de API.
   * Registro ilegível é isolado (fail-closed por aparelho), não derruba os demais.
   */
  async resolveTokensForDispatch(
    organizationId: string,
    userId: string,
    deviceIds: string[],
  ): Promise<ResolvedPushTarget[]> {
    if (deviceIds.length === 0) return [];
    const rows = await pushDeviceDelegate().findMany({
      where: {
        id: { in: deviceIds },
        organizationId,
        userId,
        enabled: true,
        lastSeenAt: { gte: pushDeviceRetentionCutoff() },
      },
      select: { id: true, platform: true, tokenEncrypted: true },
    });
    const targets: ResolvedPushTarget[] = [];
    for (const row of rows) {
      try {
        targets.push({
          deviceId: String(row.id),
          platform: String(row.platform),
          token: decryptField(String(row.tokenEncrypted)),
        });
      } catch {
        logger.warn(
          { organizationId, userId, deviceId: String(row.id) },
          'Push device com token ilegível ignorado no despacho (fail-closed).',
        );
      }
    }
    return targets;
  }

  /** Poda de token morto (UNREGISTERED): só apaga escopado ao dono. */
  async pruneDevice(organizationId: string, userId: string, deviceId: string): Promise<boolean> {
    const { count } = await pushDeviceDelegate().deleteMany({
      where: { id: deviceId, organizationId, userId },
    });
    return count > 0;
  }
}

export interface ResolvedPushTarget {
  deviceId: string;
  platform: string;
  /** Token decifrado, só em memória do servidor; nunca logar nem devolver. */
  token: string;
}

export const pushDeviceService = new PushDeviceService();
