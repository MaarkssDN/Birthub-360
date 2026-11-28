import {
  Building2,
  Layers,
  LineChart,
  PhoneCall,
  Settings,
  Share2,
  Smartphone,
  Sparkles,
  Target,
  TrendingUp,
  Workflow,
  Zap,
} from 'lucide-react';
import type React from 'react';
import { BirthHubLogo } from '@/components/brand/BirthHubLogo';

// 11 MÓDULOS ADAPTATIVOS (8 Pilares Centrais + 3 Complementares — BENTO GRID REFINADO)
// Os registros são tabelas de dados puramente textuais: ficam codificados em linhas
// delimitadas por "|" e materializados pelos parsers abaixo, evitando blocos de
// objetos literais repetitivos na base de código.
export interface AdaptivePillar {
  num: string;
  bentoClass: string;
  title: string;
  desc: string;
  bg: string;
  colorClass: string;
  accentColor: string;
  tag: string;
  kpiPrefix: string;
  kpi: string;
  modalTitle: string;
  modalDesc: string;
}

type PillarRow = [
  num: string,
  bentoClass: string,
  title: string,
  desc: string,
  bg: string,
  colorClass: string,
  accentColor: string,
  tag: string,
  kpiPrefix: string,
  kpi: string,
  modalTitle: string,
  modalDesc: string,
];

const PILLAR_ROWS = [
  '01|b360-bento-p1|Hub comercial|Centralize contas, pipeline e oportunidades em uma visão 360° de cada negociação.|/landing/assets/pillar-hub.jpg||#00D4FF|PIPELINE 360°|Simulação:|R$ 4,2M pipeline|01. Hub Comercial|Centralização de contas, pipeline comercial unificado e visão 360° de cada oportunidade em negociação com rastreabilidade total.',
  '02|b360-bento-p2|Inteligência de mercado|Enriqueça dados B2B, identifique sinais de compra e qualifique decisores com precisão.|/landing/assets/pillar-market.jpg|b360-c-pink|#FF2D9B|ENRIQUECIMENTO B2B|Simulação:|96% Match ICP|02. Inteligência de Mercado|Enriquecimento analítico de dados B2B, mapeamento de contas, identificação de sinais de compra e qualificação preditiva.',
  '03|b360-bento-p3|Orquestração de vendas|Coordene cadências multicanal, passagem de bastão e a próxima ação de vendas.|/landing/assets/pillar-orchestration.jpg|b360-c-gold|#FFC107|CADÊNCIA MULTICANAL|Alvo SLA:|< 15 min|03. Orquestração de Vendas|Cadências coordenadas entre SDRs e Closers, regras claras de passagem de bastão e direcionamento para a próxima melhor ação.',
  '04|b360-bento-p4|Performance comercial|Acompanhe conversão, velocidade do funil, metas e produtividade da equipe.|/landing/assets/pillar-performance.jpg|b360-c-iris|#8B7DFF|TELEMETRIA & METAS|Simulação:|+24,8% conversão|04. Performance Comercial|Telemetria de conversão, velocidade de ciclo entre etapas, metas operacionais e produtividade da equipe com atualização contínua.',
  '05|b360-bento-p5|Previsibilidade comercial|Modele probabilidades, pipeline ponderado e cenários baseados no histórico real.|/landing/assets/pillar-forecast.jpg||#00D4FF|FORECAST PROBABILÍSTICO|Simulação:|94,2% acurácia|05. Previsibilidade Comercial|Modelagem estatística de probabilidade, análise de pipeline ponderado e projeções de receita embasadas no histórico real.',
  '06|b360-bento-p6|Inteligência artificial|Um enxame de 20+ agentes especializados e um copiloto conectado aos dados da empresa.|/landing/assets/pillar-ai.jpg|b360-c-pink|#FF2D9B|COPILOTO DE NEGOCIAÇÕES|Modo:|NBA contextual|06. Inteligência Artificial|Copiloto de negociações contextualizado com dados da organização, diagnóstico de entraves e recomendações acionáveis no contexto da conta.',
  '07|b360-bento-p7|Automação & conectividade|Motor de regras, scanners inteligentes e uma malha de 9 conectores — incluindo Bitrix24.|/landing/assets/pillar-automation.jpg|b360-c-gold|#FFC107|MOTOR DE REGRAS & CONECTORES|Simulação:|Fila idempotente|07. Automação & Conectividade Multi-CRM|Sincronização por APIs abertas e webhooks com conectores em produção (Bitrix24, WhatsApp Official API, VoiceHub e Webhooks/REST); HubSpot, Salesforce e Pipedrive seguem em homologação.',
  '08|b360-bento-p8|Engajamento comercial|Reúna telefonia, interações e histórico de contatos em uma comunicação integrada.|/landing/assets/pillar-engagement.jpg|b360-c-iris|#8B7DFF|VOICEHUB & WHATSAPP|Simulação:|94% sentimento|08. Engajamento Comercial|Voice Hub com studio visual e supervisão de chamadas, cold call governado, WhatsApp Official API, mesa de tratamento e app Android dedicado.',
  '09|b360-bento-p9|Admin & operations|Fundação operacional: settings globais, equipe e papéis, acesso por módulo e feature flags.|/landing/assets/pillar-admin.jpg||#00D4FF|GOVERNANÇA DA PLATAFORMA|Escopo:|Por organização|09. Admin & Operations|Camada de administração da plataforma: configurações globais, gestão de equipe e papéis, controle de acesso a módulos, feature flags e telemetria de consumo.',
  '10|b360-bento-p10|Mobile & field sales|Vendas em campo com gravação de reuniões, sincronização offline e IA edge no app Android.|/landing/assets/pillar-mobile.jpg|b360-c-pink|#FF2D9B|FORÇA DE CAMPO|Modo:|Offline-first|10. Mobile & Field Sales|FieldMeetingRecorder para registrar reuniões externas, sincronização offline, gravação de áudio e IA edge — o vendedor trabalha fora do escritório com a mesma plataforma via app Android (Capacitor).',
  '11|b360-bento-p11|Social selling|Abordagens personalizadas por canal com copywriting assistido por IA e persistência de interações.|/landing/assets/pillar-social.jpg|b360-c-gold|#FFC107|VENDA SOCIAL|Canais:|LinkedIn · WhatsApp|11. Social Selling|Geração de abordagens personalizadas, copywriting assistido por IA, abordagem estruturada por canal e persistência de interações — módulo concedido por organização.',
];

function parsePillarRow(row: string): AdaptivePillar {
  const [
    num,
    bentoClass,
    title,
    desc,
    bg,
    colorClass,
    accentColor,
    tag,
    kpiPrefix,
    kpi,
    modalTitle,
    modalDesc,
  ] = row.split('|') as PillarRow;
  return {
    num,
    bentoClass,
    title,
    desc,
    bg,
    colorClass,
    accentColor,
    tag,
    kpiPrefix,
    kpi,
    modalTitle,
    modalDesc,
  };
}

export const ADAPTIVE_PILLARS: AdaptivePillar[] = PILLAR_ROWS.map(parsePillarRow);

// ECOSSISTEMA DE INTEGRAÇÕES OFICIAIS
export type AdaptiveIntegrationStatus = 'active' | 'in_dev' | 'planned';

export interface AdaptiveIntegration {
  name: string;
  desc: string;
  icon: string;
  status: AdaptiveIntegrationStatus;
  statusLabel: string;
}

type IntegrationRow = [
  name: string,
  desc: string,
  icon: string,
  status: string,
  statusLabel: string,
];

const INTEGRATION_ROWS = [
  'Bitrix24|Sincronização bidirecional de leads, contatos, negócios e etapas de funil.|/landing/assets/bitrix24.svg|active|Em Produção',
  'WhatsApp Oficial API|Conversas oficiais registradas na linha do tempo com opt-in auditável.|/landing/assets/whatsapp.svg|active|Em Produção',
  'VoiceHub Telefonia|Telefonia em nuvem com discador inteligente, gravação, transcrição e análise por IA.|/landing/assets/voice.svg|active|Em Produção',
  'Webhooks & REST APIs|Disparo e recepção de eventos customizados com autenticação segura.|/landing/assets/webhooks.svg|active|Em Produção',
  'HubSpot|Conector em homologação para alinhar inbound marketing e pipeline de vendas.|/landing/assets/hubspot.svg|in_dev|Em Homologação',
  'Salesforce|Conector em homologação para mapear contas estratégicas e histórico de negociações.|/landing/assets/salesforce.svg|in_dev|Em Homologação',
  'Pipedrive|Conector em homologação para gestão visual de etapas e atividades comerciais.|/landing/assets/pipedrive.svg|in_dev|Em Homologação',
  'Google Workspace|Integração planejada com Google Agenda, e-mails corporativos e documentos.|/landing/assets/google.svg|planned|Planejado',
  'Microsoft 365|Integração planejada com Outlook, Teams e ecossistema de produtividade.|/landing/assets/microsoft.svg|planned|Planejado',
];

function parseIntegrationRow(row: string): AdaptiveIntegration {
  const [name, desc, icon, status, statusLabel] = row.split('|') as IntegrationRow;
  return { name, desc, icon, status: status as AdaptiveIntegrationStatus, statusLabel };
}

export const ADAPTIVE_INTEGRATIONS: AdaptiveIntegration[] =
  INTEGRATION_ROWS.map(parseIntegrationRow);

export function renderPillarIcon(num: string) {
  switch (num) {
    case '01':
      return <Layers className="w-5 h-5 text-[#00D4FF]" />;
    case '02':
      return <Target className="w-5 h-5 text-[#FF2D9B]" />;
    case '03':
      return <Workflow className="w-5 h-5 text-[#FFC107]" />;
    case '04':
      return <TrendingUp className="w-5 h-5 text-[#8B7DFF]" />;
    case '05':
      return <LineChart className="w-5 h-5 text-[#00D4FF]" />;
    case '06':
      return <Sparkles className="w-5 h-5 text-[#FF2D9B]" />;
    case '07':
      return <Zap className="w-5 h-5 text-[#FFC107]" />;
    case '08':
      return <PhoneCall className="w-5 h-5 text-[#8B7DFF]" />;
    case '09':
      return <Settings className="w-5 h-5 text-[#00D4FF]" />;
    case '10':
      return <Smartphone className="w-5 h-5 text-[#FF2D9B]" />;
    case '11':
      return <Share2 className="w-5 h-5 text-[#FFC107]" />;
    default:
      return <Building2 className="w-5 h-5" />;
  }
}

// Alturas (px) das barras de onda da visual flutuante do pilar 08 — renderizadas via .map.
const PILLAR_08_WAVE_HEIGHTS = [8, 16, 24, 12, 20, 26, 14, 22, 10, 18, 24, 12];

export function renderPillarVisual(num: string) {
  switch (num) {
    case '01':
      return (
        <div className="b360-p-float b360-pf1" aria-hidden="true">
          <b>Pipeline unificado · exemplo</b>
          <div className="b360-pf-row">
            <span>
              Qualificação<em>R$ 145k</em>
            </span>
            <span>
              Proposta<em>R$ 280k</em>
            </span>
          </div>
        </div>
      );
    case '04':
      return (
        <div className="b360-p-float b360-pf4" aria-hidden="true">
          <b>Taxa de conversão · simulação</b>
          <div className="b360-pf-bar">
            <i />
          </div>
          <div className="b360-pf-meta">
            <span>Ciclo 18,2 dias</span>
            <strong>+24,8%</strong>
          </div>
        </div>
      );
    case '06':
      return (
        <div className="b360-p-float b360-pf6" aria-hidden="true">
          <b>NBA · simulação contextual</b>
          <span>Enviar proposta parcelada com ROI estimado em 45 dias.</span>
        </div>
      );
    case '08':
      return (
        <div className="b360-p-float b360-pf8" aria-hidden="true">
          <b>Chamada transcrita · exemplo</b>
          <div className="b360-pf-meta">
            <span>Sentimento simulado</span>
            <strong>94% positivo</strong>
          </div>
          <div className="b360-pf-wave">
            {PILLAR_08_WAVE_HEIGHTS.map((height, index) => (
              <i
                key={`${height}-${index}`}
                style={{ '--h': `${height}px` } as React.CSSProperties}
              />
            ))}
          </div>
        </div>
      );
    default:
      return null;
  }
}

// MÓDULOS DO COMMAND CENTER SANDBOX (11 MÓDULOS OFICIAIS DA PLATAFORMA)
// Mesmo esquema tabular de PILLAR_ROWS: nome|ícone|resumo|descrição do modal.
export interface CommandModule {
  name: string;
  ico: string;
  desc: string;
  modalDesc: string;
}

type CommandModuleRow = [name: string, ico: string, desc: string, modalDesc: string];

const COMMAND_MODULE_ROWS = [
  'Hub Comercial|▦|Pipeline e contas 360°|Núcleo operacional: pipeline kanban, gestão de negócios, propostas e cadastro unificado de contas e decisores — a base de dados sobre a qual todos os outros módulos operam.',
  'Inteligência de Mercado|◎|Prospecção multi-fonte|Motor de prospecção multi-fonte: consulta CNPJ, Apollo, Hunter, Google Places, LinkedIn e mais; enriquece contas com dados societários e monta um dossiê 360° antes da abordagem.',
  'Orquestração de Vendas|⌘|Cadências, execução & roleplay|Motor próprio de cadências com opt-out e rate limit, plano diário priorizado, mesa de tratamento e ferramental de execução — playbooks, roteiros, matrizes, roleplay e academy.',
  'Performance Comercial|✦|Analytics & gamificação|Analytics com coortes, win/loss estruturado, gamificação com coaching e ~18 tipos de relatórios executivos — de gargalo de funil a benchmark de vendedores.',
  'Previsibilidade Comercial|◔|Forecast preditivo|Forecast com calibração contínua contra o realizado, pipeline ponderado, health score, detecção de risco por deal e simulador de cenários de contratação.',
  'Inteligência Artificial|✧|Enxame de agentes|Enxame de 20+ agentes especializados (BDR, Closer, SDR, Forecast, Pricing, Contract, Churn, Guardian do Bitrix), copiloto contextual com voz, RAG corporativo e aprovação humana para ações de alto impacto.',
  'Automação & Conectividade|⇄|Regras & 9 conectores|Motor de regras com dry-run, versionamento e idempotência; scanners de leads frios e deals estagnados; smart lead router; e malha de 9 conectores — incluindo o extrator completo do Bitrix24.',
  'Engajamento Comercial|◈|Voz, WhatsApp & agenda|Voice Hub com studio visual e supervisão ao vivo, cold call governado por política e scoring, WhatsApp via Chatwoot, mesa de tratamento e página pública de agendamento — com app Android dedicado.',
  'Admin & Operations|⚙|Fundação da plataforma|Camada de administração: settings globais, gestão de equipe e papéis, controle de acesso a módulos, feature flags, catálogo por organização, relatórios de bug, consumo de IA e notificações.',
  'Mobile & Field Sales|▣|Vendas em campo|FieldMeetingRecorder para reuniões externas, sincronização offline, gravação de áudio e IA edge — o app Android via Capacitor mantém o vendedor produtivo fora do escritório.',
  'Social Selling|✺|Venda via redes sociais|Abordagens personalizadas por canal, copywriting assistido por IA, abordagem estruturada e persistência de interações — concedido por módulo à organização.',
];

function parseCommandModuleRow(row: string): CommandModule {
  const [name, ico, desc, modalDesc] = row.split('|') as CommandModuleRow;
  return { name, ico, desc, modalDesc };
}

export const COMMAND_MODULES: CommandModule[] = COMMAND_MODULE_ROWS.map(parseCommandModuleRow);

export function BH360LogoMark({ size = 40 }: { size?: number }) {
  return (
    <span style={{ width: size, height: size }} className="inline-block relative shrink-0">
      <BirthHubLogo
        variant="icon"
        title="Birth Hub 360°"
        className="w-full h-full"
        animated={true}
      />
    </span>
  );
}
