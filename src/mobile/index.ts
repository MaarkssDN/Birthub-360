/**
 * Paridade mobile do CRM360 — somente rotas que existem de fato no servidor.
 *
 * Fonte da verdade: `src/bootstrap/routes.ts` monta `crm360Routes` em
 * `/api/crm` e `src/features/crm360/routes/crm360.routes.ts` declara os
 * caminhos abaixo. O mapa anterior apontava para `/api/crm360/...`
 * (overview, leads/:id/timeline, activities, health-score, inbox), rotas
 * inexistentes: qualquer cliente mobile que as chamasse receberia 404
 * fingindo paridade. Capacidade sem rota real não entra neste mapa.
 */
export const CRM360_PARITY_ENDPOINT_MAP = {
  overview: '/api/crm/overview',
  pipelines: '/api/crm/pipelines',
  board: '/api/crm/board',
  deals: '/api/crm/deals',
  dealItems: '/api/crm/deals/:leadId/items',
  products: '/api/crm/products',
  documents: '/api/crm/documents',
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

function requireTenantId(tenantId: string): string {
  const clean = typeof tenantId === 'string' ? tenantId.trim() : '';
  if (!clean) {
    throw new Error('tenantId é obrigatório e não pode ser vazio no cliente mobile CRM360.');
  }
  return clean;
}

function cleanOptional(value: string | undefined): string | undefined {
  const clean = value?.trim();
  return clean ? clean : undefined;
}

/**
 * Query limpa de verdade: chave sem valor não viaja (transporte ingênuo
 * serializaria "pipelineId=undefined"), string em branco some e número
 * não-finito é recusado em vez de virar "NaN"/"Infinity" na URL.
 */
function cleanQuery(
  query: Record<string, string | number | undefined> | undefined,
): Record<string, string | number> | undefined {
  if (!query) return undefined;
  const clean: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) continue;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        throw new Error(`query "${key}" deve ser número finito no cliente mobile CRM360.`);
      }
      clean[key] = value;
    } else {
      const trimmed = value.trim();
      if (trimmed) clean[key] = trimmed;
    }
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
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

export class MobileCrm360ParityClient {
  constructor(private readonly transport: MobileHttpTransportPort) {}

  private get<T>(
    capability: Crm360ParityCapability,
    tenantId: string,
    options?: {
      leadId?: string;
      query?: Record<string, string | number | undefined>;
    },
  ): Promise<T> {
    const query = cleanQuery(options?.query);
    return this.transport.request<T>({
      method: 'GET',
      path: resolveCrm360EndpointPath(capability, { leadId: options?.leadId }),
      tenantId: requireTenantId(tenantId),
      ...(query ? { query } : {}),
    });
  }

  async fetchOverview<T>(tenantId: string): Promise<T> {
    return this.get<T>('overview', tenantId);
  }

  async fetchPipelines<T>(tenantId: string): Promise<T> {
    return this.get<T>('pipelines', tenantId);
  }

  async fetchBoard<T>(params: {
    tenantId: string;
    funnel?: string;
    pipelineId?: string;
  }): Promise<T> {
    return this.get<T>('board', params.tenantId, {
      query: {
        funnel: cleanOptional(params.funnel),
        pipelineId: cleanOptional(params.pipelineId),
      },
    });
  }

  async fetchDeals<T>(tenantId: string): Promise<T> {
    return this.get<T>('deals', tenantId);
  }

  async fetchDealItems<T>(params: { tenantId: string; leadId: string }): Promise<T> {
    return this.get<T>('dealItems', params.tenantId, { leadId: params.leadId });
  }

  async fetchProducts<T>(params: { tenantId: string; search?: string }): Promise<T> {
    return this.get<T>('products', params.tenantId, {
      query: { q: cleanOptional(params.search) },
    });
  }

  async fetchDocuments<T>(params: { tenantId: string; leadId?: string }): Promise<T> {
    return this.get<T>('documents', params.tenantId, {
      query: { leadId: cleanOptional(params.leadId) },
    });
  }
}
