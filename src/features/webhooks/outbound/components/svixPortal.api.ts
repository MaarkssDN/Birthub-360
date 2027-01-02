/**
 * Cliente do BFF do portal de webhooks outbound (Svix self-hosted).
 * Agente 31 Noa — desenho da UI do portal; montagem de rotas é do Agente 22
 * (Hugo, `SVIX_PORTAL_PATH = '/api/webhooks/outbound'`), entrada de navegação
 * P07 é lote separado. Este módulo não monta rota nem item de menu.
 *
 * Contrato real do BFF (Agente 29 Lia, portal.routes.ts):
 * - GET    /catalog                      (leitura: ADMIN/GESTOR/CLOSER/SDR)
 * - GET    /endpoints                    (leitura)
 * - POST   /endpoints {url, filterTypes} (escrita: ADMIN/GESTOR)
 * - PATCH  /endpoints/:id/disable        (escrita)
 * - GET    /messages                     (leitura)
 * - POST   /messages/:id/resend          (escrita)
 * Não há rotação de segredo, edição de endpoint nem recover no BFF —
 * a UI não inventa essas ações. Sem env do Svix, o wiring do Hugo não monta
 * o BFF (404) e a tela mostra estado desligado real, sem dado simulado.
 *
 * Lacunas do BFF registradas no aceite Violeta (dono: Lia 29):
 * - S3: não há rota de reativar endpoint (enable) — só disable. A UI confirma
 *   antes de desabilitar e declara que não há volta por esta tela.
 * - S4: GET /messages não expõe estado de entrega (o cliente Svix tem
 *   listAttempts, mas o BFF não monta rota de attempts). Sem esse dado, a UI
 *   não mostra badge de entregue/falhou — seria estado inventado.
 */
import { api } from '../../../../lib/api.js';

export const SVIX_PORTAL_BASE_PATH = '/api/webhooks/outbound';

export interface SvixPortalCatalog {
  eventTypes: string[];
  retention: { deliveredDays: number; failedDays: number };
}

export interface SvixPortalEndpoint {
  id: string;
  url: string;
  disabled: boolean;
  filterTypes: string[];
  description?: string;
  createdAt?: string;
}

export interface SvixPortalMessage {
  id: string;
  eventType?: string;
  timestamp?: string;
}

export type SvixPortalState =
  | { kind: 'ready'; catalog: SvixPortalCatalog; endpoints: SvixPortalEndpoint[]; messages: SvixPortalMessage[] }
  | { kind: 'disabled' }
  | { kind: 'error'; message: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const record = asRecord(value);
  if (record && Array.isArray(record.data)) return record.data;
  return [];
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/** Normaliza a lista de endpoints do Svix (forma bruta repassada pelo BFF). */
export function parseEndpoints(value: unknown): SvixPortalEndpoint[] {
  return asArray(value).flatMap((item) => {
    const record = asRecord(item);
    const id = record && asString(record.id);
    const url = record && asString(record.url);
    if (!record || !id || !url) return [];
    return [
      {
        id,
        url,
        disabled: record.disabled === true,
        filterTypes: Array.isArray(record.filterTypes)
          ? record.filterTypes.filter((t): t is string => typeof t === 'string')
          : [],
        description: asString(record.description),
        createdAt: asString(record.createdAt),
      },
    ];
  });
}

/** Normaliza a lista de mensagens do Svix (forma bruta repassada pelo BFF). */
export function parseMessages(value: unknown): SvixPortalMessage[] {
  return asArray(value).flatMap((item) => {
    const record = asRecord(item);
    const id = record && asString(record.id);
    if (!record || !id) return [];
    return [
      {
        id,
        eventType: asString(record.eventType),
        timestamp: asString(record.timestamp),
      },
    ];
  });
}

export function parseCatalog(value: unknown): SvixPortalCatalog {
  const record = asRecord(value);
  const retention = record ? asRecord(record.retention) : null;
  return {
    eventTypes:
      record && Array.isArray(record.eventTypes)
        ? record.eventTypes.filter((t): t is string => typeof t === 'string')
        : [],
    retention: {
      deliveredDays: typeof retention?.deliveredDays === 'number' ? retention.deliveredDays : 30,
      failedDays: typeof retention?.failedDays === 'number' ? retention.failedDays : 90,
    },
  };
}

/**
 * Validação de URL no cliente, espelhando a do BFF (defesa em profundidade;
 * o BFF e o servidor Svix continuam sendo a autoridade SSRF).
 */
export function validatePortalEndpointUrl(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;
  if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[::1\])/i.test(url.hostname)) {
    return null;
  }
  return url.toString();
}

function isDisabledError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : '';
  return message.includes('404') || message.includes('svix_unavailable');
}

export async function loadSvixPortal(
  basePath: string = SVIX_PORTAL_BASE_PATH,
): Promise<SvixPortalState> {
  try {
    const [catalogRaw, endpointsRaw, messagesRaw] = await Promise.all([
      api.get<unknown>(`${basePath}/catalog`),
      api.get<unknown>(`${basePath}/endpoints`),
      api.get<unknown>(`${basePath}/messages`),
    ]);
    return {
      kind: 'ready',
      catalog: parseCatalog(catalogRaw),
      endpoints: parseEndpoints(endpointsRaw),
      messages: parseMessages(messagesRaw),
    };
  } catch (err) {
    if (isDisabledError(err)) return { kind: 'disabled' };
    return {
      kind: 'error',
      message: err instanceof Error ? err.message : 'Falha ao carregar o portal de webhooks.',
    };
  }
}

export async function createSvixEndpoint(
  input: { url: string; filterTypes: string[] },
  basePath: string = SVIX_PORTAL_BASE_PATH,
): Promise<unknown> {
  return api.post<unknown>(`${basePath}/endpoints`, input);
}

export async function disableSvixEndpoint(
  endpointId: string,
  basePath: string = SVIX_PORTAL_BASE_PATH,
): Promise<unknown> {
  return api.patch<unknown>(`${basePath}/endpoints/${encodeURIComponent(endpointId)}/disable`, {});
}

export async function resendSvixMessage(
  messageId: string,
  basePath: string = SVIX_PORTAL_BASE_PATH,
): Promise<unknown> {
  return api.post<unknown>(`${basePath}/messages/${encodeURIComponent(messageId)}/resend`, {});
}
