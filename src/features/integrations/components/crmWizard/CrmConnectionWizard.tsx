/**
 * N06 — Wizard guiado de conexão de CRM (37 Suri).
 *
 * Uma decisão por tela (frente 11, R1): escolher CRM → permissão →
 * informar API/webhook e validar → confirmar → primeiro relatório.
 * Reusa os endpoints já existentes / do PR #1511, sem duplicar o painel:
 *   POST /api/integrations/:provider/ping            (validar antes de salvar)
 *   POST /api/integrations/external-crm              (salvar conexão)
 *   GET  /api/integrations/external-crm/:id/mapping-report (primeiro relatório)
 * A credencial vive só neste componente, mascarada, e nunca é persistida
 * no progresso de retomada (ver crmWizardState.serializeWizardProgress).
 * Montagem na navegação/aba de Integrações: handoff para 31 Noa / dono da
 * tela — este componente não altera rotas nem navegação central (§14/§15).
 */
import { AlertTriangle, ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import { useEffect, useReducer, useRef, useState } from 'react';
import {
  activationChecklist,
  CRM_WIZARD_PROVIDERS,
  CRM_WIZARD_STEPS,
  type CrmWizardErrorCode,
  type CrmWizardProvider,
  type CrmWizardReportSummary,
  crmWizardReducer,
  describeWizardError,
  restoreWizardProgress,
  serializeWizardProgress,
  validateCredentialFormat,
  wizardProgress,
} from './crmWizardState.js';

export interface CrmWizardApi {
  validate(provider: CrmWizardProvider, credential: string): Promise<void>;
  save(provider: CrmWizardProvider, credential: string): Promise<string>;
  loadReport(connectionId: string): Promise<CrmWizardReportSummary>;
}

class WizardApiError extends Error {
  code: CrmWizardErrorCode;
  constructor(code: CrmWizardErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

function codeFromStatus(status: number): CrmWizardErrorCode {
  if (status === 401 || status === 403) return 'sem-permissao';
  if (status === 400) return 'credencial-invalida';
  if (status === 404) return 'crm-vazio';
  if (status >= 500) return 'rede';
  return 'desconhecido';
}

async function jsonOrThrow(res: Response): Promise<Record<string, unknown>> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new WizardApiError(
      codeFromStatus(res.status),
      typeof data.error === 'string' ? data.error : 'Falha na comunicação.',
    );
  }
  return data;
}

/** Cliente padrão sobre os endpoints existentes (mesmo contrato do ExternalCrmPanel). */
export const defaultCrmWizardApi: CrmWizardApi = {
  async validate(provider, credential) {
    let res: Response;
    try {
      res = await fetch(`/api/integrations/${provider}/ping`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          token: credential,
          apiKey: credential,
          accessToken: credential,
          webhookUrl: provider === 'bitrix' ? credential : undefined,
        }),
      });
    } catch {
      throw new WizardApiError('rede', 'Erro de comunicação ao validar.');
    }
    const data = await jsonOrThrow(res);
    if (data.valid === false) throw new WizardApiError('credencial-invalida', 'Chave recusada.');
  },
  async save(provider, credential) {
    let res: Response;
    try {
      res = await fetch('/api/integrations/external-crm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          provider,
          label: `${provider === 'bitrix' ? 'Bitrix24' : 'HubSpot'} Principal`,
          // Mesmo formato que o ExternalCrmPanel já salva hoje (bridge aceita apiKey).
          config: provider === 'bitrix' ? { apiKey: credential } : { accessToken: credential },
          inboundEventsEnabled: false,
        }),
      });
    } catch {
      throw new WizardApiError('rede', 'Erro de comunicação ao salvar.');
    }
    const data = await jsonOrThrow(res);
    const nested = data.connection as Record<string, unknown> | undefined;
    const id = (nested?.id ?? data.id) as string | undefined;
    if (id) return id;
    // Resposta sem id: busca a conexão mais recente do provedor (rota já usada pelo painel).
    const listRes = await fetch(`/api/integrations/external-crm?provider=${provider}`);
    const list = await jsonOrThrow(listRes);
    const connections = (list.connections ?? list.data ?? []) as Array<Record<string, unknown>>;
    const latest = connections[connections.length - 1];
    if (typeof latest?.id === 'string') return latest.id;
    throw new WizardApiError('desconhecido', 'Conexão salva, mas não localizada para o relatório.');
  },
  async loadReport(connectionId) {
    let res: Response;
    try {
      res = await fetch(`/api/integrations/external-crm/${connectionId}/mapping-report`);
    } catch {
      throw new WizardApiError('rede', 'Erro de comunicação ao gerar o relatório.');
    }
    const data = await jsonOrThrow(res);
    return data.report as CrmWizardReportSummary;
  },
};

const PROGRESS_KEY = 'birthub360:crm-wizard-progress';

export interface CrmConnectionWizardProps {
  api?: CrmWizardApi;
  /** Chamado ao concluir com relatório; a tela dona decide para onde navegar. */
  onFinish?: (connectionId: string) => void;
  /** Sem backend de convite ainda: se ausente, mostramos texto para copiar (sem fingir envio). */
  onInviteAdmin?: (provider: CrmWizardProvider) => void;
  onOtherCrm?: (name: string) => void;
}

export function CrmConnectionWizard({
  api = defaultCrmWizardApi,
  onFinish,
  onInviteAdmin,
  onOtherCrm,
}: CrmConnectionWizardProps) {
  const [state, dispatch] = useReducer(
    crmWizardReducer,
    null,
    () =>
      restoreWizardProgress(
        typeof window !== 'undefined' ? window.localStorage.getItem(PROGRESS_KEY) : null,
      ),
  );
  const [credential, setCredential] = useState('');
  const [showCredential, setShowCredential] = useState(false);
  const [formatError, setFormatError] = useState<string | null>(null);
  const [trimmedNotice, setTrimmedNotice] = useState(false);
  const [otherName, setOtherName] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);

  const providerMeta = CRM_WIZARD_PROVIDERS.find((p) => p.id === state.provider);
  const progress = wizardProgress(state);
  const busy =
    state.phase === 'validating' || state.phase === 'saving' || state.phase === 'loading-report';

  useEffect(() => {
    window.localStorage.setItem(PROGRESS_KEY, serializeWizardProgress(state));
  }, [state]);

  useEffect(() => {
    headingRef.current?.focus();
  }, [state.step]);

  // Retomada direto no relatório (conexão já salva): carrega sem pedir chave de novo.
  useEffect(() => {
    if (state.step === 'relatorio' && state.phase === 'loading-report' && state.connectionId && !state.report) {
      void loadReport(state.connectionId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.step, state.phase, state.connectionId]);

  async function loadReport(connectionId: string) {
    try {
      const report = await api.loadReport(connectionId);
      dispatch({ type: 'REPORT_LOADED', report });
    } catch (err) {
      dispatch({
        type: 'REPORT_FAILED',
        code: err instanceof WizardApiError ? err.code : 'desconhecido',
      });
    }
  }

  async function handleValidate() {
    if (!state.provider) return;
    const format = validateCredentialFormat(state.provider, credential);
    if (!format.ok) {
      setFormatError(format.message);
      return;
    }
    setFormatError(null);
    setTrimmedNotice(format.trimmedSpaces);
    dispatch({ type: 'START_VALIDATION' });
    try {
      await api.validate(state.provider, format.value);
      dispatch({ type: 'VALIDATION_SUCCEEDED' });
    } catch (err) {
      dispatch({
        type: 'VALIDATION_FAILED',
        code: err instanceof WizardApiError ? err.code : 'desconhecido',
      });
    }
  }

  async function handleSave() {
    if (!state.provider) return;
    const format = validateCredentialFormat(state.provider, credential);
    if (!format.ok) {
      setFormatError(format.message);
      dispatch({ type: 'BACK' });
      return;
    }
    dispatch({ type: 'START_SAVE' });
    try {
      const connectionId = await api.save(state.provider, format.value);
      setCredential(''); // segredo sai da memória da tela assim que salva
      dispatch({ type: 'SAVE_SUCCEEDED', connectionId });
      await loadReport(connectionId);
    } catch (err) {
      dispatch({
        type: 'SAVE_FAILED',
        code: err instanceof WizardApiError ? err.code : 'desconhecido',
      });
    }
  }

  const stepLabel = CRM_WIZARD_STEPS.find((s) => s.id === state.step)?.label;

  return (
    <section aria-label="Conectar seu CRM" className="rounded-2xl border border-line bg-surface p-6 space-y-5">
      <div>
        <p className="text-xs font-bold text-ink-2">
          Passo {progress.current} de {progress.total} — {stepLabel}
          {progress.remainingMinutes > 0 && ` · faltam cerca de ${progress.remainingMinutes} min`}
        </p>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-label="Progresso da conexão do CRM"
          className="mt-2 h-2 rounded-full bg-surface-2"
        >
          <div className="h-2 rounded-full bg-brand transition-all" style={{ width: `${progress.percent}%` }} />
        </div>
        <ol className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
          {CRM_WIZARD_STEPS.map((s, i) => (
            <li key={s.id} aria-current={s.id === state.step ? 'step' : undefined} className={i < progress.current - 1 ? 'font-bold text-ink' : undefined}>
              {i < progress.current - 1 ? '✓ ' : ''}
              {s.label}
            </li>
          ))}
        </ol>
      </div>

      <div aria-live="polite">
        {state.error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-200">
            <p className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {state.error.title}
            </p>
            <p className="mt-1">{state.error.whatHappened}</p>
            <p className="mt-1 font-semibold">{state.error.nextStep}</p>
          </div>
        )}
      </div>

      {state.step === 'escolher-crm' && !state.otherCrmName && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            Vamos ligar seu CRM e montar seu primeiro relatório
          </h2>
          <p className="text-sm text-ink-2">
            Você conecta o sistema onde sua equipe registra clientes e oportunidades, confere se
            está tudo certo e já vê o funil com os seus dados. Leva cerca de 10 minutos, e você
            pode parar e continuar depois.
          </p>
          <fieldset>
            <legend className="text-sm font-bold text-ink">Qual CRM sua equipe usa?</legend>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              {CRM_WIZARD_PROVIDERS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => dispatch({ type: 'SELECT_PROVIDER', provider: p.id })}
                  className="rounded-xl border border-line bg-surface-2 p-4 text-left hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <span className="font-bold text-ink">{p.displayName}</span>
                  <span className="mt-1 block text-xs text-ink-2">
                    Você vai precisar de acesso de administrador no {p.displayName} ou da ajuda de quem tem.
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-sm text-ink-2">
              Meu CRM é outro:
              <input
                value={otherName}
                onChange={(e) => setOtherName(e.target.value)}
                placeholder="Nome do CRM"
                className="ml-2 rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
            </label>
            <button
              type="button"
              disabled={!otherName.trim()}
              onClick={() => {
                dispatch({ type: 'SELECT_OTHER_CRM', name: otherName });
                onOtherCrm?.(otherName.trim());
              }}
              className="rounded-lg border border-line px-4 py-2 text-sm font-bold text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Continuar
            </button>
          </div>
          <p className="text-xs text-ink-2">
            Não sabe qual é? Procure o nome no topo da tela que sua equipe usa para registrar clientes.
          </p>
        </div>
      )}

      {state.step === 'escolher-crm' && state.otherCrmName && (
        <div className="space-y-3">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            Ainda não conectamos o {state.otherCrmName}
          </h2>
          <p className="text-sm text-ink-2">
            Hoje a conexão guiada funciona com Bitrix24 e HubSpot. Registramos seu interesse no{' '}
            {state.otherCrmName} e avisamos quando estiver pronto — sem promessa de prazo. Enquanto
            isso, você pode voltar e escolher um dos CRMs disponíveis.
          </p>
          <button
            type="button"
            onClick={() => dispatch({ type: 'RESTART' })}
            className="rounded-lg border border-line px-4 py-2 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Voltar e escolher outro CRM
          </button>
        </div>
      )}

      {state.step === 'permissao' && providerMeta && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            Você tem acesso de administrador no {providerMeta.displayName}?
          </h2>
          <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-ink-2">
            <p>
              <strong className="text-ink">O que vamos ler do seu {providerMeta.displayName}:</strong>{' '}
              empresas, contatos, oportunidades, etapas do funil, valores, responsáveis e datas.
            </p>
            <p className="mt-1">
              <strong className="text-ink">O que não fazemos:</strong> não apagamos nada, não
              alteramos suas oportunidades e não enviamos mensagem para seus clientes. Você pode
              desligar a conexão quando quiser, aqui ou direto no seu {providerMeta.displayName}.
            </p>
          </div>
          {state.phase === 'awaiting-admin' ? (
            <div className="space-y-2 text-sm text-ink-2" role="status">
              <p className="font-bold text-ink">Conta aguardando conexão</p>
              <p>
                {onInviteAdmin
                  ? 'Convite registrado. Avisamos você quando a conexão for concluída; o que já foi feito está salvo.'
                  : 'Envie este texto para quem administra o CRM da empresa:'}
              </p>
              {!onInviteAdmin && (
                <blockquote className="rounded-xl border border-line bg-surface-2 p-3 text-ink">
                  Olá! Estou configurando o acompanhamento comercial e preciso de alguém com acesso
                  de administrador no {providerMeta.displayName} para autorizar a conexão. Leva
                  poucos minutos e nenhuma senha é compartilhada. Pode me ajudar?
                </blockquote>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => dispatch({ type: 'ANSWER_PERMISSION', hasAdminAccess: true })} className="rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                Sim, tenho acesso
              </button>
              <button type="button" onClick={() => dispatch({ type: 'ANSWER_PERMISSION', hasAdminAccess: false })} className="rounded-xl border border-line px-5 py-2.5 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                Não tenho
              </button>
              {state.hasAdminAccess === false && (
                <button
                  type="button"
                  onClick={() => {
                    if (state.provider) onInviteAdmin?.(state.provider);
                    dispatch({ type: 'INVITE_ADMIN' });
                  }}
                  className="rounded-xl border border-line px-5 py-2.5 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Convidar quem administra
                </button>
              )}
            </div>
          )}
          <p className="text-xs text-ink-2">
            Não sabe? No {providerMeta.displayName}, procure nas configurações se você consegue
            gerenciar usuários ou integrações. Se não conseguir, escolha “Não tenho” — há caminho
            alternativo, sem beco sem saída.
          </p>
        </div>
      )}

      {state.step === 'conectar' && providerMeta && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            Cole a chave do {providerMeta.displayName} e valide
          </h2>
          <p className="text-sm text-ink-2">{providerMeta.credentialHelp}</p>
          <div>
            <label htmlFor="crm-wizard-credential" className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <Lock className="h-4 w-4" /> {providerMeta.credentialLabel}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                id="crm-wizard-credential"
                type={showCredential ? 'text' : 'password'}
                autoComplete="off"
                value={credential}
                onChange={(e) => setCredential(e.target.value)}
                placeholder={providerMeta.credentialPlaceholder}
                aria-describedby="crm-wizard-credential-help"
                aria-invalid={formatError !== null}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              />
              <button
                type="button"
                onClick={() => setShowCredential((v) => !v)}
                aria-label={showCredential ? 'Esconder chave' : 'Mostrar chave enquanto digita'}
                className="rounded-lg border border-line px-3 text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {showCredential ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <p id="crm-wizard-credential-help" className="mt-1 text-xs text-ink-2">
              A chave fica guardada de forma protegida e nunca aparece de novo na tela depois de salva.
            </p>
            {trimmedNotice && (
              <p className="mt-1 text-xs text-ink-2">Removemos espaços do começo/fim da chave colada.</p>
            )}
            {formatError && (
              <p role="alert" className="mt-1 text-sm font-semibold text-red-700 dark:text-red-300">
                {formatError}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={busy || !credential.trim()}
            onClick={() => void handleValidate()}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:brightness-110 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {state.phase === 'validating' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {state.phase === 'validating' ? `Falando com seu ${providerMeta.displayName}…` : 'Validar conexão'}
          </button>
          {state.phase === 'validating' && (
            <p className="text-xs text-ink-2" role="status">
              Estamos testando a chave agora, sem salvar nada ainda. Costuma levar poucos segundos.
            </p>
          )}
        </div>
      )}

      {state.step === 'confirmar' && providerMeta && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold text-ink outline-none">
            <CheckCircle2 className="h-5 w-5 text-brand" /> Conexão com o {providerMeta.displayName} validada
          </h2>
          <p className="text-sm text-ink-2">
            A chave funcionou. Ao confirmar, salvamos a conexão de forma protegida e já geramos seu
            primeiro relatório — somente leitura no seu CRM, sem alterar nada lá.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:brightness-110 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {state.phase === 'saving' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {state.phase === 'saving' ? 'Salvando conexão…' : 'Confirmar e ver meu primeiro relatório'}
          </button>
        </div>
      )}

      {state.step === 'relatorio' && (
        <div className="space-y-4">
          <h2 ref={headingRef} tabIndex={-1} className="text-lg font-bold text-ink outline-none">
            Seu primeiro relatório
          </h2>
          {state.phase === 'loading-report' && (
            <p className="flex items-center gap-2 text-sm text-ink-2" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Mapeando as etapas do seu funil e trazendo uma amostra das oportunidades… Pode fechar
              esta aba e voltar: a conexão já está salva.
            </p>
          )}
          {state.error && state.connectionId && (
            <button
              type="button"
              onClick={() => void loadReport(state.connectionId as string)}
              className="rounded-xl border border-line px-5 py-2.5 text-sm font-bold text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Tentar gerar o relatório de novo
            </button>
          )}
          {state.report && state.report.sampleSize === 0 && (
            <div className="rounded-xl border border-line bg-surface-2 p-4 text-sm text-ink-2" role="status">
              <p className="font-bold text-ink">{describeWizardError('crm-vazio', providerMeta?.displayName ?? 'seu CRM').title}</p>
              <p className="mt-1">{describeWizardError('crm-vazio', providerMeta?.displayName ?? 'seu CRM').whatHappened}</p>
              <p className="mt-1 font-semibold">{describeWizardError('crm-vazio', providerMeta?.displayName ?? 'seu CRM').nextStep}</p>
            </div>
          )}
          {state.report && state.report.sampleSize > 0 && (
            <div className="space-y-3">
              <p className="text-sm text-ink-2">
                Pronto: este é o seu funil, com os dados da sua empresa (amostra de{' '}
                {state.report.sampleSize} registro(s)
                {state.report.totalReported != null && ` de ${state.report.totalReported} no CRM`}).
              </p>
              <p className="text-sm font-bold text-ink">
                Abertos: {state.report.totals.open} · Ganhos: {state.report.totals.won} · Perdidos:{' '}
                {state.report.totals.lost}
                {state.report.totals.winRate != null &&
                  ` · Taxa de ganho: ${Math.round(state.report.totals.winRate * 100)}%`}
              </p>
              <ul className="space-y-1 text-sm">
                {state.report.stages.map((stage) => (
                  <li key={stage.stageId} className="flex justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
                    <span className="text-ink-2">{stage.stageLabel}</span>
                    <span className="font-mono font-bold text-ink">{stage.recordCount}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-ink-2">
                Contagens da amostra; ganhos e perdas inferidos do nome da etapa — confira o
                mapeamento antes de usar para metas.
              </p>
              {onFinish && state.connectionId && (
                <button
                  type="button"
                  onClick={() => onFinish(state.connectionId as string)}
                  className="rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-on-brand hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  Ir para o acompanhamento comercial
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        {state.step !== 'escolher-crm' && state.step !== 'relatorio' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => dispatch({ type: 'BACK' })}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-ink disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar
          </button>
        ) : (
          <span />
        )}
        <ul aria-label="Checklist de ativação" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
          {activationChecklist(state).map((item) => (
            <li key={item.id} className={item.done ? 'font-bold text-ink' : undefined}>
              {item.done ? '✓' : '○'} {item.label}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
