import {
  AlertCircle,
  Layers,
  Mic,
  Phone,
  PhoneCall,
  PhoneOff,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../../components/ui/Badge.js';
import { Button } from '../../../components/ui/Button.js';
import { Card } from '../../../components/ui/Card.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import { toast } from '../../../lib/toast.js';
import {
  type ColdCallStatusData,
  type SuppressionItem,
  type ThreeCXConnectionSummary,
  type VoiceCadenceRunSummary,
  type VoiceHubConnectionSummary,
  type VoiceModuleAvailability,
  voiceHubApi,
} from '../api/voiceHub.api.js';
import { logger } from '../../../lib/logger.js';

// Fatia A (Lena 65): disponibilidade derivada da resposta real do backend
// (voiceHubApi.getVoiceModuleAvailability sonda /api/voice-hub/*), nunca de
// constante de build. Discador só habilita com estado 'ready' confirmado;
// 'not-ready' (503 MODULE_NOT_READY) e 'unknown' mantêm a ação desabilitada
// com o motivo medido — simulado/presumido nunca é apresentado como real.

export function VoiceHubView() {
  const [connections, setConnections] = useState<VoiceHubConnectionSummary[]>([]);
  const [threeCxConns, setThreeCxConns] = useState<ThreeCXConnectionSummary[]>([]);
  const [coldCallStatus, setColdCallStatus] = useState<ColdCallStatusData | null>(null);
  const [suppressions, setSuppressions] = useState<SuppressionItem[]>([]);
  const [voiceCadences, setVoiceCadences] = useState<VoiceCadenceRunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [availability, setAvailability] = useState<VoiceModuleAvailability>({
    state: 'unknown',
    reason: 'Confirmando a disponibilidade do Voice Hub…',
  });
  const voiceUnavailable = availability.state !== 'ready';

  // Quick dialer state
  const [leadIdToCall, setLeadIdToCall] = useState('');
  const [agentType, setAgentType] = useState<'sdr' | 'nps' | 'reactivation'>('sdr');
  const [dialing, setDialing] = useState(false);

  // Add suppression modal state
  const [showAddSuppression, setShowAddSuppression] = useState(false);
  const [suppressPhone, setSuppressPhone] = useState('');
  const [suppressReason, setSuppressReason] = useState('');
  const [savingSuppression, setSavingSuppression] = useState(false);

  const loadData = useCallback(async () => {
    // allSettled: uma fonte fora do ar não pode derrubar as demais nem ser
    // apresentada como "sem dados" — falhas viram banner de erro com retry.
    const [conns, threeCx, coldCall, supps, cadences, avail] = await Promise.allSettled([
      voiceHubApi.getConnections(),
      voiceHubApi.get3CXConnections(),
      voiceHubApi.getColdCallStatus(),
      voiceHubApi.getSuppressions(),
      voiceHubApi.getActiveVoiceCadences(),
      voiceHubApi.getVoiceModuleAvailability(),
    ]);
    if (avail.status === 'fulfilled') {
      setAvailability(avail.value);
    } else {
      setAvailability({
        state: 'unknown',
        reason: 'Não foi possível confirmar a disponibilidade do Voice Hub.',
      });
    }

    const failures: string[] = [];
    const apply = <T,>(result: PromiseSettledResult<T>, set: (v: T) => void, label: string) => {
      if (result.status === 'fulfilled') {
        set(result.value);
      } else {
        failures.push(label);
        logger.warn({ err: result.reason, label }, '[VoiceHubView] Falha ao carregar fonte');
      }
    };

    apply(conns, setConnections, 'conexões Voice Hub');
    apply(threeCx, setThreeCxConns, 'conexões 3CX');
    apply(coldCall, setColdCallStatus, 'status de cold call');
    apply(supps, setSuppressions, 'lista de supressão');
    apply(cadences, setVoiceCadences, 'cadências de voz');

    setFailedSources(failures);
    setLoadError(
      failures.length > 0
        ? `Não foi possível carregar: ${failures.join(', ')}. Os demais dados seguem atualizados.`
        : null,
    );
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRefresh = () => {
    SoundFX.play('click');
    setRefreshing(true);
    loadData();
  };

  const handleDial = async (e: React.FormEvent) => {
    e.preventDefault();
    // Enter no formulário não pode furar o bloqueio de disponibilidade.
    if (voiceUnavailable || !leadIdToCall.trim()) return;

    setDialing(true);
    SoundFX.play('click');

    try {
      const result = await voiceHubApi.callLead(leadIdToCall.trim(), agentType);
      // toast.* já dispara o SoundFX correspondente — não duplicar aqui.
      toast.success(
        `Ligação iniciada com sucesso via SDR de voz (Status: ${result.status}${
          result.callSid ? `, SID: ${result.callSid}` : ''
        }).`,
      );
      setLeadIdToCall('');
      loadData();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || 'Falha ao disparar ligação de voz.';
      toast.error(msg);
    } finally {
      setDialing(false);
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suppressPhone.trim() || savingSuppression) return;

    setSavingSuppression(true);
    try {
      await voiceHubApi.addSuppression({
        phone: suppressPhone.trim(),
        reason: suppressReason.trim() || undefined,
      });
      toast.success(`Telefone ${suppressPhone.trim()} adicionado à lista de supressão.`);
      setShowAddSuppression(false);
      setSuppressPhone('');
      setSuppressReason('');
      loadData();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || err?.message || 'Falha ao registrar bloqueio.');
    } finally {
      setSavingSuppression(false);
    }
  };

  const hasVoiceConnection = connections.length > 0 && connections.some((c) => c.enabled);
  const hasThreeCxConnection = threeCxConns.length > 0;

  const totalAttempted =
    coldCallStatus?.recentRuns?.reduce((acc, r) => acc + (r.totalAttempted || 0), 0) ?? 0;
  const totalAnswered =
    coldCallStatus?.recentRuns?.reduce((acc, r) => acc + (r.totalAnswered || 0), 0) ?? 0;
  const totalScheduled =
    coldCallStatus?.recentRuns?.reduce((acc, r) => acc + (r.totalScheduled || 0), 0) ?? 0;
  // Sem status carregado, métrica é "sem dados" (—), nunca zero presumido.
  const hasColdCallData = coldCallStatus !== null;
  const metric = (value: number) => (hasColdCallData ? value : '—');

  return (
    <div
      className="flex-1 overflow-y-auto bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 p-6 md:p-8 space-y-6"
      aria-busy={loading || refreshing}
    >
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-iris/20 text-violet-700 dark:text-iris border border-iris/30 shadow-inner">
                <Mic className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-cyan-700 dark:text-cyan-300 flex items-center gap-2">
                  Voice Hub & Cockpit de Telefonia
                  {/* Estado verificável (Agente 31, jornada P01): o backend de voz
                      responde 503 MODULE_NOT_READY intencional (legacyModuleGate) —
                      o selo anterior ("Capacidade 5") sugeria disponibilidade. */}
                  {voiceUnavailable && (
                    <Badge variant="outline" className="border-amber-400/50 text-amber-800 dark:text-amber-300 text-xs">
                      {availability.state === 'not-ready' ? 'Indisponível — 503' : 'Disponibilidade não confirmada'}
                    </Badge>
                  )}
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Operação e orquestração de chamadas ativas com SDR de Voz, Discador 3CX e
                  desbloqueio automático de cadência.
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label={refreshing ? 'Atualizando dados do Voice Hub' : 'Atualizar dados do Voice Hub'}
              className="border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200"
            >
              <RefreshCw
                className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </Button>
          </div>
        </div>

        {/* Disponibilidade medida (Lena 65, Fatia A): banner só quando o backend
            não confirma ready — 503 MODULE_NOT_READY ou estado desconhecido. */}
        {voiceUnavailable && (
        <div
          role="alert"
          className="flex items-start gap-3 p-4 rounded-lg border border-amber-400/50 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-sm animate-fade-in motion-reduce:animate-none"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p>
            <strong>Voice Hub indisponível.</strong>{' '}
            {availability.state === 'not-ready' ? (
              <>
                O backend de telefonia responde{' '}
                <span className="font-mono text-xs">503 MODULE_NOT_READY</span> (gate intencional).{' '}
                {availability.reason}
              </>
            ) : (
              availability.reason
            )}{' '}
            O discador abaixo fica desabilitado até a disponibilidade ser confirmada pelo backend.
          </p>
        </div>
        )}

        {(loading || refreshing) && (
          <p role="status" className="sr-only">
            Carregando dados do Voice Hub…
          </p>
        )}

        {/* Estado de erro de carregamento — nunca confundir falha de API com "sem dados" */}
        {loadError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-amber-300 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-xs"
          >
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              {loadError}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
              className="border-amber-400 dark:border-amber-700/60 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/40 h-7 text-xs"
            >
              Tentar novamente
            </Button>
          </div>
        )}

        {/* Indicador de carregamento inicial/em atualização */}
        {loading && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400"
          >
            <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Carregando dados de telefonia…
          </div>
        )}

        {/* Status de Conexões de Telefonia */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                  <PhoneCall className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Birth Voices Hub (SDR IA)</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Motor de IA conversacional para cold calls e follow-ups telefônicos.
                </p>
              </div>
              <Badge
                variant={hasVoiceConnection ? 'default' : 'secondary'}
                className={
                  hasVoiceConnection
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }
              >
                {hasVoiceConnection ? 'Conectado' : 'Aguardando Configuração'}
              </Badge>
            </div>
            {connections.length > 0 ? (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Conexão ativa:</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">{connections[0].label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Base URL:</span>
                  <span className="font-mono text-slate-600 dark:text-slate-400">{connections[0].baseUrl}</span>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 italic">
                {failedSources.includes('conexões Voice Hub')
                  ? 'Não foi possível carregar as conexões Voice Hub.'
                  : 'Nenhum webhook registrado em Ajustes > Integrações.'}
              </div>
            )}
          </Card>

          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-slate-900 dark:text-white font-semibold">
                  <Phone className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                  <span>PABX 3CX Call Flow</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Integração de telefonia SIP com ramais de consultores e gravação.
                </p>
              </div>
              <Badge
                variant={hasThreeCxConnection ? 'default' : 'secondary'}
                className={
                  hasThreeCxConnection
                    ? 'bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-500/30'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                }
              >
                {hasThreeCxConnection ? 'Habilitado' : 'Não Vinculado'}
              </Badge>
            </div>
            {threeCxConns.length > 0 ? (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">PABX Host:</span>
                  <span className="font-mono text-slate-700 dark:text-slate-300">{threeCxConns[0].pbxUrl}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Ramal Ativo:</span>
                  <span className="font-mono text-cyan-700 dark:text-cyan-300">{threeCxConns[0].extension}</span>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 italic">
                Conecte seu ramal 3CX na aba de Integrações.
              </div>
            )}
          </Card>
        </div>

        {/* Métricas Bento Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-medium">Chamadas Tentadas</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">{metric(totalAttempted)}</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">Total de disparos no ciclo</div>
          </Card>

          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-medium">Atendidas & Conversadas</div>
            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{metric(totalAnswered)}</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
              {!hasColdCallData
                ? 'Sem dados de cold call'
                : totalAttempted > 0
                  ? `${Math.round((totalAnswered / totalAttempted) * 100)}% de taxa de contato`
                  : 'Sem chamadas'}
            </div>
          </Card>

          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-medium">Reuniões Agendadas</div>
            <div className="text-2xl font-bold text-violet-700 dark:text-iris mt-1">{metric(totalScheduled)}</div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">Convertidas pelo SDR</div>
          </Card>

          <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-4">
            <div className="text-xs text-slate-600 dark:text-slate-400 font-medium">Cadências de Voz Ativas</div>
            <div className="text-2xl font-bold text-cyan-700 dark:text-cyan-400 mt-1">
              {failedSources.includes('cadências de voz') ? '—' : voiceCadences.length}
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">Toques monitorados</div>
          </Card>
        </div>

        {/* Seção Principal: Discador Rápido + Fila de Voz */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Coluna 1 e 2: Quick Dialer */}
          <div className="lg:col-span-2 space-y-4">
            <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-sm">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-cyan-700 dark:text-cyan-300 flex items-center gap-2">
                    <PhoneCall className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                    Discador SDR Direto
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    Selecione ou insira o ID de um lead para acionar o agente de voz com verificação
                    de opt-out e consentimento LGPD.
                  </p>
                </div>
              </div>

              <form onSubmit={handleDial} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1.5">
                    <label htmlFor="lead-id-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      ID do Lead no CRM
                    </label>
                    <input
                      id="lead-id-input"
                      type="text"
                      value={leadIdToCall}
                      onChange={(e) => setLeadIdToCall(e.target.value)}
                      placeholder="ex.: lead_123456"
                      disabled={voiceUnavailable}
                      aria-disabled={voiceUnavailable || undefined}
                      aria-describedby={
                        voiceUnavailable ? 'dialer-unavailable-reason' : undefined
                      }
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white placeholder-slate-500 dark:placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-iris disabled:opacity-50"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="agent-type-select"
                      className="text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Roteiro do Agente
                    </label>
                    <select
                      id="agent-type-select"
                      value={agentType}
                      onChange={(e) =>
                        setAgentType(e.target.value as 'sdr' | 'nps' | 'reactivation')
                      }
                      disabled={voiceUnavailable}
                      aria-disabled={voiceUnavailable || undefined}
                      aria-describedby={
                        voiceUnavailable ? 'dialer-unavailable-reason' : undefined
                      }
                      className="w-full px-3 py-2 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-iris disabled:opacity-50"
                    >
                      <option value="sdr">SDR (Qualificação)</option>
                      <option value="nps">NPS / Pós-Venda</option>
                      <option value="reactivation">Reativação Comercial</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-slate-600 dark:text-slate-400" />
                    Proteção LGPD ativa (checa supressão antes do disparo)
                  </div>

                  <Button
                    type="submit"
                    variant="brand"
                    disabled={voiceUnavailable || dialing || !leadIdToCall.trim()}
                    aria-disabled={voiceUnavailable || undefined}
                    aria-describedby={
                      voiceUnavailable ? 'dialer-unavailable-reason' : undefined
                    }
                    title={
                      voiceUnavailable
                        ? 'Indisponível: disponibilidade do Voice Hub não confirmada pelo backend.'
                        : undefined
                    }
                    className="font-medium bg-violet-700 hover:bg-violet-800 dark:bg-iris dark:hover:bg-iris text-white"
                  >
                    <PhoneCall className="h-4 w-4 mr-2" />
                    {dialing ? 'Disparando...' : 'Iniciar Chamada SDR'}
                  </Button>
                </div>

                {voiceUnavailable && (
                  <p id="dialer-unavailable-reason" className="text-xs text-amber-800 dark:text-amber-300/90 pt-1">
                    Discagem indisponível: {availability.state !== 'ready' ? availability.reason : ''}
                  </p>
                )}
              </form>
            </Card>

            {/* Fila de Cadência com Voz */}
            <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-cyan-700 dark:text-cyan-400" />
                  <h3 className="text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                    Toques de Voz em Cadências Multicanais
                  </h3>
                </div>
                <span className="text-xs text-slate-600 dark:text-slate-400 font-mono">
                  {failedSources.includes('cadências de voz')
                    ? 'sem dados'
                    : `${voiceCadences.length} ativa(s)`}
                </span>
              </div>

              {voiceCadences.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-600 dark:text-slate-400">
                  {failedSources.includes('cadências de voz')
                    ? 'Não foi possível carregar as cadências de voz.'
                    : 'Nenhuma cadência ativa com toques de voz no momento.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {voiceCadences.map((run) => (
                    <div
                      key={run.id}
                      className="p-3 bg-slate-100 dark:bg-slate-950/60 rounded-lg border border-slate-200 dark:border-slate-800/80 flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>Lead: {run.leadId}</span>
                          <Badge
                            variant="outline"
                            className="text-[10px] border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                          >
                            Sequência: {run.sequenceId.slice(0, 8)}...
                          </Badge>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          Toque atual: #{run.currentTouchIndex + 1}
                        </div>
                      </div>

                      <Badge className="bg-cyan-50 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-800 text-[10px]">
                        Canal Voz Ativo
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>

          {/* Coluna 3: Gestão de Opt-Out e Supressão */}
          <div className="space-y-4">
            <Card className="bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-amber-700 dark:text-amber-400" />
                  <h3 className="text-sm font-semibold text-cyan-700 dark:text-cyan-300">
                    Lista de Supressão (Opt-Out)
                  </h3>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAddSuppression(!showAddSuppression)}
                  className="h-7 text-xs border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Bloquear
                </Button>
              </div>

              {showAddSuppression && (
                <form
                  onSubmit={handleAddSuppression}
                  className="p-3 bg-white dark:bg-slate-950 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="suppress-phone-input"
                      className="text-[11px] text-slate-600 dark:text-slate-400 font-medium"
                    >
                      Telefone a Bloquear
                    </label>
                    <input
                      id="suppress-phone-input"
                      type="text"
                      value={suppressPhone}
                      onChange={(e) => setSuppressPhone(e.target.value)}
                      placeholder="ex.: 11999998888"
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs text-slate-900 dark:text-white"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="suppress-reason-input"
                      className="text-[11px] text-slate-600 dark:text-slate-400 font-medium"
                    >
                      Motivo (opcional)
                    </label>
                    <input
                      id="suppress-reason-input"
                      type="text"
                      value={suppressReason}
                      onChange={(e) => setSuppressReason(e.target.value)}
                      placeholder="Solicitado via ligação"
                      className="w-full px-2.5 py-1.5 bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddSuppression(false)}
                      className="h-6 text-xs text-slate-600 dark:text-slate-400"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      variant="brand"
                      size="sm"
                      disabled={savingSuppression || !suppressPhone.trim()}
                      className="h-6 text-xs bg-amber-700 hover:bg-amber-800 dark:bg-amber-600 dark:hover:bg-amber-500 text-white"
                    >
                      Confirmar
                    </Button>
                  </div>
                </form>
              )}

              {suppressions.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-600 dark:text-slate-400">
                  {failedSources.includes('lista de supressão')
                    ? 'Não foi possível carregar a lista de supressão.'
                    : 'Nenhum número na lista de supressão deste tenant.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {suppressions.map((sup) => (
                    <div
                      key={sup.id}
                      className="p-2.5 bg-slate-100 dark:bg-slate-950/50 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono text-slate-800 dark:text-slate-200">{sup.phone}</div>
                        <div className="text-[10px] text-slate-600 dark:text-slate-400">
                          {sup.reason || 'Opt-out manual'} • Fonte: {sup.source}
                        </div>
                      </div>
                      <PhoneOff className="h-3.5 w-3.5 text-rose-700 dark:text-rose-400" />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
