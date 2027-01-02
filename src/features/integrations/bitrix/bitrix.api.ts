import { api } from '../../../lib/api.js';

export interface BitrixConnectionItem {
  id: string;
  label: string;
  // A URL do webhook é a credencial e nunca cruza a API (connections.ts devolve só o
  // hostname). portalDomain é null quando a URL persistida não parseia.
  portalDomain: string | null;
  webhookReceiverUrl: string;
  hasWebhookSecret: boolean;
  inboundEventsEnabled: boolean;
  lastImportedAt: string | null;
}

export interface BitrixLeadItem {
  id: string;
  title: string;
  statusId: string;
  statusLabel: string;
  assignedById: string;
  assignedByName: string;
  dateCreate: string;
  name?: string;
  lastName?: string;
  companyTitle?: string;
  phone?: string;
  email?: string;
}

export interface BitrixDealItem {
  id: string;
  title: string;
  stageId: string;
  stageLabel: string;
  categoryId: string;
  opportunity: number;
  currencyId: string;
  assignedById: string;
  assignedByName: string;
  dateCreate: string;
  companyTitle?: string;
  contactName?: string;
}

export interface BitrixUserOption {
  id: string;
  name: string;
  email: string | null;
}

export const bitrixApi = {
  // Endpoints sem `meta` no envelope ({success,data} sem meta) chegam aqui já desembrulhados
  // pelo apiFetch — `res` é o payload direto, não `{data: ...}`. Os com `meta` (leads/deals)
  // retornam `{data, meta}`. Por isso o unwrap tolera as duas formas.
  listConnections: async (): Promise<BitrixConnectionItem[]> => {
    const res = await api.get<BitrixConnectionItem[] | { data: BitrixConnectionItem[] }>(
      '/api/bitrix/connections',
    );
    return Array.isArray(res) ? res : res.data;
  },

  listUsers: async (connectionId: string): Promise<BitrixUserOption[]> => {
    const res = await api.get<BitrixUserOption[] | { data: BitrixUserOption[] }>(
      `/api/bitrix/users?connectionId=${connectionId}`,
    );
    return Array.isArray(res) ? res : res.data;
  },

  listLeads: async (
    connectionId: string,
    search?: string,
  ): Promise<{ leads: BitrixLeadItem[]; total: number }> => {
    const query = new URLSearchParams({ connectionId });
    if (search) query.set('search', search);
    const res = await api.get<{ data: { leads: BitrixLeadItem[]; total: number } }>(
      `/api/bitrix/leads?${query.toString()}`,
    );
    return res.data;
  },

  listDeals: async (
    connectionId: string,
    search?: string,
  ): Promise<{ deals: BitrixDealItem[]; total: number }> => {
    const query = new URLSearchParams({ connectionId });
    if (search) query.set('search', search);
    const res = await api.get<{ data: { deals: BitrixDealItem[]; total: number } }>(
      `/api/bitrix/deals?${query.toString()}`,
    );
    return res.data;
  },

  importLeads: async (connectionId: string, bitrixLeadIds: string[]) => {
    return api.post('/api/bitrix/leads/import', { connectionId, bitrixLeadIds });
  },

  importDeals: async (connectionId: string, bitrixDealIds: string[]) => {
    return api.post('/api/bitrix/deals/import', { connectionId, bitrixDealIds });
  },

  importRecentBitrixLeads: async () => {
    return api.post<{ success: boolean; data: { imported: number; skipped: number } }>(
      '/api/crm/leads/import/bitrix24',
      {},
    );
  },

  exportLead: async (leadId: string, connectionId?: string) => {
    return api.post<{ success: boolean; data: { bitrixLeadId: string } }>(
      `/api/bitrix/leads/${leadId}/export`,
      { connectionId },
    );
  },

  exportLeadsBatch: async (leadIds?: string[], connectionId?: string) => {
    return api.post<{ success: boolean; data: { exportedCount: number; skippedCount: number } }>(
      '/api/bitrix/leads/export-batch',
      { leadIds, connectionId },
    );
  },
};
