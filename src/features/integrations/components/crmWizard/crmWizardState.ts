/**
 * N06 — Wizard de conexão de CRM (37 Suri, UX Research e Onboarding Interativo).
 *
 * Máquina de estados pura do fluxo guiado: escolher CRM → permissão →
 * informar API/webhook e validar → confirmar e salvar → primeiro relatório.
 *
 * Não duplica o PR #1511: o painel por CRM (ExternalCrmPanel), o botão
 * "Mapear CRM" e os endpoints continuam sendo a base. Este módulo só
 * orquestra a ordem, as guardas e os estados (loading/empty/error) da
 * jornada especificada na frente 11. Sem rede, sem segredo persistido:
 * a credencial nunca entra no estado serializável de retomada.
 */

export type CrmWizardProvider = 'bitrix' | 'hubspot';

export type CrmWizardStep =
  | 'escolher-crm'
  | 'permissao'
  | 'conectar'
  | 'confirmar'
  | 'relatorio';

export const CRM_WIZARD_STEPS: ReadonlyArray<{ id: CrmWizardStep; label: string; minutes: number }> = [
  { id: 'escolher-crm', label: 'Escolher seu CRM', minutes: 1 },
  { id: 'permissao', label: 'Confirmar permissão', minutes: 1 },
  { id: 'conectar', label: 'Conectar e validar', minutes: 4 },
  { id: 'confirmar', label: 'Confirmar', minutes: 1 },
  { id: 'relatorio', label: 'Primeiro relatório', minutes: 3 },
];

export const CRM_WIZARD_PROVIDERS: ReadonlyArray<{
  id: CrmWizardProvider;
  displayName: string;
  credentialLabel: string;
  credentialHelp: string;
  credentialPlaceholder: string;
}> = [
  {
    id: 'bitrix',
    displayName: 'Bitrix24',
    credentialLabel: 'URL do webhook de entrada',
    credentialHelp:
      'Endereço secreto que o Bitrix24 gera para outro sistema conversar com ele. Gere em Bitrix24 → Aplicativos → Webhooks → Webhook de entrada, com permissão de leitura de CRM. Nunca envie esse endereço por e-mail ou WhatsApp — nem para o nosso suporte.',
    credentialPlaceholder: 'https://suaempresa.bitrix24.com.br/rest/1/xxxxxx/',
  },
  {
    id: 'hubspot',
    displayName: 'HubSpot',
    credentialLabel: 'Chave de acesso (token do aplicativo privado)',
    credentialHelp:
      'Código secreto gerado em HubSpot → Configurações → Integrações → Aplicativos privados, só com permissão de leitura de negócios, empresas e contatos. Nunca envie essa chave por e-mail ou WhatsApp — nem para o nosso suporte.',
    credentialPlaceholder: 'Cole aqui a chave gerada no HubSpot',
  },
];

export type CrmWizardErrorCode =
  | 'credencial-invalida'
  | 'sem-permissao'
  | 'crm-vazio'
  | 'rede'
  | 'desconhecido';

export interface CrmWizardError {
  code: CrmWizardErrorCode;
  title: string;
  whatHappened: string;
  nextStep: string;
}

/** Molde único de erro da frente 11 (§7.1): o que houve + causa + o que fazer. */
export function describeWizardError(code: CrmWizardErrorCode, providerName: string): CrmWizardError {
  switch (code) {
    case 'credencial-invalida':
      return {
        code,
        title: `O ${providerName} não aceitou essa chave`,
        whatHappened:
          'Geralmente é cópia incompleta, espaço no começo ou no fim, ou chave gerada sem permissão de leitura.',
        nextStep: 'Confira a chave no seu CRM, cole de novo inteira e toque em Validar conexão.',
      };
    case 'sem-permissao':
      return {
        code,
        title: 'Sua conta não pode liberar esse acesso',
        whatHappened: `Quem conecta precisa ser administrador no ${providerName} ou ter permissão de leitura dos negócios.`,
        nextStep: 'Convide quem administra o CRM da empresa — a conta fica aguardando e nada se perde.',
      };
    case 'crm-vazio':
      return {
        code,
        title: 'Conectamos, mas não encontramos oportunidades',
        whatHappened:
          'Pode ser a conta de outra empresa, um ambiente de testes ou um funil ainda vazio.',
        nextStep: 'Confira se é a conta certa do CRM. Se for, o relatório abre assim que houver oportunidades registradas.',
      };
    case 'rede':
      return {
        code,
        title: `Não conseguimos falar com seu ${providerName} agora`,
        whatHappened: 'Pode ser instabilidade lá ou na sua conexão. Nada foi salvo ainda.',
        nextStep: 'Aguarde alguns minutos e tente de novo. Você pode fechar esta aba e continuar depois.',
      };
    default:
      return {
        code: 'desconhecido',
        title: 'Não conseguimos concluir agora',
        whatHappened: 'Algo inesperado aconteceu e nenhum dado foi alterado no seu CRM.',
        nextStep: 'Tente de novo. Se continuar, fale com o suporte — enviamos o contexto, sem nenhuma chave sua.',
      };
  }
}

export type CrmWizardPhase =
  | 'idle'
  | 'validating'
  | 'saving'
  | 'loading-report'
  | 'awaiting-admin'
  | 'done';

export interface CrmWizardReportSummary {
  sampleSize: number;
  totalReported: number | null;
  stages: Array<{ stageId: string; stageLabel: string; recordCount: number; outcome: string }>;
  totals: { open: number; won: number; lost: number; winRate: number | null };
}

export interface CrmWizardState {
  step: CrmWizardStep;
  provider: CrmWizardProvider | null;
  /** 'outro' = CRM ainda sem conector: estado vazio honesto, sem promessa de prazo. */
  otherCrmName: string | null;
  hasAdminAccess: boolean | null;
  phase: CrmWizardPhase;
  error: CrmWizardError | null;
  validated: boolean;
  connectionId: string | null;
  report: CrmWizardReportSummary | null;
}

export const initialCrmWizardState: CrmWizardState = {
  step: 'escolher-crm',
  provider: null,
  otherCrmName: null,
  hasAdminAccess: null,
  phase: 'idle',
  error: null,
  validated: false,
  connectionId: null,
  report: null,
};

export type CrmWizardEvent =
  | { type: 'SELECT_PROVIDER'; provider: CrmWizardProvider }
  | { type: 'SELECT_OTHER_CRM'; name: string }
  | { type: 'ANSWER_PERMISSION'; hasAdminAccess: boolean }
  | { type: 'INVITE_ADMIN' }
  | { type: 'START_VALIDATION' }
  | { type: 'VALIDATION_SUCCEEDED' }
  | { type: 'VALIDATION_FAILED'; code: CrmWizardErrorCode }
  | { type: 'START_SAVE' }
  | { type: 'SAVE_SUCCEEDED'; connectionId: string }
  | { type: 'SAVE_FAILED'; code: CrmWizardErrorCode }
  | { type: 'REPORT_LOADED'; report: CrmWizardReportSummary }
  | { type: 'REPORT_FAILED'; code: CrmWizardErrorCode }
  | { type: 'BACK' }
  | { type: 'RESTART' };

function providerName(state: CrmWizardState): string {
  return CRM_WIZARD_PROVIDERS.find((p) => p.id === state.provider)?.displayName ?? 'seu CRM';
}

const busy = (s: CrmWizardState) =>
  s.phase === 'validating' || s.phase === 'saving' || s.phase === 'loading-report';

export function crmWizardReducer(state: CrmWizardState, event: CrmWizardEvent): CrmWizardState {
  switch (event.type) {
    case 'RESTART':
      return initialCrmWizardState;
    case 'SELECT_PROVIDER':
      if (busy(state)) return state;
      // Trocar de CRM invalida validação/conexão anteriores (nunca reaproveitar chave).
      return {
        ...initialCrmWizardState,
        provider: event.provider,
        step: 'permissao',
      };
    case 'SELECT_OTHER_CRM':
      if (busy(state)) return state;
      return { ...initialCrmWizardState, otherCrmName: event.name.trim() || 'outro CRM' };
    case 'ANSWER_PERMISSION': {
      if (state.step !== 'permissao' || !state.provider) return state;
      if (!event.hasAdminAccess) {
        return {
          ...state,
          hasAdminAccess: false,
          error: describeWizardError('sem-permissao', providerName(state)),
        };
      }
      return { ...state, hasAdminAccess: true, error: null, step: 'conectar' };
    }
    case 'INVITE_ADMIN':
      if (state.hasAdminAccess !== false) return state;
      return { ...state, phase: 'awaiting-admin', error: null };
    case 'START_VALIDATION':
      if (state.step !== 'conectar' || busy(state)) return state;
      return { ...state, phase: 'validating', error: null, validated: false };
    case 'VALIDATION_SUCCEEDED':
      if (state.phase !== 'validating') return state;
      return { ...state, phase: 'idle', validated: true, error: null, step: 'confirmar' };
    case 'VALIDATION_FAILED':
      if (state.phase !== 'validating') return state;
      // Fica em 'conectar' para corrigir sem redigitar o resto (frente 11, etapa 3).
      return {
        ...state,
        phase: 'idle',
        validated: false,
        error: describeWizardError(event.code, providerName(state)),
      };
    case 'START_SAVE':
      if (state.step !== 'confirmar' || !state.validated || busy(state)) return state;
      return { ...state, phase: 'saving', error: null };
    case 'SAVE_SUCCEEDED':
      if (state.phase !== 'saving') return state;
      return {
        ...state,
        phase: 'loading-report',
        connectionId: event.connectionId,
        step: 'relatorio',
        error: null,
      };
    case 'SAVE_FAILED':
      if (state.phase !== 'saving') return state;
      return {
        ...state,
        phase: 'idle',
        error: describeWizardError(event.code, providerName(state)),
      };
    case 'REPORT_LOADED':
      if (state.step !== 'relatorio') return state;
      return { ...state, phase: 'done', report: event.report, error: null };
    case 'REPORT_FAILED':
      if (state.step !== 'relatorio') return state;
      // Conexão já salva: erro do relatório não desfaz a conexão; permite tentar de novo.
      return {
        ...state,
        phase: 'idle',
        error: describeWizardError(event.code, providerName(state)),
      };
    case 'BACK': {
      if (busy(state)) return state;
      const idx = CRM_WIZARD_STEPS.findIndex((s) => s.id === state.step);
      if (idx <= 0) return state;
      // Voltar do relatório para 'confirmar' re-salvaria: proibido (conexão já existe).
      if (state.step === 'relatorio') return state;
      return { ...state, step: CRM_WIZARD_STEPS[idx - 1].id, error: null, phase: 'idle' };
    }
    default:
      return state;
  }
}

/** Validação de formato antes de chamar o servidor (não substitui o ping real). */
export function validateCredentialFormat(
  provider: CrmWizardProvider,
  raw: string,
): { ok: true; value: string; trimmedSpaces: boolean } | { ok: false; message: string } {
  const value = raw.trim();
  const trimmedSpaces = value !== raw;
  if (!value) return { ok: false, message: 'Cole a chave gerada no seu CRM para continuar.' };
  if (/\s/.test(value)) {
    return {
      ok: false,
      message:
        'Essa chave tem espaço no meio — provavelmente a cópia veio incompleta. Copie de novo, inteira.',
    };
  }
  if (provider === 'bitrix') {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return {
        ok: false,
        message:
          'Isso não parece o endereço do webhook do Bitrix24. Ele começa com https:// e contém /rest/. Confira o passo a passo ao lado.',
      };
    }
    if (url.protocol !== 'https:' || !url.pathname.includes('/rest/')) {
      return {
        ok: false,
        message:
          'Isso não parece o endereço do webhook do Bitrix24. Ele começa com https:// e contém /rest/. Confira o passo a passo ao lado.',
      };
    }
  }
  if (provider === 'hubspot' && value.length < 10) {
    return {
      ok: false,
      message:
        'Isso parece curto demais para ser a chave do HubSpot — pode ser uma senha. Não guarde senhas aqui: gere a chave do aplicativo privado e cole aqui.',
    };
  }
  return { ok: true, value, trimmedSpaces };
}

export function wizardProgress(state: CrmWizardState): {
  current: number;
  total: number;
  percent: number;
  remainingMinutes: number;
} {
  const idx = CRM_WIZARD_STEPS.findIndex((s) => s.id === state.step);
  const remaining = CRM_WIZARD_STEPS.slice(idx).reduce((acc, s) => acc + s.minutes, 0);
  return {
    current: idx + 1,
    total: CRM_WIZARD_STEPS.length,
    percent: Math.round(((idx + (state.phase === 'done' ? 1 : 0)) / CRM_WIZARD_STEPS.length) * 100),
    remainingMinutes: state.phase === 'done' ? 0 : remaining,
  };
}

/** Checklist de ativação (frente 11 §6.8): marca só com evidência do sistema. */
export function activationChecklist(state: CrmWizardState): Array<{
  id: string;
  label: string;
  done: boolean;
}> {
  return [
    { id: 'crm-escolhido', label: 'CRM escolhido', done: state.provider !== null },
    { id: 'permissao', label: 'Permissão de administrador confirmada', done: state.hasAdminAccess === true },
    { id: 'validado', label: 'Conexão validada com o CRM', done: state.validated },
    { id: 'conectado', label: 'CRM conectado e salvo', done: state.connectionId !== null },
    {
      id: 'relatorio',
      label: 'Primeiro relatório aberto',
      done: state.report !== null && state.report.sampleSize > 0,
    },
  ];
}

/**
 * Retomada (frente 11, R2): serializa só o progresso — NUNCA a credencial.
 * Quem volta cai na etapa onde parou; se parou em 'confirmar' sem conexão
 * salva, volta para 'conectar' porque a chave precisa ser colada de novo.
 */
export function serializeWizardProgress(state: CrmWizardState): string {
  return JSON.stringify({
    step: state.step,
    provider: state.provider,
    otherCrmName: state.otherCrmName,
    hasAdminAccess: state.hasAdminAccess,
    connectionId: state.connectionId,
  });
}

export function restoreWizardProgress(json: string | null): CrmWizardState {
  if (!json) return initialCrmWizardState;
  try {
    const data = JSON.parse(json) as Partial<CrmWizardState>;
    const provider =
      data.provider === 'bitrix' || data.provider === 'hubspot' ? data.provider : null;
    if (!provider) {
      return {
        ...initialCrmWizardState,
        otherCrmName: typeof data.otherCrmName === 'string' ? data.otherCrmName : null,
      };
    }
    const connectionId = typeof data.connectionId === 'string' ? data.connectionId : null;
    let step: CrmWizardStep =
      data.step && CRM_WIZARD_STEPS.some((s) => s.id === data.step) ? data.step : 'permissao';
    if ((step === 'confirmar' || step === 'relatorio') && !connectionId) step = 'conectar';
    if (step === 'relatorio' && connectionId) step = 'relatorio';
    return {
      ...initialCrmWizardState,
      step,
      provider,
      hasAdminAccess: data.hasAdminAccess === true ? true : data.hasAdminAccess === false ? false : null,
      connectionId,
      validated: connectionId !== null,
      phase: step === 'relatorio' ? 'loading-report' : 'idle',
    };
  } catch {
    return initialCrmWizardState;
  }
}
