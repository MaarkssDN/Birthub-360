/**
 * Paridade mobile das telas críticas (N81 — 80 Navi, Squad 80).
 *
 * Antes, este mapa apontava para `/api/crm360/...`, prefixo que não existe no
 * backend (o router real é montado em `/api/crm` e as telas críticas usam
 * `/api/leads`, `/api/activities`, `/api/whatsapp/...`): o cliente era código
 * morto e nenhuma tela crítica funcionaria no app. As rotas abaixo foram
 * conferidas contra os clientes web reais da main:
 * - pipeline (board): `GET /api/leads?limit=&funnel=` (useCrmBoardController)
 * - detalhe do lead: `GET /api/leads/:leadId` (leadRoutes)
 * - timeline: `GET /api/analytics/unified-timeline` (analyticsApi; filtro por
 *   `search`, não é rota por lead — ver fetchLeadTimeline)
 * - tarefas/atividades: `GET /api/activities`, concluir `PUT /api/activities/:id`
 *   (db.ts / calendar.api)
 * - inbox: `GET /api/whatsapp/conversations` (useWhatsAppConversations)
 * - overview: `GET /api/analytics/overview`; health score:
 *   `GET /api/commercial-intelligence/health-score` (signalsRisks.api)
 */
export const CRM360_PARITY_ENDPOINT_MAP = {
  overview: '/api/analytics/overview',
  leadDetail: '/api/leads/:leadId',
  leadTimeline: '/api/analytics/unified-timeline',
  dealsPipeline: '/api/leads',
  activitiesFeed: '/api/activities',
  customerHealthScore: '/api/commercial-intelligence/health-score',
  omnichannelInbox: '/api/whatsapp/conversations',
} as const;

export type Crm360ParityCapability = keyof typeof CRM360_PARITY_ENDPOINT_MAP;

/** Telas críticas do N81 e a capacidade que cada uma consome no mobile. */
export const MOBILE_CRITICAL_SCREENS = {
  pipeline: 'dealsPipeline',
  tarefas: 'activitiesFeed',
  inbox: 'omnichannelInbox',
} as const satisfies Record<string, Crm360ParityCapability>;

export type MobileCriticalScreen = keyof typeof MOBILE_CRITICAL_SCREENS;

export interface MobileHttpTransportPort {
  request<TResponse>(params: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH';
    path: string;
    tenantId: string;
    query?: Record<string, string | number | undefined>;
    body?: unknown;
  }): Promise<TResponse>;
}

function requireTenantId(tenantId: string): string {
  const clean = tenantId?.trim();
  if (!clean) {
    throw new Error('tenantId é obrigatório para o cliente mobile (isolamento por tenant).');
  }
  return clean;
}

function requireId(value: string | undefined, label: string): string {
  const clean = value?.trim();
  if (!clean) {
    throw new Error(`${label} é obrigatório.`);
  }
  return clean;
}

/** Limite de página seguro: inteiro entre 1 e `max`; inválido vira o padrão. */
export function clampMobileLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit)) return fallback;
  return Math.min(max, Math.max(1, Math.floor(limit)));
}

export function resolveCrm360EndpointPath(
  capability: Crm360ParityCapability,
  params?: { leadId?: string },
): string {
  const template: string = CRM360_PARITY_ENDPOINT_MAP[capability];
  if (template.includes(':leadId')) {
    const cleanLeadId = requireId(params?.leadId, `leadId para o endpoint "${capability}"`);
    return template.replace(':leadId', encodeURIComponent(cleanLeadId));
  }
  return template;
}

export class MobileCrm360ParityClient {
  private readonly transport: MobileHttpTransportPort;

  constructor(transport: MobileHttpTransportPort) {
    this.transport = transport;
  }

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

  /**
   * Timeline do lead via timeline unificada real. A rota não é por lead:
   * filtra por `search=<leadId>` e limita a página (padrão 20, máx. 100).
   * `cursor` é aceito por compatibilidade, mas a rota real pagina por
   * `page`/`limit` — por isso ele não é enviado (nada de fingir paginação).
   */
  async fetchLeadTimeline<T>(params: {
    tenantId: string;
    leadId: string;
    cursor?: string;
    limit?: number;
  }): Promise<T> {
    const leadId = requireId(params.leadId, 'leadId');
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('leadTimeline'),
      tenantId: requireTenantId(params.tenantId),
      query: { search: leadId, limit: clampMobileLimit(params.limit, 20, 100) },
    });
  }

  /** Pipeline (board) completo: mesmo `GET /api/leads` do board web. */
  async fetchDealsPipeline<T>(params: {
    tenantId: string;
    funnel?: string;
    limit?: number;
  }): Promise<T> {
    const funnel = params.funnel?.trim();
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('dealsPipeline'),
      tenantId: requireTenantId(params.tenantId),
      query: {
        limit: clampMobileLimit(params.limit, 1000, 1000),
        funnel: funnel ? funnel : undefined,
      },
    });
  }

  /** Tarefas/atividades do vendedor (feed real `/api/activities`). */
  async fetchActivitiesFeed<T>(params: { tenantId: string; limit?: number }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('activitiesFeed'),
      tenantId: requireTenantId(params.tenantId),
      query: { limit: clampMobileLimit(params.limit, 50, 200) },
    });
  }

  /** Concluir/reagendar tarefa: `PUT /api/activities/:id` (mesma rota do web). */
  async updateActivity<T>(params: {
    tenantId: string;
    activityId: string;
    changes: Record<string, unknown>;
  }): Promise<T> {
    const activityId = requireId(params.activityId, 'activityId');
    if (!params.changes || Object.keys(params.changes).length === 0) {
      throw new Error('changes é obrigatório para atualizar a atividade (nada a alterar).');
    }
    return this.transport.request<T>({
      method: 'PUT',
      path: `${CRM360_PARITY_ENDPOINT_MAP.activitiesFeed}/${encodeURIComponent(activityId)}`,
      tenantId: requireTenantId(params.tenantId),
      body: params.changes,
    });
  }

  /** Inbox omnichannel: conversas reais do WhatsApp conectado. */
  async fetchOmnichannelInbox<T>(params: { tenantId: string }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('omnichannelInbox'),
      tenantId: requireTenantId(params.tenantId),
    });
  }

  async fetchCustomerHealthScore<T>(params: { tenantId: string }): Promise<T> {
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath('customerHealthScore'),
      tenantId: requireTenantId(params.tenantId),
    });
  }
}
