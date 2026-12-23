// Cliente da UI ADMIN de chaves de API.
//
// As rotas /api/api-keys respondem no envelope { success, keys|activation|key }
// (sem o campo `data` que lib/api.ts desembrulha), então este cliente faz o
// fetch autenticado direto — mesmo padrão de downloadFile em lib/api.ts —
// em vez de reaproveitar api.get e receber undefined.

export interface ApiKeyListItem {
  id: string;
  name: string;
  scopes: string[];
  legacyInert: boolean;
  legacyReason: 'empty' | 'wildcard' | 'no_grantable_scope' | null;
  invalidScopes: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface ApiKeyLegacySummary {
  total: number;
  legacyInert: number;
  /** Chaves revogadas da organização; ausente em payload antigo. */
  revoked?: number;
}

export interface ApiKeyExpirationSummary {
  windowDays: number;
  expiringSoon: number;
  expired: number;
}

export interface ApiKeyUsageSummary {
  windowDays: number;
  neverUsed: number;
  stale: number;
}

export interface ApiKeyDeniedSummary {
  windowDays: number;
  total: number;
  byReason: Record<string, number>;
}

export interface ApiKeyWriteSummary {
  windowDays: number;
  total: number;
  byScope: Record<string, number>;
}

export interface ApiKeyLifecycleSummary {
  windowDays: number;
  created: number;
  revoked: number;
}

export interface ApiKeyScopeSummary {
  usableKeys: number;
  byScope: Record<string, number>;
  /** Criação ISO da utilizável mais antiga; ausente em payload antigo. */
  oldestUsableCreatedAt?: string | null;
}

export interface ApiKeyActivationStatus {
  /** Instante ISO da fotografia dos resumos; ausente em payload antigo. */
  generatedAt?: string | null;
  globalKillSwitchEnabled: boolean;
  organizationFlagEnabled: boolean;
  effectiveEnabled: boolean;
  organizationFlagKey: string;
  scopes: { grantable: string[]; reserved: string[] };
  legacySummary: ApiKeyLegacySummary;
  expirationSummary: ApiKeyExpirationSummary;
  usageSummary: ApiKeyUsageSummary;
  deniedSummary: ApiKeyDeniedSummary;
  writeSummary: ApiKeyWriteSummary;
  scopeSummary: ApiKeyScopeSummary;
  lifecycleSummary: ApiKeyLifecycleSummary;
}

export interface ApiKeyAuditEvent {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  actorId: string | null;
  apiKeyId: string | null;
  reason: string | null;
  scope: string | null;
  route: string | null;
  status: number | null;
  keyName: string | null;
  keyScopes: string[] | null;
  timestamp: string;
}

export interface ApiKeyAuditFilters {
  action?: string;
  apiKeyId?: string;
}

export interface ApiKeyAuditPage {
  events: ApiKeyAuditEvent[];
  pagination: { limit: number; offset: number; total: number; hasMore: boolean };
}

async function request<T>(endpoint: string, init?: RequestInit): Promise<T> {
  const token = localStorage.getItem('token');
  const response = await fetch(endpoint, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    throw new Error(data?.error || `Falha na requisição (${response.status}).`);
  }
  return data as T;
}

export const apiKeysApi = {
  list: () =>
    request<{ keys: ApiKeyListItem[]; legacySummary: ApiKeyLegacySummary }>('/api/api-keys'),
  activationStatus: () =>
    request<{ activation: ApiKeyActivationStatus }>('/api/api-keys/activation-status'),
  create: (input: { name: string; scopes: string[]; expiresInDays?: number | null }) =>
    request<{ key: ApiKeyListItem; rawKey: string }>('/api/api-keys', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  auditEvents: (offset = 0, limit = 20, filters: ApiKeyAuditFilters = {}) => {
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (filters.action) params.set('action', filters.action);
    if (filters.apiKeyId) params.set('apiKeyId', filters.apiKeyId);
    return request<ApiKeyAuditPage>(`/api/api-keys/audit-events?${params.toString()}`);
  },
  revoke: (id: string) =>
    request<{ success: true }>(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
