import { api, resolveApiUrl } from '../../../lib/api.js';
import { isModuleNotReadyPayload } from '../lib/moduleNotReady.js';

/** Payload fora do contrato é erro explícito — nunca sucesso/lista vazia fabricada. */
function malformed(endpoint: string): Error {
  return new Error(`Resposta inesperada da API de voz (${endpoint}). Nada foi presumido.`);
}

export type VoiceModuleAvailability =
  | { state: 'ready' }
  | { state: 'not-ready'; reason: string }
  | { state: 'unknown'; reason: string };

export interface VoiceHubConnectionSummary {
  id: string;
  label: string;
  baseUrl: string;
  agentId: string | null;
  enabled: boolean;
  hasApiKey: boolean;
  hasWebhookSecret: boolean;
  createdAt: string | Date;
}

export interface ColdCallStatusData {
  enabled: boolean;
  window: { startHour: number; endHour: number; daysOfWeek: number[] };
  policy: { maxDailyCalls: number; retryIntervalMinutes: number };
  recentRuns: Array<{
    id: string;
    runAt: string | Date;
    totalAttempted: number;
    totalAnswered: number;
    totalScheduled: number;
    errorSummary?: string | null;
  }>;
}

export interface OutboundCallResult {
  sessionId?: string;
  callSid?: string;
  status: string;
}

export interface SuppressionItem {
  id: string;
  phone: string;
  source: string;
  reason?: string | null;
  leadId?: string | null;
  createdAt: string | Date;
}

export interface ThreeCXConnectionSummary {
  id: string;
  label: string;
  pbxUrl: string;
  extension: string;
  autoDialEnabled: boolean;
  createdAt: string | Date;
}

export interface VoiceCallSummary {
  id: string;
  leadId: string;
  leadTitle: string | null;
  outcome: string;
  durationSeconds: number;
  summary: string | null;
  recordingUrl: string | null;
  createdAt: string | Date;
}

export interface VoiceCallDetail extends VoiceCallSummary {
  transcript: string | null;
  providerCallId?: string;
}

export interface VoiceCallListPage {
  calls: VoiceCallSummary[];
  nextCursor: string | null;
}

export interface DailyCallPoint {
  /** Dia civil em America/Sao_Paulo, formato YYYY-MM-DD. */
  date: string;
  /** Chamadas registradas (VoiceCallLog) naquele dia, no tenant da sessão. */
  calls: number;
}

export interface DailyCallsReport {
  days: number;
  timezone: string;
  series: DailyCallPoint[];
}

export interface VoiceCadenceRunSummary {
  id: string;
  leadId: string;
  sequenceId: string;
  status: string;
  currentTouchIndex: number;
  attempts: Array<{
    touchOrder: number;
    channel: string;
    attemptedAt: string;
    result: string;
    error?: string | null;
  }>;
}

export const voiceHubApi = {
  /** Lista conexões ativas do Birth Voices Hub por organização.
   *  Falhas propagam (throw) — engolir o erro aqui fazia a UI exibir "Aguardando
   *  Configuração"/listas vazias como se fosse estado real do tenant. */
  getConnections: async (): Promise<VoiceHubConnectionSummary[]> => {
    const response = await api.get<
      VoiceHubConnectionSummary[] | { data?: VoiceHubConnectionSummary[] }
    >('/api/integrations/birth-voice/connections');
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    throw malformed('connections');
  },

  /** Consulta o status da campanha e fila de prospecção fria do SDR de voz */
  getColdCallStatus: async (): Promise<ColdCallStatusData | null> => {
    const response = await api.get<ColdCallStatusData | { data?: ColdCallStatusData }>(
      '/api/integrations/birth-voice/cold-call/status',
    );
    if (response && 'enabled' in response) return response as ColdCallStatusData;
    if (response?.data && 'enabled' in response.data) return response.data;
    throw malformed('cold-call/status');
  },

  /** Dispara uma chamada telefônica do SDR de voz para o lead informado */
  callLead: async (
    leadId: string,
    agentType: 'sdr' | 'nps' | 'reactivation' = 'sdr',
  ): Promise<OutboundCallResult> => {
    const response = await api.post<{ data?: OutboundCallResult; success?: boolean }>(
      `/api/integrations/birth-voice/call/${encodeURIComponent(leadId)}`,
      { agentType },
    );
    const result =
      response && 'status' in response
        ? (response as unknown as OutboundCallResult)
        : response?.data;
    if (result && typeof result.status === 'string' && result.status) return result;
    throw malformed('call');
  },

  /** Consulta a lista interna de telefones em opt-out/bloqueio */
  getSuppressions: async (): Promise<SuppressionItem[]> => {
    const response = await api.get<SuppressionItem[] | { data?: SuppressionItem[] }>(
      '/api/integrations/birth-voice/suppressions',
    );
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    throw malformed('suppressions');
  },

  /** Registra bloqueio manual de telefone (opt-out imediato LGPD) */
  addSuppression: async (input: {
    phone: string;
    reason?: string;
    leadId?: string;
  }): Promise<void> => {
    await api.post('/api/integrations/birth-voice/suppressions', input);
  },

  /** Lista conexões ativas do PABX 3CX */
  get3CXConnections: async (): Promise<ThreeCXConnectionSummary[]> => {
    const response = await api.get<
      ThreeCXConnectionSummary[] | { data?: ThreeCXConnectionSummary[] }
    >('/api/integrations/3cx/connections');
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    throw malformed('3cx/connections');
  },

  /** Lista as chamadas de voz IA registradas (VoiceCallLog) do tenant — endpoint canônico
   *  `/api/integrations/birth-voice/calls`, que substitui o legado gated `/api/voice-hub/call-logs`
   *  (503 MODULE_NOT_READY — ver handoff 65-para-00-voicehub-503-gate). */
  getVoiceCalls: async (limit = 50): Promise<VoiceCallListPage> => {
    const response = await api.get<
      VoiceCallListPage | { data?: VoiceCallListPage } | { calls?: VoiceCallSummary[] }
    >(`/api/integrations/birth-voice/calls?limit=${Math.min(Math.max(limit, 1), 100)}`);
    const payload =
      response && typeof response === 'object' && 'data' in response && response.data
        ? response.data
        : response;
    if (
      !payload ||
      typeof payload !== 'object' ||
      !('calls' in payload) ||
      !Array.isArray(payload.calls)
    ) {
      throw malformed('calls');
    }
    const calls = payload.calls;
    const nextCursor =
      payload && typeof payload === 'object' && 'nextCursor' in payload
        ? ((payload as VoiceCallListPage).nextCursor ?? null)
        : null;
    return { calls, nextCursor };
  },

  /** Volume diário real de chamadas registradas do tenant (ADMIN/GESTOR no backend).
   *  Erro propaga: engolir aqui faria a tela mostrar zero como se fosse dado real. */
  getDailyCalls: async (days = 30): Promise<DailyCallsReport> => {
    const clamped = Math.min(Math.max(Math.trunc(days) || 30, 1), 90);
    const response = await api.get<DailyCallsReport | { data?: DailyCallsReport }>(
      `/api/integrations/birth-voice/calls/daily?days=${clamped}`,
    );
    const report =
      response && typeof response === 'object' && 'data' in response && response.data
        ? response.data
        : (response as DailyCallsReport);
    return {
      days: report?.days ?? clamped,
      timezone: report?.timezone ?? 'America/Sao_Paulo',
      series: Array.isArray(report?.series) ? report.series : [],
    };
  },

  /** Detalhe de uma chamada (inclui transcrição integral e URL de gravação). */
  getVoiceCall: async (id: string): Promise<VoiceCallDetail | null> => {
    const response = await api.get<VoiceCallDetail | { data?: VoiceCallDetail }>(
      `/api/integrations/birth-voice/calls/${encodeURIComponent(id)}`,
    );
    const detail =
      response && typeof response === 'object' && 'data' in response && response.data
        ? response.data
        : (response as VoiceCallDetail);
    if (detail && typeof detail.id === 'string' && detail.id) return detail;
    throw malformed('calls/:id');
  },

  /** Consulta cadências ativas para verificar toques de voz pendentes */
  getActiveVoiceCadences: async (): Promise<VoiceCadenceRunSummary[]> => {
    const response = await api.get<VoiceCadenceRunSummary[] | { data?: VoiceCadenceRunSummary[] }>(
      '/api/cadence/runs?status=Active',
    );
    if (!Array.isArray(response) && !Array.isArray(response?.data)) {
      throw malformed('cadence/runs');
    }
    const runs = (Array.isArray(response) ? response : response.data) as VoiceCadenceRunSummary[];
    return runs.filter((run: VoiceCadenceRunSummary) =>
      run.attempts?.some((attempt: { channel: string }) => attempt.channel === 'voice'),
    );
  },

  /**
   * Disponibilidade real do módulo de voz: sonda o prefixo legado
   * `/api/voice-hub/*`. 503 MODULE_NOT_READY = gate intencional fechado;
   * 2xx = pronto; qualquer outra coisa = desconhecido (nunca presumir pronto).
   */
  getVoiceModuleAvailability: async (): Promise<VoiceModuleAvailability> => {
    let res: Response;
    try {
      const token = typeof localStorage !== 'undefined' ? localStorage.getItem('token') : null;
      res = await fetch(resolveApiUrl('/api/voice-hub/status'), {
        credentials: 'include',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    } catch {
      return { state: 'unknown', reason: 'Não foi possível confirmar a disponibilidade do Voice Hub.' };
    }
    const body: unknown = await res.json().catch(() => null);
    if (isModuleNotReadyPayload(body)) return { state: 'not-ready', reason: body.error };
    if (res.ok) return { state: 'ready' };
    return {
      state: 'unknown',
      reason: `Disponibilidade do Voice Hub não confirmada (HTTP ${res.status}).`,
    };
  },
};
