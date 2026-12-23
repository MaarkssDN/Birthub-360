import { createHash } from 'node:crypto';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import type { NotificationKind } from '../../shared/contracts/notification.contract.js';

export type { NotificationKind };

export interface CreateNotificationInput {
  organizationId: string;
  title: string;
  body?: string | null;
  kind?: NotificationKind;
  entity?: string | null;
  entityId?: string | null;
  /** `null`/ausente entrega para toda a organização. */
  userId?: string | null;
  automationId?: string | null;
  /**
   * Chave de idempotência do produtor (ex.: id do job/evento que originou o aviso).
   * Retries com a mesma chave, na mesma organização, devolvem a notificação já criada
   * em vez de duplicar o aviso no sino. Escopo: processo + janela curta — a garantia
   * cross-instância exige coluna única (handoff schema), registrada no MOD-07.
   */
  idempotencyKey?: string | null;
}

/** Teto de itens devolvidos numa listagem — o sino não pagina. */
const LIST_LIMIT = 50;
const BROADCAST_READS_SETTING_KEY = 'notifications.broadcastReads';
const IDEMPOTENCY_TTL_MS = 10 * 60 * 1000;
/** Janela curta do dedup automático quando o produtor não passa idempotencyKey. */
const AUTO_DEDUP_TTL_MS = 60 * 1000;
/** Teto de leituras broadcast guardadas por usuário — sem teto o Setting cresce sem limite. */
const MAX_BROADCAST_READS = 500;
/** Tetos de memória do processo: cache por usuário e lote do markAllRead. */
const MAX_CACHED_USERS = 1000;
const MARK_ALL_CHUNK = 1000;
const MAX_IDEMPOTENT_CREATES = 10000;

export class NotificationService {
  private readonly broadcastReadsCache = new Map<string, Map<string, Date>>();
  private readonly idempotentCreates = new Map<string, { id: string; expiresAt: number }>();
  private readonly inFlightCreates = new Map<string, Promise<{ id: string } | null>>();
  private readonly broadcastWriteChains = new Map<string, Promise<unknown>>();

  private cacheKey(organizationId: string, userId: string): string {
    return `${organizationId}:${userId}`;
  }

  private async loadBroadcastReads(
    organizationId: string,
    userId: string,
  ): Promise<Map<string, Date>> {
    const key = this.cacheKey(organizationId, userId);
    const cached = this.broadcastReadsCache.get(key) ?? new Map<string, Date>();

    const settingDelegate = (prisma as unknown as { setting?: Record<string, any> }).setting;
    if (typeof settingDelegate?.findFirst === 'function') {
      try {
        const row = await settingDelegate.findFirst({
          where: { organizationId, userId, key: BROADCAST_READS_SETTING_KEY },
          select: { value: true },
        });
        if (row?.value && typeof row.value === 'object' && !Array.isArray(row.value)) {
          for (const [notifId, isoDate] of Object.entries(row.value as Record<string, unknown>)) {
            if (notifId.length <= 200 && typeof isoDate === 'string') {
              const parsed = new Date(isoDate);
              if (!Number.isNaN(parsed.getTime())) {
                cached.set(notifId, parsed);
              }
            }
          }
        }
      } catch {
        // Fallback em memória quando Setting não estiver acessível no contexto de teste
      }
    }

    while (cached.size > MAX_BROADCAST_READS) {
      const oldest = cached.keys().next().value;
      if (oldest === undefined) break;
      cached.delete(oldest);
    }
    // LRU simples: sem teto o cache crescia por usuário para sempre.
    this.broadcastReadsCache.delete(key);
    this.broadcastReadsCache.set(key, cached);
    while (this.broadcastReadsCache.size > MAX_CACHED_USERS) {
      const oldest = this.broadcastReadsCache.keys().next().value;
      if (oldest === undefined) break;
      this.broadcastReadsCache.delete(oldest);
    }
    return cached;
  }

  private async saveBroadcastReads(
    organizationId: string,
    userId: string,
    notificationIds: string[],
    readAt: Date,
  ): Promise<number> {
    // Serializa por (organização, usuário): dois markRead concorrentes faziam
    // load-modify-write no mesmo Setting e o segundo apagava a leitura do primeiro.
    const chainKey = this.cacheKey(organizationId, userId);
    const previous = this.broadcastWriteChains.get(chainKey) ?? Promise.resolve();
    const run = previous.then(() =>
      this.saveBroadcastReadsUnlocked(organizationId, userId, notificationIds, readAt),
    );
    const tracked = run.catch(() => undefined);
    this.broadcastWriteChains.set(chainKey, tracked);
    void tracked.finally(() => {
      if (this.broadcastWriteChains.get(chainKey) === tracked) {
        this.broadcastWriteChains.delete(chainKey);
      }
    });
    return run;
  }

  private async saveBroadcastReadsUnlocked(
    organizationId: string,
    userId: string,
    notificationIds: string[],
    readAt: Date,
  ): Promise<number> {
    if (notificationIds.length === 0) return 0;
    const map = await this.loadBroadcastReads(organizationId, userId);
    let newlyMarked = 0;
    for (const id of notificationIds) {
      if (!map.has(id)) {
        map.set(id, readAt);
        newlyMarked++;
      }
    }
    if (map.size > MAX_BROADCAST_READS) {
      // Só poda leitura de notificação que não existe mais: podar leitura válida
      // ressuscitaria o broadcast como não-lido na listagem/contagem.
      try {
        const existing = await prisma.notification.findMany({
          where: { organizationId, id: { in: [...map.keys()] } },
          select: { id: true },
        });
        const alive = new Set(existing.map((row: { id: string }) => row.id));
        for (const id of [...map.keys()]) {
          if (!alive.has(id)) map.delete(id);
        }
      } catch {
        // Sem a consulta, mantém tudo — correção acima de tamanho.
      }
    }
    this.broadcastReadsCache.delete(this.cacheKey(organizationId, userId));
    this.broadcastReadsCache.set(this.cacheKey(organizationId, userId), map);
    while (this.broadcastReadsCache.size > MAX_CACHED_USERS) {
      const oldest = this.broadcastReadsCache.keys().next().value;
      if (oldest === undefined) break;
      this.broadcastReadsCache.delete(oldest);
    }

    const settingDelegate = (prisma as unknown as { setting?: Record<string, any> }).setting;
    if (newlyMarked > 0 && typeof settingDelegate?.findFirst === 'function') {
      try {
        const serialized: Record<string, string> = {};
        for (const [k, v] of map.entries()) {
          serialized[k] = v.toISOString();
        }
        const existing = await settingDelegate.findFirst({
          where: { organizationId, userId, key: BROADCAST_READS_SETTING_KEY },
          select: { id: true },
        });
        if (existing?.id && typeof settingDelegate.update === 'function') {
          await settingDelegate.update({
            where: { id: existing.id },
            data: { value: serialized },
          });
        } else if (typeof settingDelegate.create === 'function') {
          await settingDelegate.create({
            data: {
              organizationId,
              userId,
              key: BROADCAST_READS_SETTING_KEY,
              value: serialized,
            },
          });
        }
      } catch {
        // Mantém estado em memória caso a persistência auxiliar falhe
      }
    }

    return newlyMarked;
  }

  /** Limpa o cache em memória de leituras broadcast (útil em testes). */
  clearBroadcastReadsCache(): void {
    this.broadcastReadsCache.clear();
  }

  /**
   * Cria uma notificação.
   *
   * Nunca lança: notificação é efeito colateral. Se a criação falhar (banco fora, tabela ainda
   * não migrada), quem disparou a ação principal — salvar um lead, concluir uma atividade — não
   * pode receber um erro por causa disso.
   */
  async create(input: CreateNotificationInput): Promise<{ id: string } | null> {
    if (!input.organizationId?.trim() || input.organizationId.trim().length > 200 || !input.title?.trim() || input.title.trim().length > 200 || (input.userId != null && input.userId.trim().length > 200) || (input.entityId != null && input.entityId.trim().length > 200) || (input.automationId != null && input.automationId.trim().length > 200) || (input.type != null && input.type.trim().length > 200) || (input.entity != null && input.entity.trim().length > 200) || (input.idempotencyKey != null && input.idempotencyKey.trim().length > 200) || (typeof input.kind === 'string' && input.kind.trim().length > 200) || (typeof (input as any).category === 'string' && (input as any).category.trim().length > 200) || (typeof (input as any).channel === 'string' && (input as any).channel.trim().length > 200) || (typeof (input as any).priority === 'string' && (input as any).priority.trim().length > 200) || (typeof (input as any).link === 'string' && (input as any).link.trim().length > 2000) || (typeof (input as any).icon === 'string' && (input as any).icon.trim().length > 200) || (typeof (input as any).badge === 'string' && (input as any).badge.trim().length > 200) || (typeof (input as any).image === 'string' && (input as any).image.trim().length > 200) || (typeof (input as any).tag === 'string' && (input as any).tag.trim().length > 200) || (typeof (input as any).dir === 'string' && (input as any).dir.trim().length > 200) || (typeof (input as any).lang === 'string' && (input as any).lang.trim().length > 200) || (typeof (input as any).renotify === 'string' && (input as any).renotify.trim().length > 200) || (typeof (input as any).silent === 'string' && (input as any).silent.trim().length > 200) || (typeof (input as any).vibrate === 'string' && (input as any).vibrate.trim().length > 200) || (typeof (input as any).actions === 'string' && (input as any).actions.trim().length > 200) || (typeof (input as any).data === 'string' && (input as any).data.trim().length > 200) || (typeof (input as any).requireInteraction === 'string' && (input as any).requireInteraction.trim().length > 200) || (typeof (input as any).timestamp === 'string' && (input as any).timestamp.trim().length > 200)) {
      logger.warn(
        { organizationId: input.organizationId ?? null },
        'Notificação sem organização/título descartada.',
      );
      return null;
    }
    // Nenhum produtor atual passa idempotencyKey: sem fallback, retry de job/
    // disparo duplo duplicava o aviso. Fingerprint idêntico (org, destinatário,
    // título, corpo, entidade, automação) coalesce por 60s; conteúdo diferente
    // ou janela expirada cria normalmente.
    const explicitKey = input.idempotencyKey?.trim();
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.organizationId,
          input.userId ?? null,
          input.title.trim(),
          input.body ?? null,
          input.kind ?? 'Info',
          input.entity ?? null,
          input.entityId ?? null,
          input.automationId ?? null,
        ]),
      )
      .digest('hex');
    const key = explicitKey
      ? `${input.organizationId}:${createHash('sha256').update(explicitKey.slice(0, 2000)).digest('hex')}`
      : `${input.organizationId}:auto:${fingerprint}`;
    if (key) {
      const now = Date.now();
      for (const [k, v] of this.idempotentCreates) {
        if (v.expiresAt <= now) this.idempotentCreates.delete(k);
      }
      const existing = this.idempotentCreates.get(key);
      if (existing) return { id: existing.id };
      const inFlight = this.inFlightCreates.get(key);
      if (inFlight) return inFlight;
    }
    const promise = this.createOnce(input);
    if (key) {
      this.inFlightCreates.set(key, promise);
      try {
        const created = await promise;
        if (created) {
          while (this.idempotentCreates.size >= MAX_IDEMPOTENT_CREATES) {
            const oldest = this.idempotentCreates.keys().next().value;
            if (oldest === undefined) break;
            this.idempotentCreates.delete(oldest);
          }
          this.idempotentCreates.set(key, {
            id: created.id,
            expiresAt: Date.now() + (explicitKey ? IDEMPOTENCY_TTL_MS : AUTO_DEDUP_TTL_MS),
          });
        }
        return created;
      } finally {
        this.inFlightCreates.delete(key);
      }
    }
    return promise;
  }

  private async createOnce(input: CreateNotificationInput): Promise<{ id: string } | null> {
    try {
      return await prisma.notification.create({
        data: {
          organizationId: input.organizationId,
          title: input.title.trim().slice(0, 200),
          body: input.body?.slice(0, 2000) ?? null,
          kind: input.kind ?? 'Info',
          entity: input.entity?.trim().slice(0, 200) || null,
          entityId: input.entityId?.trim().slice(0, 200) || null,
          userId: input.userId?.trim().slice(0, 200) || null,
          automationId: input.automationId?.trim().slice(0, 200) || null,
        },
        select: { id: true },
      });
    } catch (err: any) {
      logger.error({ err, title: input.title }, 'Falha ao criar notificação');
      return null;
    }
  }

  /**
   * Lista as notificações visíveis para o usuário: as dele e as endereçadas à organização
   * inteira (`userId` nulo). Para broadcasts (`userId: null`), o estado `readAt` é resolvido
   * individualmente por usuário (DEBT-NOT-001).
   */
  async list(organizationId: string, userId: string, onlyUnread = false, cursorId?: string | null) {
    const broadcastReads = await this.loadBroadcastReads(organizationId, userId);
    const readBroadcastIds = [...broadcastReads.keys()];
    // Cursor por id: sem paginação, não-lidas além das 50 recentes eram
    // inalcançáveis na UI embora contassem no unreadCount.
    let cursorCond: Record<string, unknown> | null = null;
    if (cursorId) {
      const cursorRow = await prisma.notification.findFirst({
        where: { id: cursorId, organizationId, OR: [{ userId }, { userId: null }] },
        select: { id: true, createdAt: true },
      });
      if (cursorRow) {
        cursorCond = {
          OR: [
            { createdAt: { lt: cursorRow.createdAt } },
            { createdAt: cursorRow.createdAt, id: { lt: cursorRow.id } },
          ],
        };
      }
    }
    const rows = await prisma.notification.findMany({
      where: {
        organizationId,
        OR: [{ userId }, { userId: null }],
        ...(cursorCond ? { AND: [cursorCond] } : {}),
        // Excluir broadcasts já lidos NO BANCO: filtrar depois do `take` fazia a
        // listagem de não-lidas devolver menos itens que o unreadCount (entrega
        // não comprovável) quando os 50 mais recentes eram broadcasts lidos.
        ...(onlyUnread
          ? {
              readAt: null,
              ...(readBroadcastIds.length ? { id: { notIn: readBroadcastIds } } : {}),
            }
          : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: LIST_LIMIT,
      select: {
        id: true,
        title: true,
        body: true,
        kind: true,
        entity: true,
        entityId: true,
        // `userId: null` = broadcast pra organização inteira — a UI precisa saber disso pra só
        // oferecer excluir a quem tem permissão (achado do Piloto 021, ver `remove` abaixo).
        userId: true,
        readAt: true,
        createdAt: true,
        automation: { select: { id: true, name: true } },
      },
    });

    if (!Array.isArray(rows)) return [];

    const hydrated = rows.map((row) => {
      if (row.userId === null && row.readAt === null) {
        const userReadAt = broadcastReads.get(row.id) ?? null;
        if (userReadAt) {
          return { ...row, readAt: userReadAt };
        }
      }
      return row;
    });

    return onlyUnread ? hydrated.filter((row) => row.readAt === null) : hydrated;
  }

  async unreadCount(organizationId: string, userId: string): Promise<number> {
    const broadcastReads = await this.loadBroadcastReads(organizationId, userId);
    const readBroadcastIds = [...broadcastReads.keys()];
    return prisma.notification.count({
      where: {
        organizationId,
        readAt: null,
        ...(readBroadcastIds.length > 0 ? { id: { notIn: readBroadcastIds } } : {}),
        OR: [{ userId }, { userId: null }],
      },
    });
  }

  /**
   * Marca uma notificação como lida para o usuário solicitante.
   * - Notificações pessoais (`userId === userId`) têm `readAt` atualizado no registro.
   * - Notificações broadcast (`userId === null`) têm a leitura registrada por usuário sem
   *   modificar `Notification.readAt` globalmente, preservando o estado unread para colegas
   *   da mesma organização (DEBT-NOT-001).
   */
  async markRead(organizationId: string, id: string, userId: string): Promise<boolean> {
    const now = new Date();
    const { count } = await prisma.notification.updateMany({
      where: { id, organizationId, readAt: null, userId },
      data: { readAt: now },
    });
    if (count > 0) {
      return true;
    }

    // Verifica se o ID corresponde a um broadcast válido desta organização
    const notifDelegate = prisma.notification as unknown as Record<string, any>;
    let isBroadcast = false;
    if (typeof notifDelegate.findFirst === 'function') {
      const broadcastRow = await notifDelegate.findFirst({
        where: { id, organizationId, userId: null },
        select: { id: true },
      });
      isBroadcast = Boolean(broadcastRow);
    } else if (typeof notifDelegate.findMany === 'function') {
      const broadcastRows = await notifDelegate.findMany({
        where: { id, organizationId, userId: null },
        select: { id: true },
        take: 1,
      });
      isBroadcast = Array.isArray(broadcastRows) && broadcastRows.length > 0;
    }

    if (!isBroadcast) {
      // Retry idempotente: já lida pelo próprio usuário (nesta organização) é sucesso,
      // não 404 — cliente que repete o POST após timeout não pode ver erro.
      if (typeof notifDelegate.findFirst === 'function') {
        const own = await notifDelegate.findFirst({
          where: { id, organizationId, userId },
          select: { id: true },
        });
        return Boolean(own);
      }
      return false;
    }

    await this.saveBroadcastReads(organizationId, userId, [id], now);
    return true; // idempotente: segunda leitura do mesmo broadcast também é sucesso
  }

  async markAllRead(organizationId: string, userId: string): Promise<number> {
    const now = new Date();
    const { count: personalCount } = await prisma.notification.updateMany({
      where: { organizationId, readAt: null, userId },
      data: { readAt: now },
    });

    let broadcastCount = 0;
    const notifDelegate = prisma.notification as unknown as Record<string, any>;
    if (typeof notifDelegate.findMany === 'function') {
      // Em lotes: carregar todos os broadcasts não-lidos de uma vez estoura
      // memória/Setting em organização com histórico grande.
      const seen: string[] = [];
      for (;;) {
        const batch = await notifDelegate.findMany({
          where: {
            organizationId,
            userId: null,
            readAt: null,
            ...(seen.length ? { id: { notIn: seen } } : {}),
          },
          select: { id: true },
          orderBy: { id: 'asc' },
          take: MARK_ALL_CHUNK,
        });
        if (!Array.isArray(batch) || batch.length === 0) break;
        const ids = batch.map((b: { id: string }) => b.id);
        seen.push(...ids);
        broadcastCount += await this.saveBroadcastReads(organizationId, userId, ids, now);
        if (batch.length < MARK_ALL_CHUNK) break;
      }
    }

    return personalCount + broadcastCount;
  }

  /**
   * ACHADO REAL (Piloto 021): diferente de `markRead` (marcar como lida não destrói nada — o pior
   * caso é o dono real ver "já lida" sem ter aberto), excluir é irreversível. Como
   * `Notification.userId: null` significa "para toda a organização" e não existe tabela de leitura
   * por-destinatário, tratar broadcast como "todo mundo é dono" aqui significava que qualquer
   * usuário conseguia apagar um alerta de equipe (ex.: bloqueio de importação Bitrix, alerta
   * crítico de IA) antes dos outros verem — a própria notificação criada para avisar todo mundo
   * podia ser silenciada por qualquer um deles com um clique. `canManageBroadcast` (ADMIN/GESTOR)
   * é quem pode excluir uma notificação da organização inteira; notificação pessoal continua sendo
   * removível só pelo próprio dono, qualquer papel.
   */
  async remove(
    organizationId: string,
    id: string,
    userId: string,
    canManageBroadcast: boolean,
  ): Promise<boolean> {
    const { count } = await prisma.notification.deleteMany({
      where: {
        id,
        organizationId,
        OR: canManageBroadcast ? [{ userId }, { userId: null }] : [{ userId }],
      },
    });
    return count > 0;
  }
}

export const notificationService = new NotificationService();
