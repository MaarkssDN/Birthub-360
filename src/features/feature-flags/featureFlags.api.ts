import { api } from '../../lib/api.js';

/** Origem do valor efetivo resolvido no servidor (kill-switch > override > rollout > default). */
export type FeatureFlagSource = 'kill-switch' | 'override' | 'rollout' | 'default';

export interface ResolvedFeatureFlag {
  key: string;
  description: string;
  enabled: boolean;
  isOverridden: boolean;
  /** Opcional para tolerar resposta de servidor anterior a esta fatia. Só leitura. */
  source?: FeatureFlagSource;
  /** Percentual de rollout do catálogo (0–100) ou null sem rollout. Só leitura: percentual
   *  e kill-switch nunca são editáveis por ADMIN de tenant. */
  rolloutPercentage?: number | null;
  /** Id do ADMIN que fez a última alteração do override — só presente quando `isOverridden`. */
  updatedByUserId?: string | null;
  /** Quando o override foi alterado pela última vez — string ISO (serializada via JSON). */
  updatedAt?: string | null;
}

export const featureFlagsApi = {
  list: () => api.get<ResolvedFeatureFlag[]>('/api/feature-flags'),
  setOverride: (key: string, enabled: boolean) =>
    api.put<ResolvedFeatureFlag>(`/api/feature-flags/${encodeURIComponent(key)}`, { enabled }),
  clearOverride: (key: string) =>
    api.delete<ResolvedFeatureFlag>(`/api/feature-flags/${encodeURIComponent(key)}`),
};
