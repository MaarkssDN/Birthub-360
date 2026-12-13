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
}

export interface ApiKeyActivationStatus {
  globalKillSwitchEnabled: boolean;
  organizationFlagEnabled: boolean;
  effectiveEnabled: boolean;
  organizationFlagKey: string;
  scopes: { grantable: string[]; reserved: string[] };
  legacySummary: ApiKeyLegacySummary;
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
  revoke: (id: string) =>
    request<{ success: true }>(`/api/api-keys/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
