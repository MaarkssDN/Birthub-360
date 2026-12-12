/**
 * db.ts — Frontend Database Service Layer
 * Connects the React frontend to the real Prisma/PostgreSQL backend via the Express REST API.
 * All methods use the existing api.ts helper (Bearer token + JSON Content-Type).
 */

import type { Activity, Company, Contact, Lead, PaginatedResponse } from '../types/index.js';
import { api } from './api.js';

// ─────────────────────────────────────────────────────────────────────────────
// COMPANIES
// ─────────────────────────────────────────────────────────────────────────────
export const companiesDB = {
  /** List companies with optional filters */
  list: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    segment?: string;
    city?: string;
    sort?: string;
    dir?: 'asc' | 'desc';
  }) => {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    // O backend (CompanyController.getCompanies) lê `q`, não `search` — ver PrismaCompanyRepository.findAllWithFilters.
    if (params?.search) qs.set('q', params.search);
    if (params?.status) qs.set('status', params.status);
    if (params?.segment) qs.set('segment', params.segment);
    if (params?.city) qs.set('city', params.city);
    if (params?.sort) qs.set('sort', params.sort);
    if (params?.dir) qs.set('dir', params.dir);
    return api.get<PaginatedResponse<Company>>(`/api/companies?${qs.toString()}`);
  },

  /** Get a single company by ID */
  get: (id: string) => api.get<Company>(`/api/companies/${id}`),

  /** Create a new company */
  create: (data: Partial<Company>) => api.post<Company>('/api/companies', data),

  /** Update an existing company */
  update: (id: string, data: Partial<Company>) => api.put<Company>(`/api/companies/${id}`, data),

  /** Delete a company */
  delete: (id: string) => api.delete<void>(`/api/companies/${id}`),

  /** Re-enrich an existing company by ID (Receita Federal + heurísticas de domínio/e-mail) —
   * mesma cadeia lenta do enrich de lead, por isso o timeout maior que o padrão de 15s. */
  enrich: (id: string) =>
    api.post<Partial<Company>>(`/api/companies/${id}/enrich`, undefined, { timeoutMs: 60_000 }),
};

// ─────────────────────────────────────────────────────────────────────────────
// CONTACTS
// ─────────────────────────────────────────────────────────────────────────────
export const contactsDB = {
  /** List contacts with optional filters */
  list: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    companyId?: string;
    status?: string;
    sort?: string;
    dir?: 'asc' | 'desc';
  }) => {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    // O backend (ContactController.getContacts) lê `q`, não `search` — ver PrismaContactRepository.findAllWithFilters.
    if (params?.search) qs.set('q', params.search);
    // Ordenação server-side (allowlist no backend: name/seniority/createdAt).
    if (params?.sort && params?.dir) {
      qs.set('sort', params.sort);
      qs.set('dir', params.dir);
    }
    if (params?.companyId) qs.set('companyId', params.companyId);
    if (params?.status) qs.set('status', params.status);
    return api.get<PaginatedResponse<Contact>>(`/api/contacts?${qs.toString()}`);
  },

  /** Get a single contact by ID */
  get: (id: string) => api.get<Contact>(`/api/contacts/${id}`),

  /** Create a new contact */
  create: (data: Partial<Contact>) => api.post<Contact>('/api/contacts', data),

  /** Update a contact */
  update: (id: string, data: Partial<Contact>) => api.put<Contact>(`/api/contacts/${id}`, data),

  /** Delete a contact */
  delete: (id: string) => api.delete<void>(`/api/contacts/${id}`),

  /** Re-enriquece o contato (empresa vinculada: Receita Federal + Google Negócios + Apollo), o que
   * inclui checagem real de entregabilidade do e-mail (MX/domínio descartável) como efeito colateral.
   * Mesma cadeia lenta do enrich de lead/empresa, por isso o timeout maior que o padrão de 15s. */
  enrich: (id: string) =>
    api.post<{ contact: Contact; fit: number; enrichment: unknown }>(
      `/api/contacts/${id}/enrich`,
      undefined,
      { timeoutMs: 60_000 },
    ),
};

// ─────────────────────────────────────────────────────────────────────────────
// LEADS / CRM PIPELINE
// ─────────────────────────────────────────────────────────────────────────────
export const leadsDB = {
  /** List leads (CRM Kanban board) */
  list: (params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    companyId?: string;
    owner?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    // O backend (LeadController.getLeads) já lê `q` (usado pelo Kanban de busca), mas nenhum
    // consumidor de `leadsDB.list` expunha isso — achado do Piloto 015 (Activities), que precisa
    // buscar um Lead pelo nome pra vincular uma atividade nova.
    if (params?.search) qs.set('q', params.search);
    if (params?.status) qs.set('status', params.status);
    if (params?.companyId) qs.set('companyId', params.companyId);
    if (params?.owner) qs.set('owner', params.owner);
    return api.get<PaginatedResponse<Lead>>(`/api/leads?${qs.toString()}`);
  },

  /** Get full lead detail with timeline and notes */
  get: (id: string) => api.get<Lead>(`/api/leads/${id}`),

  /** Create a new lead/deal */
  create: (data: Partial<Lead>) => api.post<Lead>('/api/leads', data),

  /** Update lead status, score, qualification */
  update: (id: string, data: Partial<Lead>) => api.put<Lead>(`/api/leads/${id}`, data),

  /** Move lead to a different pipeline stage */
  updateStatus: (id: string, status: string) => api.put<Lead>(`/api/leads/${id}`, { status }),

  /** Delete a lead */
  delete: (id: string) => api.delete<void>(`/api/leads/${id}`),

  /** Add a note to a lead */
  addNote: (leadId: string, content: string, author: string) =>
    api.post<{ id: string; content: string }>(`/api/leads/${leadId}/notes`, { content, author }),
};

// ─────────────────────────────────────────────────────────────────────────────
// ACTIVITIES / AGENDA
// ─────────────────────────────────────────────────────────────────────────────
export const activitiesDB = {
  /** List activities with optional date range and filters */
  list: (params?: {
    page?: number;
    limit?: number;
    leadId?: string;
    status?: string;
    type?: string;
    from?: string;
    to?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.page) qs.set('page', String(params.page));
    if (params?.limit) qs.set('limit', String(params.limit));
    if (params?.leadId) qs.set('leadId', params.leadId);
    if (params?.status) qs.set('status', params.status);
    if (params?.type) qs.set('type', params.type);
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    return api.get<PaginatedResponse<Activity>>(`/api/activities?${qs.toString()}`);
  },

  /** Create a new activity / schedule */
  create: (data: Partial<Activity>) => api.post<Activity>('/api/activities', data),

  /** Update activity (mark done, reschedule) */
  update: (id: string, data: Partial<Activity>) => api.put<Activity>(`/api/activities/${id}`, data),

  /** Delete an activity */
  delete: (id: string) => api.delete<void>(`/api/activities/${id}`),
};

// ─────────────────────────────────────────────────────────────────────────────
// PROSPECTING (AI Search Engine)
// ─────────────────────────────────────────────────────────────────────────────
export const prospectingDB = {
  /** Consulta em tempo real (sem persistir) de um CNPJ na Receita Federal via BrasilAPI */
  enrichByCnpj: (cnpj: string) =>
    api.post<Partial<Company>>('/api/prospecting/enrich-cnpj', { cnpj }),
};

// ─────────────────────────────────────────────────────────────────────────────
// ANALYTICS & DASHBOARD STATS
// ─────────────────────────────────────────────────────────────────────────────
export const analyticsDB = {
  /** Platform overview stats for the dashboard */
  overview: () =>
    api.get<{
      totalCompanies: number;
      totalContacts: number;
      totalLeads: number;
      totalActivities: number;
      pendingActivities: number;
      overdueActivities: number;
      closedThisMonth: number;
      lostThisMonth: number;
      /** `null` porque o modelo Lead não tem campo de valor monetário — a UI exibe "—". */
      pipelineValue: number | null;
      conversionRate: number;
      averageScore: number | null;
    }>('/api/analytics/overview'),
};

// ─────────────────────────────────────────────────────────────────────────────
// AI TOOL BUILDER STORE (DT-006: PostgreSQL persistence via REST API)
// ─────────────────────────────────────────────────────────────────────────────
export interface CustomAiToolRecord {
  id: string;
  organizationId: string;
  name: string;
  category: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
}

export const aiToolsStore = {
  list: async (): Promise<CustomAiToolRecord[]> => {
    const res = await api.get<{ success: boolean; data: CustomAiToolRecord[] }>(
      '/api/intelligence/tools/custom',
    );
    return res.data;
  },

  save: async (tool: {
    name: string;
    category: string;
    prompt: string;
  }): Promise<CustomAiToolRecord> => {
    const res = await api.post<{ success: boolean; data: CustomAiToolRecord }>(
      '/api/intelligence/tools/custom',
      tool,
    );
    return res.data;
  },

  delete: async (id: string): Promise<void> => {
    await api.delete<{ success: boolean }>(`/api/intelligence/tools/custom/${id}`);
  },
};
