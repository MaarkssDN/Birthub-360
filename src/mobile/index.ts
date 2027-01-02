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

/**
 * Telas críticas do N81 (paridade mobile): pipeline, tarefas e inbox.
 * `tab` é o destino canônico de navegação/deep link — precisa existir em
 * `TAB_ROUTE_SET` (src/lib/navigationBus.ts) e nos espelhos nativos
 * `VALID_TABS` (Android MainActivity.java / iOS SceneDelegate.swift), cuja
 * paridade é garantida por tests/unit/navigation/*-valid-tabs-parity.test.ts.
 * `capability` liga a tela ao endpoint de paridade que a alimenta.
 */
export const MOBILE_CRITICAL_SCREENS = {
  pipeline: { capability: 'dealsPipeline', tab: 'crm' },
  tarefas: { capability: 'activitiesFeed', tab: 'activities' },
  inbox: { capability: 'omnichannelInbox', tab: 'notifications' },
} as const satisfies Record<
  string,
  { capability: Crm360ParityCapability; tab: string }
>;

export type MobileCriticalScreen = keyof typeof MOBILE_CRITICAL_SCREENS;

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
 * §26 (tenancy): sem tenant identificado não há chamada — falha visível em
 * vez de requisição sem escopo que o backend teria de adivinhar ou aceitar.
 */
function requireTenantId(tenantId: string, capability: Crm360ParityCapability): string {
  const cleanTenantId = tenantId?.trim();
  if (!cleanTenantId) {
    throw new Error(`tenantId é obrigatório para o endpoint CRM360 "${capability}".`);
  }
  return cleanTenantId;
}

export class MobileCrm360ParityClient {
  constructor(private readonly transport: MobileHttpTransportPort) {}

  async fetchOverview<T>(tenantId: string): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('overview'),
      tenantId: requireTenantId(tenantId, 'overview'),
    });
  }

  async fetchLeadDetail<T>(params: { tenantId: string; leadId: string }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('leadDetail', { leadId: params.leadId }),
      tenantId: requireTenantId(params.tenantId, 'leadDetail'),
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
      tenantId: requireTenantId(params.tenantId, 'leadTimeline'),
      query: { cursor: params.cursor, limit: params.limit },
    });
  }

  async fetchDealsPipeline<T>(tenantId: string): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('dealsPipeline'),
      tenantId: requireTenantId(tenantId, 'dealsPipeline'),
    });
  }

  /** Tela crítica "tarefas" do N81: feed de atividades/tarefas do tenant. */
  async fetchActivitiesFeed<T>(params: {
    tenantId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('activitiesFeed'),
      tenantId: requireTenantId(params.tenantId, 'activitiesFeed'),
      query: { cursor: params.cursor, limit: params.limit },
    });
  }

  async fetchCustomerHealthScore<T>(params: {
    tenantId: string;
    leadId: string;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('customerHealthScore', { leadId: params.leadId }),
      tenantId: requireTenantId(params.tenantId, 'customerHealthScore'),
    });
  }

  /** Tela crítica "inbox" do N81: caixa omnichannel do tenant. */
  async fetchOmnichannelInbox<T>(params: {
    tenantId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('omnichannelInbox'),
      tenantId: requireTenantId(params.tenantId, 'omnichannelInbox'),
      query: { cursor: params.cursor, limit: params.limit },
    });
  }
}
