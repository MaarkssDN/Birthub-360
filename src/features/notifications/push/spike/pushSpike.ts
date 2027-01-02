/**
 * SPIKE Web Push/VAPID (Agente 68 Paco) — código descartável de prova, NÃO é a
 * implementação final. Escopo autorizado: clone local, dados sintéticos, chaves
 * de teste fora do repo, payload sem dado de cliente, consentimento explícito.
 * Spec: preparacao/68-push-spec.md. Sem integração com o fluxo real ainda.
 */
import { generateKeyPairSync } from 'node:crypto';

export interface PushSubscriptionInput {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export interface StoredSubscription extends PushSubscriptionInput {
  organizationId: string;
  userId: string;
  revokedAt: Date | null;
}

export interface PushPayload {
  notificationId: string;
  kind: string;
  title: string;
  body: string;
  url: string;
}

export type PushSender = (
  subscription: PushSubscriptionInput,
  payload: PushPayload,
) => Promise<void>;

const ALLOWED_ENDPOINT_SUFFIXES = [
  'fcm.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
] as const;

/** Anti-SSRF: só endpoints https de push services conhecidos. */
export function assertAllowedEndpoint(endpoint: string): URL {
  const url = new URL(endpoint);
  const allowed =
    url.protocol === 'https:' &&
    ALLOWED_ENDPOINT_SUFFIXES.some(
      (suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`),
    );
  if (!allowed) throw new Error('endpoint de push não permitido');
  return url;
}

const keyOf = (organizationId: string, userId: string) => `${organizationId}:${userId}`;

/** Store em memória do spike (a implementação final usa tabela própria). */
export class SpikePushStore {
  private readonly byEndpoint = new Map<string, StoredSubscription>();
  private readonly preferences = new Map<string, boolean>();

  setPreference(organizationId: string, userId: string, enabled: boolean): void {
    this.preferences.set(keyOf(organizationId, userId), enabled);
  }

  isOptedIn(organizationId: string, userId: string): boolean {
    return this.preferences.get(keyOf(organizationId, userId)) === true;
  }

  subscribe(input: {
    organizationId: string;
    userId: string;
    /** Consentimento explícito do usuário neste dispositivo (gesto + permissão). */
    consentExplicit: boolean;
    subscription: PushSubscriptionInput;
  }): StoredSubscription {
    if (!input.consentExplicit) throw new Error('consentimento explícito ausente');
    assertAllowedEndpoint(input.subscription.endpoint);
    if (!input.subscription.keys.p256dh || !input.subscription.keys.auth) {
      throw new Error('chaves da subscription ausentes');
    }
    // Upsert por endpoint: aparelho que troca de usuário reamarra p/ o novo dono.
    const stored: StoredSubscription = {
      ...input.subscription,
      organizationId: input.organizationId,
      userId: input.userId,
      revokedAt: null,
    };
    this.byEndpoint.set(stored.endpoint, stored);
    this.setPreference(input.organizationId, input.userId, true);
    return stored;
  }

  /** Só o dono (org+usuário da sessão) revoga a própria subscription. */
  revoke(organizationId: string, userId: string, endpoint: string): boolean {
    const stored = this.byEndpoint.get(endpoint);
    if (!stored || stored.organizationId !== organizationId || stored.userId !== userId) {
      return false;
    }
    stored.revokedAt = new Date();
    return true;
  }

  /** Logout: nenhuma subscription deste usuário neste store continua ativa. */
  revokeAllForUser(organizationId: string, userId: string): number {
    let count = 0;
    for (const stored of this.byEndpoint.values()) {
      if (
        stored.organizationId === organizationId &&
        stored.userId === userId &&
        !stored.revokedAt
      ) {
        stored.revokedAt = new Date();
        count += 1;
      }
    }
    return count;
  }

  activeFor(organizationId: string, userId: string | null): StoredSubscription[] {
    return [...this.byEndpoint.values()].filter(
      (stored) =>
        stored.organizationId === organizationId &&
        !stored.revokedAt &&
        (userId === null
          ? this.isOptedIn(stored.organizationId, stored.userId)
          : stored.userId === userId && this.isOptedIn(organizationId, userId)),
    );
  }
}

/**
 * Payload mínimo, sem dado de cliente: título/corpo genéricos + deep-link interno.
 * Campos extras da notificação real nunca entram aqui.
 */
export function buildPayload(input: {
  notificationId: string;
  kind: string;
  url?: string;
}): PushPayload {
  const url = input.url && /^\/(?!\/)/.test(input.url) ? input.url : '/app';
  return {
    notificationId: input.notificationId,
    kind: input.kind,
    title: 'Birth Hub 360',
    body: 'Você tem uma nova notificação.',
    url,
  };
}

export interface DispatchResult {
  sent: number;
  revoked: number;
  failed: number;
  skippedOverCap: number;
}

/** Dispatch do spike: nunca lança; 404/410 revoga a subscription morta. */
export async function dispatchPush(
  store: SpikePushStore,
  sender: PushSender,
  input: {
    organizationId: string;
    /** null = broadcast p/ organização (só quem optou, com teto). */
    userId: string | null;
    notificationId: string;
    kind: string;
    url?: string;
    cap?: number;
  },
): Promise<DispatchResult> {
  const cap = input.cap ?? 200;
  const targets = store.activeFor(input.organizationId, input.userId);
  const result: DispatchResult = {
    sent: 0,
    revoked: 0,
    failed: 0,
    skippedOverCap: Math.max(0, targets.length - cap),
  };
  const payload = buildPayload(input);
  for (const target of targets.slice(0, cap)) {
    try {
      await sender({ endpoint: target.endpoint, keys: target.keys }, payload);
      result.sent += 1;
    } catch (err) {
      const status = (err as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        if (store.revoke(target.organizationId, target.userId, target.endpoint)) {
          result.revoked += 1;
        }
      } else {
        result.failed += 1;
      }
    }
  }
  return result;
}

export interface VapidConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

/** Fail-closed: sem as três variáveis, push fica desligado (null). */
export function loadVapidConfig(env: Record<string, string | undefined>): VapidConfig | null {
  const { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = env;
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) return null;
  return { publicKey: VAPID_PUBLIC_KEY, privateKey: VAPID_PRIVATE_KEY, subject: VAPID_SUBJECT };
}

const b64url = (buf: Buffer) => buf.toString('base64url');

/** Chaves VAPID de TESTE do spike (geradas localmente, nunca commitadas). */
export function generateTestVapidKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }) as { x: string; y: string };
  const priv = privateKey.export({ format: 'jwk' }) as { d: string };
  const point = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(pub.x, 'base64url'),
    Buffer.from(pub.y, 'base64url'),
  ]);
  return { publicKey: b64url(point), privateKey: priv.d };
}

/** Cliente: só assina com consentimento explícito já obtido por gesto do usuário. */
export async function subscribeWithExplicitConsent(input: {
  consentExplicit: boolean;
  registration: {
    pushManager: {
      subscribe: (options: {
        userVisibleOnly: true;
        applicationServerKey: string;
      }) => Promise<PushSubscriptionInput>;
    };
  };
  vapidPublicKey: string;
}): Promise<PushSubscriptionInput> {
  if (!input.consentExplicit) throw new Error('consentimento explícito ausente');
  return input.registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: input.vapidPublicKey,
  });
}

/** Service worker: todo push mostra notificação (Apple penaliza push silencioso). */
export async function handlePushEvent(
  event: { data?: { json: () => unknown } | null },
  registration: {
    showNotification: (title: string, options: { body: string; data: { url: string } }) => Promise<void>;
  },
): Promise<void> {
  let payload: Partial<PushPayload> = {};
  try {
    payload = (event.data?.json() ?? {}) as Partial<PushPayload>;
  } catch {
    payload = {};
  }
  const url = payload.url && /^\/(?!\/)/.test(payload.url) ? payload.url : '/app';
  await registration.showNotification(payload.title ?? 'Birth Hub 360', {
    body: payload.body ?? 'Você tem uma nova notificação.',
    data: { url },
  });
}

/** Clique: só abre rota interna; URL externa do payload é ignorada. */
export function resolveClickUrl(rawUrl: unknown): string {
  return typeof rawUrl === 'string' && /^\/(?!\/)/.test(rawUrl) ? rawUrl : '/app';
}
