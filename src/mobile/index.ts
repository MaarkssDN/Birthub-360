export const CRM360_PARITY_ENDPOINT_MAP = {
  overview: '/api/crm360/overview',
  leadDetail: '/api/crm360/leads/:leadId',
  leadTimeline: '/api/crm360/leads/:leadId/timeline',
  dealsPipeline: '/api/crm360/deals/pipeline',
  activitiesFeed: '/api/crm360/activities',
  customerHealthScore: '/api/crm360/leads/:leadId/health-score',
  omnichannelInbox: '/api/crm360/inbox',
} as const;

export type Crm360ParityCapability = keyof typeof CRM360_PARITY_ENDPOINT_MAP;

export interface MobileHttpTransportPort {
  request<TResponse>(params: {
    method: 'GET' | 'POST' | 'PATCH';
    path: string;
    tenantId: string;
    query?: Record<string, string | number | undefined>;
    body?: unknown;
  }): Promise<TResponse>;
}

export function resolveCrm360EndpointPath(
  capability: Crm360ParityCapability,
  params?: { leadId?: string },
): string {
  const template = CRM360_PARITY_ENDPOINT_MAP[capability];
  if (template.includes(':leadId')) {
    const cleanLeadId = params?.leadId?.trim();
    if (!cleanLeadId) {
      throw new Error(`leadId é obrigatório para o endpoint CRM360 "${capability}".`);
    }
    return template.replace(':leadId', encodeURIComponent(cleanLeadId));
  }
  return template;
}

/**
 * N81 (86 Alana): o mapa declara 7 capacidades, mas o cliente só expunha 3 —
 * tarefas (activitiesFeed), inbox (omnichannelInbox), detalhe do lead e
 * health-score ficavam sem método, ou seja, sem paridade real no mobile.
 * Abaixo, as 7 capacidades têm método, tenant é obrigatório em todas (sem
 * tenant não há chamada: erro claro em pt-BR, nunca requisição fabricada
 * §26/§30) e `limit` é saneado para 1..100.
 */
export const MOBILE_PARITY_MAX_LIMIT = 100;

function requireTenantId(tenantId: string): string {
  const clean = tenantId?.trim();
  if (!clean) {
    throw new Error('tenantId é obrigatório para acessar os dados do CRM no mobile.');
  }
  return clean;
}

function sanitizeLimit(limit?: number): number | undefined {
  if (typeof limit !== 'number' || !Number.isFinite(limit)) return undefined;
  return Math.min(MOBILE_PARITY_MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

function sanitizeCursor(cursor?: string): string | undefined {
  const clean = cursor?.trim();
  return clean ? clean : undefined;
}

export class MobileCrm360ParityClient {
  constructor(private readonly transport: MobileHttpTransportPort) {}

  async fetchOverview<T>(tenantId: string): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('overview'),
      tenantId: requireTenantId(tenantId),
    });
  }

  async fetchLeadDetail<T>(params: { tenantId: string; leadId: string }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('leadDetail', { leadId: params.leadId }),
      tenantId: requireTenantId(params.tenantId),
    });
  }

  async fetchCustomerHealthScore<T>(params: { tenantId: string; leadId: string }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('customerHealthScore', { leadId: params.leadId }),
      tenantId: requireTenantId(params.tenantId),
    });
  }

  async fetchLeadTimeline<T>(params: {
    tenantId: string;
    leadId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('leadTimeline', { leadId: params.leadId }),
      tenantId: requireTenantId(params.tenantId),
      query: { cursor: sanitizeCursor(params.cursor), limit: sanitizeLimit(params.limit) },
    });
  }

  async fetchDealsPipeline<T>(tenantId: string): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('dealsPipeline'),
      tenantId: requireTenantId(tenantId),
    });
  }

  /** Tela crítica de tarefas (activitiesFeed). */
  async fetchActivities<T>(params: {
    tenantId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('activitiesFeed'),
      tenantId: requireTenantId(params.tenantId),
      query: { cursor: sanitizeCursor(params.cursor), limit: sanitizeLimit(params.limit) },
    });
  }

  /** Tela crítica de inbox omnichannel (omnichannelInbox). */
  async fetchInbox<T>(params: {
    tenantId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('omnichannelInbox'),
      tenantId: requireTenantId(params.tenantId),
      query: { cursor: sanitizeCursor(params.cursor), limit: sanitizeLimit(params.limit) },
    });
  }
}
