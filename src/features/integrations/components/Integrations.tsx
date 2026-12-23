// Títulos gold/teal P07 (escopo .p07-surface) — ver p07-titles.css (cascata [data-page-accent])
import '../../../styles/page-accents/p07-titles.css';
import { Activity, Copy, KeyRound, ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  Bitrix24Icon,
  GoogleIcon,
  HubSpotIcon,
  MondayIcon,
  OmieIcon,
  PipedriveIcon,
  RDStationIcon,
  SlackIcon,
  StripeIcon,
  ThreeCXIcon,
  WhatsAppIcon,
} from '../../../components/brand/CompanyBrandIcon.js';
import { IconWrench } from '../../../components/icons/index.js';
import { Card } from '../../../components/ui/Card.js';
import { BRAND } from '../../../config/brand.js';
import { useAuth } from '../../../contexts/AuthContext.js';
import { useBitrixIntegration } from '../../../hooks/useBitrixIntegration.js';
import { useGoogleIntegration } from '../../../hooks/useGoogleIntegration.js';
import { useWhatsAppIntegration } from '../../../hooks/useWhatsAppIntegration.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { SoundFX } from '../../../lib/soundEffects.js';
import { VoiceHubConnectionPanel } from '../birth-voice/components/VoiceHubConnectionPanel.js';
import { OmieConnectionPanel } from '../omie/components/OmieConnectionPanel.js';
import { SlackConnectionPanel } from '../slack/components/SlackConnectionPanel.js';
import { StripeConnectionPanel } from '../stripe/components/StripeConnectionPanel.js';
import { EvolutionUsageNotice } from '../whatsapp/components/EvolutionUsageNotice.js';
import { WhatsAppWebPanel } from '../whatsapp/components/WhatsAppWebPanel.js';
import { BitrixExtractionPanel } from './BitrixExtractionPanel.js';
import { BitrixImportPanel } from './BitrixImportPanel.js';
import { BitrixSyncRulesPanel } from './BitrixSyncRulesPanel.js';
import { ExternalCrmPanel } from './ExternalCrmPanel.js';
import { IntegrationStatusBadge } from './IntegrationStatusBadge.js';
import { CapabilityBadge, IntegrationTruthBox } from './integrationUi.js';
import { ThreeCxConnectionCard } from './ThreeCxConnectionCard.js';
import { WebhookMonitor } from './WebhookMonitor.js';

export function Integrations() {
  // O backend já restringe conectar/desconectar/testar integração a ADMIN/GESTOR
  // (requireRole — ver auditoria de autorização da Onda 1); sem este espelho no front, um
  // VISUALIZADOR ou CLOSER/SDR via os botões normalmente e só descobria que não tinha permissão
  // quando a chamada voltava 403, sem nenhuma explicação na tela (achado do inventário de
  // navegação da Onda 1).
  const { currentUser } = useAuth();
  const canManage = !!currentUser && hasRequiredRole(currentUser.role, ['ADMIN', 'GESTOR']);

  const { qrCode, status, loading, handleConnect, handleDisconnect } = useWhatsAppIntegration();

  const {
    googleConnected,
    googleEmail,
    googleLoading,
    upcomingEvents,
    hasCalendarWriteScope,
    handleGoogleConnect,
    handleGoogleDisconnect,
  } = useGoogleIntegration();

  const {
    bitrixConnections,
    selectedBitrixConnectionId,
    setSelectedBitrixConnectionId,
    bitrixWebhookInput,
    setBitrixWebhookInput,
    bitrixLabelInput,
    setBitrixLabelInput,
    bitrixLoading,
    handleBitrixConnect,
    handleBitrixDisconnect,
    handleGenerateWebhookSecret,
    handleToggleInboundEvents,
  } = useBitrixIntegration();
  // Segredo em texto puro só existe uma vez, na resposta de geração — depois disso a API nunca
  // mais devolve o valor (só hasWebhookSecret: true). Fica só em memória do componente, nunca
  // persistido no cliente.
  const [revealedWebhookSecret, setRevealedWebhookSecret] = useState<string | null>(null);
  // Expurgo temporizado: segredo revelado some da memória/tela em 60s (ou ao copiar, abaixo) —
  // nunca fica exposto indefinidamente numa aba esquecida aberta.
  useEffect(() => {
    if (!revealedWebhookSecret) return;
    const timer = setTimeout(() => setRevealedWebhookSecret(null), 60_000);
    return () => clearTimeout(timer);
  }, [revealedWebhookSecret]);

  type Tab =
    | 'whatsapp'
    | 'google'
    | 'bitrix'
    | 'hubspot'
    | 'pipedrive'
    | 'rdstation'
    | 'monday'
    | '3cx'
    | 'voice-hub'
    | 'slack'
    | 'stripe'
    | 'omie'
    | 'webhooks';
  const [activeTab, setActiveTab] = useState<Tab>('whatsapp');

  return (
    // flex-col (mobile) -> flex-row (lg+): a navegação secundária desta tela vira uma barra de
    // abas horizontal em telas estreitas em vez da sidebar vertical fixa de 256px, que sozinha
    // já não cabia num viewport de ~390px e empurrava o conteúdo pra fora da tela (achado real
    // reportado pelo usuário — sidebar fixa + conteúdo sem min-w-0 nunca encolhiam).
    <div className="p07-surface flex-1 overflow-hidden flex flex-col lg:flex-row bg-bg transition-colors duration-300">
      {/* Sidebar (vertical em lg+, barra de abas horizontal abaixo disso) */}
      <div className="w-full lg:w-64 bg-surface border-b lg:border-b-0 lg:border-r border-line flex flex-col lg:h-full shrink-0">
        <div className="hidden lg:block p-6 border-b border-line bg-surface/80">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-brand/10 rounded-xl flex items-center justify-center text-brand border border-brand/20">
              <IconWrench className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-bold font-display text-title-default">Integrações</h1>
              <p className="text-[11px] text-ink-2">Conectores & Webhooks</p>
            </div>
          </div>
        </div>
        {/* aria-label distingue estas abas dos botões de ação com o mesmo nome dentro de
                    cada painel (ex.: "Conectar WhatsApp") — sem isso, `getByRole('button', {name})`
                    casa com os dois e vira ambíguo pra quem consome esta tela via acessibilidade
                    (leitor de tela, testes). */}
        <nav
          aria-label="Módulos de integração"
          className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-x-visible lg:overflow-y-auto p-3 lg:p-4 lg:space-y-1 lg:flex-1"
        >
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('whatsapp');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'whatsapp' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <WhatsAppIcon className="w-5 h-5 shrink-0" /> WhatsApp
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('google');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'google' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <GoogleIcon className="w-5 h-5 shrink-0" /> Google Workspace
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('bitrix');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'bitrix' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <Bitrix24Icon className="w-5 h-5 shrink-0" /> Bitrix24
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('hubspot');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'hubspot' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <HubSpotIcon className="w-5 h-5 shrink-0" /> HubSpot
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('pipedrive');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'pipedrive' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <PipedriveIcon className="w-5 h-5 shrink-0" /> Pipedrive
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('rdstation');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'rdstation' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <RDStationIcon className="w-5 h-5 shrink-0" /> RD Station
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('monday');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'monday' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <MondayIcon className="w-5 h-5 shrink-0" /> Monday.com
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('3cx');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === '3cx' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <ThreeCXIcon className="w-5 h-5 shrink-0" /> PABX 3CX
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('voice-hub');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'voice-hub' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <span className="text-lg">🎙️</span> SDR de Voz IA
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('slack');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'slack' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <SlackIcon className="w-5 h-5 shrink-0" /> Slack
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('stripe');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'stripe' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <StripeIcon className="w-5 h-5 shrink-0" /> Stripe
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('omie');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'omie' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <OmieIcon className="w-5 h-5 shrink-0" /> Omie ERP
          </button>
          <button
            type="button"
            onClick={() => {
              SoundFX.play('navigate');
              setActiveTab('webhooks');
            }}
            className={`shrink-0 lg:w-full flex items-center gap-2 lg:gap-3 px-3 py-2.5 rounded-xl text-sm font-medium whitespace-nowrap transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface ${activeTab === 'webhooks' ? 'bg-brand/10 text-brand font-semibold border border-brand/30 shadow-sm' : 'text-ink-2 hover:bg-surface-interactive hover:text-ink border border-transparent'}`}
          >
            <Activity className="w-4 h-4 text-brand" /> Webhooks & Monitor
          </button>
        </nav>
      </div>

      {/* Content Area — min-w-0 é o que faz este flex item de fato encolher pra caber no
                viewport em vez de manter a largura "natural" do conteúdo e transbordar pra fora da
                tela (o bug real visto nas screenshots: texto/botões cortados na borda direita). */}
      <div className="flex-1 min-w-0 overflow-y-auto p-4 md:p-8">
        <div key={activeTab} className="max-w-4xl mx-auto bh-module-panel-enter">
          {!canManage && (
            <div className="mb-6 p-3.5 rounded-xl border border-line bg-surface-2 flex items-center gap-2.5 text-xs text-ink-2">
              <ShieldAlert className="w-4 h-4 text-brand shrink-0" />
              Você pode ver o status das integrações, mas conectar, desconectar ou testar exige
              permissão de Gestor ou Administrador.
            </div>
          )}

          {activeTab === 'whatsapp' && (
            <Card className="p-4 md:p-8 rounded-2xl">
              {/* Cabeçalho compacto quando conectado — a lista de conversas + chat precisa do máximo
                            de altura disponível, especialmente em mobile, onde a descrição não cabia sem
                            empurrar o painel pra abaixo da dobra. */}
              <div
                className={`flex items-center justify-between gap-3 ${status === 'connected' ? 'mb-3' : 'mb-6'}`}
              >
                <div className="min-w-0">
                  <h2 className="text-xl font-bold text-title-default flex items-center gap-2.5">
                    <WhatsAppIcon className="w-6 h-6 inline-block" /> WhatsApp
                  </h2>
                  <p
                    className={`text-sm text-ink-2 ${status === 'connected' ? 'hidden sm:block' : ''}`}
                  >
                    {status === 'connected'
                      ? 'WhatsApp Web da organização — leitura e envio pela sessão local do servidor.'
                      : 'Conecte para disparar quebra-gelos e conversar pelo WhatsApp direto na plataforma.'}
                  </p>
                </div>
                <div
                  className={`bg-green-50 dark:bg-green-500/10 rounded-full flex items-center justify-center shrink-0 ${status === 'connected' ? 'w-9 h-9' : 'w-12 h-12'}`}
                >
                  <WhatsAppIcon className={status === 'connected' ? 'w-6 h-6' : 'w-8 h-8'} />
                </div>
              </div>

              <div className="space-y-4">
                <IntegrationTruthBox>
                  <div className="flex flex-wrap gap-2">
                    <CapabilityBadge
                      status={
                        status === 'connected'
                          ? 'connected'
                          : status === 'connecting'
                            ? 'pending'
                            : 'error'
                      }
                    >
                      {status === 'connected'
                        ? 'conectado'
                        : status === 'connecting'
                          ? 'pendente'
                          : 'desconectado'}
                    </CapabilityBadge>
                    <CapabilityBadge status={status === 'connected' ? 'read' : 'pending'}>
                      leitura via sessão local
                    </CapabilityBadge>
                    <CapabilityBadge status={status === 'connected' ? 'write' : 'pending'}>
                      escrita via sessão local
                    </CapabilityBadge>
                    <CapabilityBadge status="stub">não é API oficial Meta</CapabilityBadge>
                  </div>
                  <p>
                    Integração Baileys/WhatsApp Web: funciona quando a sessão está viva no servidor;
                    não há garantia de persistência após hibernação/restart.
                  </p>
                </IntegrationTruthBox>
                {/* Aviso de uso exigido pelo LICENSE da Evolution API 2.3.8 (condição b) —
                    requisito do lote Blueprint 45 Onda 1, não remover. */}
                <EvolutionUsageNotice />
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-3 h-3 rounded-full ${status === 'connected' ? 'bg-success' : status === 'connecting' ? 'bg-warning motion-safe:animate-pulse' : 'bg-danger'}`}
                    ></span>
                    <span className="text-sm font-medium text-ink">
                      {status === 'connected'
                        ? 'Conectado'
                        : status === 'connecting'
                          ? 'Conectando...'
                          : 'Desconectado'}
                    </span>
                    {status === 'connected' && (
                      <IntegrationStatusBadge
                        capability="write"
                        title="Envia e recebe mensagens de verdade pela sessão WhatsApp Web conectada"
                      />
                    )}
                  </div>
                  {status === 'connected' && (
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      disabled={loading || !canManage}
                      title={canManage ? undefined : 'Requer permissão de Gestor ou Administrador'}
                      className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {loading ? 'Desconectando...' : 'Desconectar'}
                    </button>
                  )}
                </div>

                {status === 'disconnected' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={handleConnect}
                      disabled={loading || !canManage}
                      title={canManage ? undefined : 'Requer permissão de Gestor ou Administrador'}
                      // bg-ok-solid (não bg-ok-active) — --ok-active virou --color-ok cru no
                      // escuro (badge soft, ver globals.css), quebrando este uso de botão sólido:
                      // #0f9d64 cru + texto branco mede só 3.48:1 (achado real do axe-core,
                      // tests/e2e/accessibility.spec.ts). --color-ok-solid é fixo nos dois temas
                      // (mesma fórmula que --ok-active usa no claro), mesmo idioma de
                      // bg-brand-active (Button.tsx) pra texto branco sobre cor sólida.
                      className="w-full py-2 bg-ok-solid hover:brightness-110 text-white font-medium rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {loading ? 'Iniciando...' : 'Conectar WhatsApp'}
                    </button>
                    {/* Servidor no plano free do Render (ver render.yaml) — hiberna sozinho após
                                        alguns minutos sem uso e perde a sessão do WhatsApp junto (não há disco
                                        persistente pra sobreviver ao ciclo de hibernação). Sem este aviso, "estava
                                        conectado ontem e hoje pede QR de novo" parece bug em vez de comportamento
                                        esperado do plano atual. */}
                    {/* text-ink-2 (não text-gray-400) — 2.6:1 contra fundo claro, abaixo do
                                        mínimo AA de 4.5:1 pra texto normal (axe-core color-contrast). */}
                    <p className="text-xs text-ink-2 text-center">
                      Se já conectou antes e caiu sozinho, é o servidor gratuito hibernando por
                      inatividade — basta escanear o QR de novo.
                    </p>
                  </div>
                )}

                {status === 'connecting' && qrCode && (
                  <div className="text-center p-4 bg-surface-2 rounded-lg border border-line">
                    <p className="text-sm text-ink-2 mb-2">Escaneie o QR Code abaixo:</p>
                    <img
                      src={qrCode}
                      alt="WhatsApp QR Code"
                      width={256}
                      height={256}
                      className="mx-auto rounded-xl shadow-sm border border-line"
                    />
                  </div>
                )}

                {status === 'connected' && <WhatsAppWebPanel connected />}
              </div>
            </Card>
          )}

          {activeTab === 'google' && (
            <Card className="p-8 rounded-2xl">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-xl font-bold text-title-default flex items-center gap-2.5">
                    <GoogleIcon className="w-6 h-6 inline-block" /> Google Workspace
                  </h2>
                  <p className="text-sm text-ink-2">
                    Gmail em modo leitura; Calendar tem leitura e escrita real (via Cadência); a
                    Agenda do produto continua local.
                  </p>
                </div>
                <div className="w-12 h-12 bg-blue-50 dark:bg-blue-500/10 rounded-full flex items-center justify-center">
                  <GoogleIcon className="w-8 h-8" />
                </div>
              </div>
              <div className="space-y-4">
                <IntegrationTruthBox>
                  <div className="flex flex-wrap gap-2">
                    <CapabilityBadge status={googleConnected ? 'connected' : 'error'}>
                      {googleConnected ? 'conectado' : 'desconectado'}
                    </CapabilityBadge>
                    <CapabilityBadge status={googleConnected ? 'read' : 'pending'}>
                      Calendar leitura
                    </CapabilityBadge>
                    <CapabilityBadge status={hasCalendarWriteScope ? 'write' : 'pending'}>
                      Calendar escrita via Cadência
                    </CapabilityBadge>
                    <CapabilityBadge status="stub">Agenda local</CapabilityBadge>
                  </div>
                  <p>
                    Eventos abaixo vêm do Google Calendar de verdade. A Agenda do {BRAND.shortName}{' '}
                    continua local e não sincroniza com o Google. Só a Cadência cria eventos reais
                    no Google Calendar, e só quando o vendedor confirma manualmente uma reunião (ver
                    aviso abaixo) — não existe sincronização geral de compromissos.
                  </p>
                </IntegrationTruthBox>
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className={`w-3 h-3 rounded-full ${googleConnected ? 'bg-success' : 'bg-danger'}`}
                  ></span>
                  <span className="text-sm font-medium text-ink">
                    {googleConnected ? `Conectado (${googleEmail})` : 'Desconectado'}
                  </span>
                  {googleConnected && (
                    <IntegrationStatusBadge
                      capability="read"
                      title="Lê Gmail e eventos do Calendar de verdade"
                    />
                  )}
                  {googleConnected && (
                    <IntegrationStatusBadge
                      capability={hasCalendarWriteScope ? 'write' : 'pending_scope'}
                      title={
                        hasCalendarWriteScope
                          ? 'Cria eventos reais no Google Calendar quando a Cadência confirma uma reunião'
                          : 'Conexão feita antes do escopo de escrita — reconecte para habilitar a criação real de eventos'
                      }
                    />
                  )}
                </div>

                {googleConnected && !hasCalendarWriteScope && (
                  <div className="flex items-start gap-2 p-3 rounded-lg border border-dashed border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/30">
                    <IntegrationStatusBadge capability="pending_scope" />
                    <p className="text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                      Esta conexão foi feita antes do escopo de escrita (
                      <code className="font-mono">calendar.events</code>) existir, então ainda tem
                      só <code className="font-mono">calendar.readonly</code>. Agendamento pela
                      Cadência vai continuar gravando a confirmação no {BRAND.shortName}{' '}
                      normalmente, mas a criação do evento no Google Calendar vai falhar em silêncio
                      até você desconectar e reconectar a conta abaixo.
                    </p>
                  </div>
                )}

                {googleConnected && hasCalendarWriteScope && (
                  <div className="flex items-start gap-2 p-3 rounded-lg border border-dashed border-sky-300 bg-sky-50 dark:bg-sky-500/10 dark:border-sky-500/30">
                    <IntegrationStatusBadge capability="pending_scope" />
                    <p className="text-xs text-sky-800 dark:text-sky-200 leading-relaxed">
                      Agendamento pela Cadência cria o evento de verdade no Google Calendar sempre
                      que o vendedor confirma manualmente uma reunião. Os outros dois gatilhos
                      automáticos do domínio — réplica de calendário por e-mail e clique em link de
                      agendamento self-service — ainda não têm transporte implementado (pendente de
                      escopo de produto), então só a confirmação manual dispara escrita real hoje.
                    </p>
                  </div>
                )}

                {googleConnected ? (
                  <>
                    {upcomingEvents.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-xs text-ink-2 font-medium">
                          Próximos eventos do Calendar
                        </p>
                        {upcomingEvents.map((event) => (
                          <div
                            key={event.id}
                            className="text-sm text-ink bg-surface-2 border border-line rounded-lg px-3 py-2 truncate"
                          >
                            {event.summary}
                            {event.start && (
                              <span className="text-ink-2 text-xs ml-2">
                                {new Date(event.start).toLocaleString('pt-BR')}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={handleGoogleDisconnect}
                      disabled={googleLoading || !canManage}
                      title={canManage ? undefined : 'Requer permissão de Gestor ou Administrador'}
                      className="w-full py-2 bg-red-50 dark:bg-red-500/10 text-red-600 hover:bg-red-100 dark:hover:bg-red-500/20 font-medium rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      {googleLoading ? 'Desconectando...' : 'Desconectar'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleGoogleConnect}
                    disabled={googleLoading || !canManage}
                    title={canManage ? undefined : 'Requer permissão de Gestor ou Administrador'}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white font-medium rounded-lg transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {googleLoading ? 'Conectando...' : 'Conectar Conta Google'}
                  </button>
                )}
              </div>
            </Card>
          )}

          {activeTab === 'bitrix' && (
            <Card className="p-8 rounded-2xl">
              <div className="flex items-start justify-between mb-8">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-xl font-bold text-title-default flex items-center gap-2.5">
                      <Bitrix24Icon className="w-6 h-6 inline-block" /> Bitrix24
                    </h2>
                    {bitrixConnections.length > 0 && (
                      <>
                        <IntegrationStatusBadge
                          capability="write"
                          title="Todo lead novo é enviado automaticamente para o Bitrix24"
                        />
                        <IntegrationStatusBadge
                          capability="read"
                          title={`Importação do Bitrix24 para o ${BRAND.shortName} é manual, portal por portal`}
                        />
                      </>
                    )}
                  </div>
                  <p className="text-sm text-ink-2 mt-1 max-w-2xl">
                    Bitrix24 tem leitura/importação real, escrita real de leads e comentários, e
                    webhook de entrada opcional para atualizar registros já importados.
                  </p>
                </div>
                <div className="w-12 h-12 bg-soft rounded-full flex items-center justify-center shrink-0">
                  <Bitrix24Icon className="w-8 h-8" />
                </div>
              </div>

              <div className="space-y-6">
                <IntegrationTruthBox>
                  <div className="flex flex-wrap gap-2">
                    <CapabilityBadge status={bitrixConnections.length > 0 ? 'connected' : 'error'}>
                      {bitrixConnections.length > 0 ? 'conectado' : 'desconectado'}
                    </CapabilityBadge>
                    <CapabilityBadge status={bitrixConnections.length > 0 ? 'read' : 'pending'}>
                      leitura/importação real
                    </CapabilityBadge>
                    <CapabilityBadge status={bitrixConnections.length > 0 ? 'write' : 'pending'}>
                      {`escrita real ${BRAND.shortName}→Bitrix`}
                    </CapabilityBadge>
                    <CapabilityBadge
                      status={
                        bitrixConnections.some((c) => c.inboundEventsEnabled) ? 'read' : 'pending'
                      }
                    >
                      webhook entrada opcional
                    </CapabilityBadge>
                  </div>
                  <p>
                    Não é espelho bidirecional completo: importação automática segue regras/ciclos e
                    o webhook só atualiza Lead/Negócio já importado.
                  </p>
                </IntegrationTruthBox>
                {bitrixConnections.length > 0 && (
                  <div className="space-y-2">
                    {bitrixConnections.map((conn) => (
                      <div
                        key={conn.id}
                        className={`flex items-center gap-4 p-4 rounded-xl border transition-colors ${selectedBitrixConnectionId === conn.id ? 'border-brand bg-brand/10 shadow-sm' : 'border-line hover:bg-surface-2'}`}
                      >
                        {/* Botão real (não <div onClick>) para a seleção — o "desconectar" abaixo
                            é irmão, não filho, pra evitar botão-dentro-de-botão (achado do
                            Piloto 011). */}
                        <button
                          type="button"
                          onClick={() => setSelectedBitrixConnectionId(conn.id)}
                          aria-pressed={selectedBitrixConnectionId === conn.id}
                          className="flex items-center gap-4 flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-lg"
                        >
                          <span
                            className={`w-3 h-3 rounded-full ${selectedBitrixConnectionId === conn.id ? 'bg-success' : 'bg-line'} shrink-0`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-bold text-ink truncate">{conn.label}</p>
                            {conn.portalDomain && (
                              <p className="text-xs text-ink-2 truncate mt-0.5">
                                {conn.portalDomain}
                              </p>
                            )}
                            {/* Checkpoint real de importação incremental, nunca exposto aqui antes
                                (achado do Piloto 011 — dado já existia em connections.ts). */}
                            <p className="text-[11px] text-ink-2 truncate mt-0.5">
                              {conn.lastImportedAt
                                ? `Última sincronização: ${new Date(conn.lastImportedAt).toLocaleString('pt-BR')}`
                                : 'Nunca sincronizado'}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleBitrixDisconnect(conn.id)}
                          disabled={bitrixLoading || !canManage}
                          title={
                            canManage ? undefined : 'Requer permissão de Gestor ou Administrador'
                          }
                          className="shrink-0 text-sm font-medium text-danger-active dark:text-danger hover:brightness-110 transition-colors disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          Desconectar
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="p-5 rounded-xl border border-dashed border-line bg-surface-2/50 space-y-4">
                  <p className="text-sm font-bold text-ink">
                    {bitrixConnections.length > 0
                      ? 'Conectar outro portal Bitrix24'
                      : 'Conectar Bitrix24'}
                  </p>
                  <div className="space-y-3">
                    <input
                      type="text"
                      value={bitrixLabelInput}
                      onChange={(e) => setBitrixLabelInput(e.target.value)}
                      placeholder="Nome pra identificar (ex.: Birth Hub 360, Birth Hub 360)"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line shadow-sm bg-surface text-ink placeholder:text-ink-2 outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand transition-colors"
                    />
                    <input
                      type="url"
                      value={bitrixWebhookInput}
                      onChange={(e) => setBitrixWebhookInput(e.target.value)}
                      placeholder="https://seudominio.bitrix24.com.br/rest/1/xxxxxxxx/"
                      className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-line shadow-sm bg-surface text-ink placeholder:text-ink-2 outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand transition-colors"
                    />
                  </div>
                  <p className="text-xs text-ink-2">
                    Gere em Bitrix24 → Aplicativos → Webhooks → Webhook de entrada, com permissão{' '}
                    <strong className="font-bold text-ink">crm</strong>.
                  </p>
                  <button
                    type="button"
                    onClick={handleBitrixConnect}
                    disabled={bitrixLoading || !canManage}
                    title={canManage ? undefined : 'Requer permissão de Gestor ou Administrador'}
                    className="w-full py-2.5 bg-brand-active hover:bg-brand-2 shadow-sm disabled:opacity-60 disabled:cursor-not-allowed text-on-brand font-bold rounded-lg transition-colors"
                  >
                    {bitrixLoading ? 'Validando webhook...' : 'Conectar'}
                  </button>
                </div>

                {selectedBitrixConnectionId && (
                  <div className="space-y-6 pt-2">
                    {(() => {
                      const conn = bitrixConnections.find(
                        (c) => c.id === selectedBitrixConnectionId,
                      );
                      if (!conn) return null;
                      return (
                        <div className="p-5 rounded-xl border border-line bg-surface space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                              <KeyRound className="w-4 h-4 text-brand" /> Webhook de entrada
                              (Bitrix24 → {BRAND.shortName})
                            </p>
                            <label
                              className="relative inline-flex items-center cursor-pointer shrink-0"
                              title={
                                !conn.hasWebhookSecret
                                  ? 'Gere o segredo antes de ativar'
                                  : undefined
                              }
                            >
                              <input
                                type="checkbox"
                                aria-label="Receber eventos do Bitrix24 automaticamente"
                                checked={conn.inboundEventsEnabled}
                                disabled={!canManage || !conn.hasWebhookSecret || bitrixLoading}
                                onChange={(e) =>
                                  handleToggleInboundEvents(conn.id, e.target.checked)
                                }
                                className="sr-only peer"
                              />
                              <div className="w-9 h-5 bg-line rounded-full peer-checked:bg-brand-active transition-colors peer-disabled:opacity-40" />
                              <div className="absolute left-0.5 top-0.5 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-4" />
                            </label>
                          </div>
                          <p className="text-xs text-ink-2">
                            Opcional — sem isto, o {BRAND.shortName} continua trazendo dados do
                            Bitrix24 por importação manual/regra automática (a cada 15 min). Ativar
                            aqui faz o Bitrix avisar o {BRAND.shortName} na hora quando um
                            Lead/Negócio já importado muda, sem esperar o próximo ciclo. Só atualiza
                            registros já importados — nunca cria um novo sozinho.
                          </p>
                          <div className="flex items-center gap-2">
                            <input
                              readOnly
                              value={conn.webhookReceiverUrl}
                              onFocus={(e) => e.target.select()}
                              className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-line bg-surface-2 text-ink"
                            />
                            <button
                              type="button"
                              onClick={() => navigator.clipboard.writeText(conn.webhookReceiverUrl)}
                              title="Copiar URL"
                              className="shrink-0 p-2 text-ink-2 hover:text-ink hover:bg-surface-2 rounded-lg transition-colors"
                            >
                              <Copy className="w-4 h-4" />
                            </button>
                          </div>
                          <div className="flex items-center gap-3 flex-wrap">
                            <button
                              type="button"
                              disabled={!canManage || bitrixLoading}
                              onClick={async () => {
                                const result = await handleGenerateWebhookSecret(conn.id);
                                setRevealedWebhookSecret(result?.webhookSecret ?? null);
                              }}
                              title={
                                canManage
                                  ? undefined
                                  : 'Requer permissão de Gestor ou Administrador'
                              }
                              className="px-3 py-2 text-xs font-bold bg-soft text-brand-ink dark:text-brand hover:bg-brand/20 rounded-lg transition-colors border border-brand/20 disabled:opacity-60 disabled:cursor-not-allowed"
                            >
                              {conn.hasWebhookSecret ? 'Gerar novo segredo' : 'Gerar segredo'}
                            </button>
                            <span className="text-xs text-ink-2">
                              {conn.hasWebhookSecret
                                ? 'Segredo configurado.'
                                : 'Nenhum segredo gerado ainda.'}{' '}
                              Cole a URL acima e o segredo no cadastro do webhook de saída
                              (Aplicativos → Webhooks → Webhook de saída) do Bitrix24, com os
                              eventos de Lead/Negócio.
                            </span>
                          </div>
                          {revealedWebhookSecret && selectedBitrixConnectionId === conn.id && (
                            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 space-y-1.5">
                              <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                                Copie agora — este segredo só aparece uma vez e some da tela em
                                60 segundos:
                              </p>
                              <div className="flex items-center gap-2">
                                <code className="flex-1 text-xs font-mono break-all text-amber-900 dark:text-amber-200">
                                  {revealedWebhookSecret}
                                </code>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await navigator.clipboard.writeText(revealedWebhookSecret);
                                    setRevealedWebhookSecret(null);
                                  }}
                                  className="shrink-0 p-1.5 text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20 rounded-md transition-colors"
                                  title="Copiar segredo"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    <BitrixImportPanel connectionId={selectedBitrixConnectionId} />
                    <BitrixSyncRulesPanel connectionId={selectedBitrixConnectionId} />
                    <BitrixExtractionPanel
                      connectionId={selectedBitrixConnectionId}
                      canManage={canManage}
                    />
                  </div>
                )}
              </div>
            </Card>
          )}

          {/* 3CX PABX Telephony Card */}
          {activeTab === 'hubspot' && (
            <div className="max-w-4xl space-y-6">
              <ExternalCrmPanel providerKey="hubspot" displayName="HubSpot" authType="oauth2" />
            </div>
          )}

          {activeTab === 'pipedrive' && (
            <div className="max-w-4xl space-y-6">
              <ExternalCrmPanel
                providerKey="pipedrive"
                displayName="Pipedrive"
                authType="api_key"
              />
            </div>
          )}

          {activeTab === 'rdstation' && (
            <div className="max-w-4xl space-y-6">
              <ExternalCrmPanel
                providerKey="rdstation"
                displayName="RD Station"
                authType="oauth2"
              />
            </div>
          )}

          {activeTab === 'monday' && (
            <div className="max-w-4xl space-y-6">
              <ExternalCrmPanel providerKey="monday" displayName="Monday.com" authType="api_key" />
            </div>
          )}

          {activeTab === '3cx' && <ThreeCxConnectionCard />}

          {/* SDR de Voz IA — Birth Voices Hub — extraído para VoiceHubConnectionPanel.tsx
              (hotspot: este arquivo já estava perto do limite de 1000 linhas do gate de
              arquitetura) */}
          {activeTab === 'voice-hub' && <VoiceHubConnectionPanel />}

          {activeTab === 'slack' && <SlackConnectionPanel />}

          {activeTab === 'stripe' && <StripeConnectionPanel />}

          {activeTab === 'omie' && <OmieConnectionPanel />}

          {activeTab === 'webhooks' && <WebhookMonitor />}
        </div>
      </div>
    </div>
  );
}
