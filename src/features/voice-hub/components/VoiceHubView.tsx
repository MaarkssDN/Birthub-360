import {
  AlertCircle,
  CheckCircle2,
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
import { Skeleton } from '../../../components/ui/Skeleton.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import {
  type ColdCallStatusData,
  type SuppressionItem,
  type ThreeCXConnectionSummary,
  type VoiceCadenceRunSummary,
  type VoiceHubConnectionSummary,
  voiceHubApi,
} from '../api/voiceHub.api.js';

export function VoiceHubView() {
  const [connections, setConnections] = useState<VoiceHubConnectionSummary[]>([]);
  const [threeCxConns, setThreeCxConns] = useState<ThreeCXConnectionSummary[]>([]);
  const [coldCallStatus, setColdCallStatus] = useState<ColdCallStatusData | null>(null);
  const [suppressions, setSuppressions] = useState<SuppressionItem[]>([]);
  const [voiceCadences, setVoiceCadences] = useState<VoiceCadenceRunSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Quick dialer state
  const [leadIdToCall, setLeadIdToCall] = useState('');
  const [agentType, setAgentType] = useState<'sdr' | 'nps' | 'reactivation'>('sdr');
  const [dialing, setDialing] = useState(false);
  const [dialFeedback, setDialFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
  } | null>(null);

  // Add suppression modal state
  const [showAddSuppression, setShowAddSuppression] = useState(false);
  const [suppressPhone, setSuppressPhone] = useState('');
  const [suppressReason, setSuppressReason] = useState('');
  const [savingSuppression, setSavingSuppression] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [conns, threeCx, coldCall, supps, cadences] = await Promise.all([
        voiceHubApi.getConnections(),
        voiceHubApi.get3CXConnections(),
        voiceHubApi.getColdCallStatus(),
        voiceHubApi.getSuppressions(),
        voiceHubApi.getActiveVoiceCadences(),
      ]);

      setConnections(conns);
      setThreeCxConns(threeCx);
      setColdCallStatus(coldCall);
      setSuppressions(supps);
      setVoiceCadences(cadences);
    } catch (err) {
      console.warn('[VoiceHubView] Erro ao carregar dados de telefonia:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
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
    if (!leadIdToCall.trim()) return;

    setDialing(true);
    setDialFeedback(null);
    SoundFX.play('click');

    try {
      const result = await voiceHubApi.callLead(leadIdToCall.trim(), agentType);
      SoundFX.play('success');
      setDialFeedback({
        type: 'success',
        message: `Ligação iniciada com sucesso via SDR de voz (Status: ${result.status}${
          result.callSid ? `, SID: ${result.callSid}` : ''
        }).`,
      });
      setLeadIdToCall('');
      loadData();
    } catch (err: any) {
      SoundFX.play('error');
      const msg = err?.response?.data?.error || err?.message || 'Falha ao disparar ligação de voz.';
      setDialFeedback({
        type: 'error',
        message: msg,
      });
    } finally {
      setDialing(false);
    }
  };

  const handleAddSuppression = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!suppressPhone.trim()) return;

    setSavingSuppression(true);
    try {
      await voiceHubApi.addSuppression({
        phone: suppressPhone.trim(),
        reason: suppressReason.trim() || undefined,
      });
      SoundFX.play('confirm');
      setShowAddSuppression(false);
      setSuppressPhone('');
      setSuppressReason('');
      loadData();
    } catch (err: any) {
      SoundFX.play('error');
      alert(err?.response?.data?.error || err?.message || 'Falha ao registrar bloqueio.');
    } finally {
      setSavingSuppression(false);
    }
  };

  const hasVoiceConnection = connections.length > 0 && connections.some((c) => c.enabled);
  const hasThreeCxConnection = threeCxConns.length > 0;

  const totalAttempted =
    coldCallStatus?.recentRuns.reduce((acc, r) => acc + (r.totalAttempted || 0), 0) ?? 0;
  const totalAnswered =
    coldCallStatus?.recentRuns.reduce((acc, r) => acc + (r.totalAnswered || 0), 0) ?? 0;
  const totalScheduled =
    coldCallStatus?.recentRuns.reduce((acc, r) => acc + (r.totalScheduled || 0), 0) ?? 0;

  if (loading) {
    return (
      <div
        className="flex-1 overflow-y-auto bg-bg p-6 md:p-8"
        aria-busy="true"
        aria-label="Carregando Voice Hub"
      >
        <div className="max-w-7xl mx-auto space-y-6">
          <Skeleton className="h-10 w-72 rounded-xl" />
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-24 rounded-2xl" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Skeleton className="h-96 rounded-2xl lg:col-span-2" />
            <Skeleton className="h-96 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto bg-bg text-ink p-6 md:p-8 space-y-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-line pb-5">
          <div className="space-y-1">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-iris/20 text-iris border border-iris/30 shadow-inner">
                <Mic className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-ink flex items-center gap-2">
                  Voice Hub & Cockpit de Telefonia
                  <Badge variant="outline" className="border-iris/40 text-iris text-xs">
                    Capacidade 5
                  </Badge>
                </h1>
                <p className="text-sm text-ink-2">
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
              className="border-line hover:bg-surface-2 text-ink"
            >
              <RefreshCw
                className={`h-4 w-4 mr-2 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Atualizar
            </Button>
          </div>
        </div>

        {/* Status de Conexões de Telefonia */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="bg-surface-elevated border-line p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-ink font-semibold">
                  <PhoneCall className="h-4 w-4 text-ok-active" />
                  <span>Birth Voices Hub (SDR IA)</span>
                </div>
                <p className="text-xs text-ink-2">
                  Motor de IA conversacional para cold calls e follow-ups telefônicos.
                </p>
              </div>
              <Badge
                variant={hasVoiceConnection ? 'default' : 'secondary'}
                className={
                  hasVoiceConnection
                    ? 'bg-ok/20 text-ok-active border-ok/30'
                    : 'bg-surface-2 text-ink-2 border-line'
                }
              >
                {hasVoiceConnection ? 'Conectado' : 'Aguardando Configuração'}
              </Badge>
            </div>
            {connections.length > 0 ? (
              <div className="mt-4 pt-3 border-t border-line text-xs text-ink space-y-1">
                <div className="flex justify-between">
                  <span className="text-ink-2">Conexão ativa:</span>
                  <span className="font-mono text-ink">{connections[0].label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Base URL:</span>
                  <span className="font-mono text-ink-2">{connections[0].baseUrl}</span>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-line text-xs text-ink-2 italic">
                Nenhum webhook registrado em Ajustes &gt; Integrações.
              </div>
            )}
          </Card>

          <Card className="bg-surface-elevated border-line p-5 shadow-sm">
            <div className="flex items-start justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-ink font-semibold">
                  <Phone className="h-4 w-4 text-brand-active" />
                  <span>PABX 3CX Call Flow</span>
                </div>
                <p className="text-xs text-ink-2">
                  Integração de telefonia SIP com ramais de consultores e gravação.
                </p>
              </div>
              <Badge
                variant={hasThreeCxConnection ? 'default' : 'secondary'}
                className={
                  hasThreeCxConnection
                    ? 'bg-brand/20 text-brand-active border-brand/30'
                    : 'bg-surface-2 text-ink-2 border-line'
                }
              >
                {hasThreeCxConnection ? 'Habilitado' : 'Não Vinculado'}
              </Badge>
            </div>
            {threeCxConns.length > 0 ? (
              <div className="mt-4 pt-3 border-t border-line text-xs text-ink space-y-1">
                <div className="flex justify-between">
                  <span className="text-ink-2">PABX Host:</span>
                  <span className="font-mono text-ink">{threeCxConns[0].pbxUrl}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Ramal Ativo:</span>
                  <span className="font-mono text-brand-active">{threeCxConns[0].extension}</span>
                </div>
              </div>
            ) : (
              <div className="mt-4 pt-3 border-t border-line text-xs text-ink-2 italic">
                Conecte seu ramal 3CX na aba de Integrações.
              </div>
            )}
          </Card>
        </div>

        {/* Métricas Bento Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card className="bg-surface-elevated border-line p-4">
            <div className="text-xs text-ink-2 font-medium">Chamadas Tentadas</div>
            <div className="text-2xl font-bold text-ink mt-1">{totalAttempted}</div>
            <div className="text-[11px] text-ink-2 mt-1">Total de disparos no ciclo</div>
          </Card>

          <Card className="bg-surface-elevated border-line p-4">
            <div className="text-xs text-ink-2 font-medium">Atendidas & Conversadas</div>
            <div className="text-2xl font-bold text-ok-active mt-1">{totalAnswered}</div>
            <div className="text-[11px] text-ink-2 mt-1">
              {totalAttempted > 0
                ? `${Math.round((totalAnswered / totalAttempted) * 100)}% de taxa de contato`
                : 'Sem chamadas'}
            </div>
          </Card>

          <Card className="bg-surface-elevated border-line p-4">
            <div className="text-xs text-ink-2 font-medium">Reuniões Agendadas</div>
            <div className="text-2xl font-bold text-iris mt-1">{totalScheduled}</div>
            <div className="text-[11px] text-ink-2 mt-1">Convertidas pelo SDR</div>
          </Card>

          <Card className="bg-surface-elevated border-line p-4">
            <div className="text-xs text-ink-2 font-medium">Cadências de Voz Ativas</div>
            <div className="text-2xl font-bold text-brand-active mt-1">{voiceCadences.length}</div>
            <div className="text-[11px] text-ink-2 mt-1">Toques monitorados</div>
          </Card>
        </div>

        {/* Seção Principal: Discador Rápido + Fila de Voz */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Coluna 1 e 2: Quick Dialer */}
          <div className="lg:col-span-2 space-y-4">
            <Card className="bg-surface-elevated border-line p-6 space-y-4 shadow-sm">
              <div className="border-b border-line pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                    <PhoneCall className="h-4 w-4 text-ok-active" />
                    Discador SDR Direto
                  </h2>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Selecione ou insira o ID de um lead para acionar o agente de voz com verificação
                    de opt-out e consentimento LGPD.
                  </p>
                </div>
              </div>

              <form onSubmit={handleDial} className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="md:col-span-2 space-y-1.5">
                    <label htmlFor="lead-id-input" className="text-xs font-medium text-ink">
                      ID do Lead no CRM
                    </label>
                    <input
                      id="lead-id-input"
                      type="text"
                      value={leadIdToCall}
                      onChange={(e) => setLeadIdToCall(e.target.value)}
                      placeholder="ex.: lead_123456"
                      className="w-full px-3 py-2 bg-bg border border-line rounded-lg text-sm text-ink placeholder-ink-2 focus:outline-none focus:ring-1 focus:ring-iris"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="agent-type-select"
                      className="text-xs font-medium text-ink"
                    >
                      Roteiro do Agente
                    </label>
                    <select
                      id="agent-type-select"
                      value={agentType}
                      onChange={(e) =>
                        setAgentType(e.target.value as 'sdr' | 'nps' | 'reactivation')
                      }
                      className="w-full px-3 py-2 bg-bg border border-line rounded-lg text-sm text-ink focus:outline-none focus:ring-1 focus:ring-iris"
                    >
                      <option value="sdr">SDR (Qualificação)</option>
                      <option value="nps">NPS / Pós-Venda</option>
                      <option value="reactivation">Reativação Comercial</option>
                    </select>
                  </div>
                </div>

                {dialFeedback && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                      dialFeedback.type === 'success'
                        ? 'bg-ok/40 border-ok/30 text-ok-active'
                        : dialFeedback.type === 'warning'
                          ? 'bg-warning/40 border-warning/30 text-warning-active'
                          : 'bg-critical/40 border-critical/30 text-critical-active'
                    }`}
                  >
                    {dialFeedback.type === 'success' ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    ) : (
                      <AlertCircle className="h-4 w-4 shrink-0" />
                    )}
                    <span>{dialFeedback.message}</span>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2">
                  <div className="text-xs text-ink-2 flex items-center gap-1.5">
                    <Shield className="h-3.5 w-3.5 text-ink-2" />
                    Proteção LGPD ativa (checa supressão antes do disparo)
                  </div>

                  <Button
                    type="submit"
                    variant="brand"
                    disabled={dialing || !leadIdToCall.trim()}
                    className="font-medium bg-iris hover:bg-iris text-white"
                  >
                    <PhoneCall className="h-4 w-4 mr-2" />
                    {dialing ? 'Disparando...' : 'Iniciar Chamada SDR'}
                  </Button>
                </div>
              </form>
            </Card>

            {/* Fila de Cadência com Voz */}
            <Card className="bg-surface-elevated border-line p-5 space-y-3 shadow-sm">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-brand-active" />
                  <h3 className="text-sm font-semibold text-ink">
                    Toques de Voz em Cadências Multicanais
                  </h3>
                </div>
                <span className="text-xs text-ink-2 font-mono">
                  {voiceCadences.length} ativa(s)
                </span>
              </div>

              {voiceCadences.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-2">
                  Nenhuma cadência ativa com toques de voz no momento.
                </div>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {voiceCadences.map((run) => (
                    <div
                      key={run.id}
                      className="p-3 bg-bg/60 rounded-lg border border-line flex items-center justify-between text-xs"
                    >
                      <div>
                        <div className="font-semibold text-ink flex items-center gap-2">
                          <span>Lead: {run.leadId}</span>
                          <Badge
                            variant="outline"
                            className="text-[10px] border-line text-ink"
                          >
                            Sequência: {run.sequenceId.slice(0, 8)}...
                          </Badge>
                        </div>
                        <div className="text-[11px] text-ink-2 mt-0.5">
                          Toque atual: #{run.currentTouchIndex + 1}
                        </div>
                      </div>

                      <Badge className="bg-brand/10 text-brand-active border-brand/30 text-[10px]">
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
            <Card className="bg-surface-elevated border-line p-5 space-y-4 shadow-sm">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-warning-active" />
                  <h3 className="text-sm font-semibold text-ink">Lista de Supressão (Opt-Out)</h3>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setShowAddSuppression(!showAddSuppression)}
                  className="h-7 text-xs border-line text-ink hover:bg-surface-2"
                >
                  <Plus className="h-3 w-3 mr-1" />
                  Bloquear
                </Button>
              </div>

              {showAddSuppression && (
                <form
                  onSubmit={handleAddSuppression}
                  className="p-3 bg-bg rounded-lg border border-line space-y-3"
                >
                  <div className="space-y-1">
                    <label
                      htmlFor="suppress-phone-input"
                      className="text-[11px] text-ink-2 font-medium"
                    >
                      Telefone a Bloquear
                    </label>
                    <input
                      id="suppress-phone-input"
                      type="text"
                      value={suppressPhone}
                      onChange={(e) => setSuppressPhone(e.target.value)}
                      placeholder="ex.: 11999998888"
                      className="w-full px-2.5 py-1.5 bg-surface-elevated border border-line rounded text-xs text-ink"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor="suppress-reason-input"
                      className="text-[11px] text-ink-2 font-medium"
                    >
                      Motivo (opcional)
                    </label>
                    <input
                      id="suppress-reason-input"
                      type="text"
                      value={suppressReason}
                      onChange={(e) => setSuppressReason(e.target.value)}
                      placeholder="Solicitado via ligação"
                      className="w-full px-2.5 py-1.5 bg-surface-elevated border border-line rounded text-xs text-ink"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setShowAddSuppression(false)}
                      className="h-6 text-xs text-ink-2"
                    >
                      Cancelar
                    </Button>
                    <Button
                      type="submit"
                      variant="brand"
                      size="sm"
                      disabled={savingSuppression || !suppressPhone.trim()}
                      className="h-6 text-xs bg-warning-solid hover:bg-warning-solid text-white"
                    >
                      Confirmar
                    </Button>
                  </div>
                </form>
              )}

              {suppressions.length === 0 ? (
                <div className="py-6 text-center text-xs text-ink-2">
                  Nenhum número na lista de supressão deste tenant.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {suppressions.map((sup) => (
                    <div
                      key={sup.id}
                      className="p-2.5 bg-bg/50 rounded-lg border border-line text-xs flex items-center justify-between"
                    >
                      <div>
                        <div className="font-mono text-ink">{sup.phone}</div>
                        <div className="text-[10px] text-ink-2">
                          {sup.reason || 'Opt-out manual'} • Fonte: {sup.source}
                        </div>
                      </div>
                      <PhoneOff className="h-3.5 w-3.5 text-critical-active" />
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
