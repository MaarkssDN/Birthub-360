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

// Extraído verbatim de ../Landing360.tsx (DEM-20261210-HOTSPOTS-MODULARIZACAO).
// Refatoração mecânica: JSX/estado movidos sem alteração de conteúdo, ordem ou props.

// Fábricas tipadas dos arrays de dados abaixo: cada entrada é uma tupla compacta na ordem
// dos campos do objeto retornado, sem repetir a estrutura entrada a entrada (duplicação
// estrutural apontada pelo Sonar). Valores, textos e ordem idênticos aos originais.
interface AdaptivePillar {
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
type AdaptivePillarRow = [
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
const adaptivePillar = ([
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
]: AdaptivePillarRow): AdaptivePillar => ({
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
});

type AdaptiveIntegrationStatus = 'active' | 'in_dev' | 'planned';
interface AdaptiveIntegration {
  name: string;
  desc: string;
  icon: string;
  status: AdaptiveIntegrationStatus;
  statusLabel: string;
}
type AdaptiveIntegrationRow = [
  name: string,
  desc: string,
  icon: string,
  status: AdaptiveIntegrationStatus,
  statusLabel: string,
];
const adaptiveIntegration = ([
  name,
  desc,
  icon,
  status,
  statusLabel,
]: AdaptiveIntegrationRow): AdaptiveIntegration => ({ name, desc, icon, status, statusLabel });

interface CommandModule {
  name: string;
  ico: string;
  desc: string;
  modalDesc: string;
}
type CommandModuleRow = [name: string, ico: string, desc: string, modalDesc: string];
const commandModule = ([name, ico, desc, modalDesc]: CommandModuleRow): CommandModule => ({
  name,
  ico,
  desc,
  modalDesc,
});

// 11 MÓDULOS ADAPTATIVOS (8 Pilares Centrais + 3 Complementares — BENTO GRID REFINADO)
// biome-ignore format: entradas em uma linha para não repetir a estrutura (duplicação Sonar)
export const ADAPTIVE_PILLARS = [
  adaptivePillar(['01', 'b360-bento-p1', 'Hub comercial', 'Centralize contas, pipeline e oportunidades em uma visão 360° de cada negociação.', '/landing/assets/pillar-hub.jpg', '', '#00D4FF', 'PIPELINE 360°', 'Simulação:', 'R$ 4,2M pipeline', 'Hub Comercial', 'Centralização de contas, pipeline comercial unificado e visão 360° de cada oportunidade em negociação com rastreabilidade total.']),
  adaptivePillar(['02', 'b360-bento-p2', 'Inteligência de mercado', 'Enriqueça dados B2B, identifique sinais de compra e qualifique decisores com precisão.', '/landing/assets/pillar-market.jpg', 'b360-c-pink', '#FF2D9B', 'ENRIQUECIMENTO B2B', 'Simulação:', '96% Match ICP', 'Inteligência de Mercado', 'Enriquecimento analítico de dados B2B, mapeamento de contas, identificação de sinais de compra e qualificação preditiva.']),
  adaptivePillar(['03', 'b360-bento-p3', 'Orquestração de vendas', 'Coordene cadências multicanal, passagem de bastão e a próxima ação de vendas.', '/landing/assets/pillar-orchestration.jpg', 'b360-c-gold', '#FFC107', 'CADÊNCIA MULTICANAL', 'Alvo SLA:', '< 15 min', 'Orquestração de Vendas', 'Cadências coordenadas entre SDRs e Closers, regras claras de passagem de bastão e direcionamento para a próxima melhor ação.']),
  adaptivePillar(['04', 'b360-bento-p4', 'Performance comercial', 'Acompanhe conversão, velocidade do funil, metas e produtividade da equipe.', '/landing/assets/pillar-performance.jpg', 'b360-c-iris', '#8B7DFF', 'TELEMETRIA & METAS', 'Simulação:', '+24,8% conversão', 'Performance Comercial', 'Telemetria de conversão, velocidade de ciclo entre etapas, metas operacionais e produtividade da equipe com atualização contínua.']),
  adaptivePillar(['05', 'b360-bento-p5', 'Previsibilidade comercial', 'Modele probabilidades, pipeline ponderado e cenários baseados no histórico real.', '/landing/assets/pillar-forecast.jpg', '', '#00D4FF', 'FORECAST PROBABILÍSTICO', 'Simulação:', '94,2% acurácia', 'Previsibilidade Comercial', 'Modelagem estatística de probabilidade, análise de pipeline ponderado e projeções de receita embasadas no histórico real.']),
  adaptivePillar(['06', 'b360-bento-p6', 'Inteligência artificial', 'Um enxame de 20+ agentes especializados e um copiloto conectado aos dados da empresa.', '/landing/assets/pillar-ai.jpg', 'b360-c-pink', '#FF2D9B', 'COPILOTO DE NEGOCIAÇÕES', 'Modo:', 'NBA contextual', 'Inteligência Artificial', 'Copiloto de negociações contextualizado com dados da organização, diagnóstico de entraves e recomendações acionáveis no contexto da conta.']),
  adaptivePillar(['07', 'b360-bento-p7', 'Automação & conectividade', 'Motor de regras, scanners inteligentes e conectores de CRM e mensageria — incluindo Bitrix24.', '/landing/assets/pillar-automation.jpg', 'b360-c-gold', '#FFC107', 'MOTOR DE REGRAS & CONECTORES', 'Simulação:', 'Fila idempotente', 'Automação & Conectividade Multi-CRM', 'Sincronização por APIs abertas e webhooks com conectores disponíveis na plataforma (Bitrix24, WhatsApp API, VoiceHub e Webhooks/REST); HubSpot, Salesforce e Pipedrive seguem em homologação.']),
  adaptivePillar(['08', 'b360-bento-p8', 'Engajamento comercial', 'Reúna telefonia, interações e histórico de contatos em uma comunicação integrada.', '/landing/assets/pillar-engagement.jpg', 'b360-c-iris', '#8B7DFF', 'VOICEHUB & WHATSAPP', 'Simulação:', '94% sentimento', 'Engajamento Comercial', 'Voice Hub com studio visual e supervisão de chamadas, cold call governado, WhatsApp Official API, mesa de tratamento e app Android dedicado.']),
  adaptivePillar(['01', 'b360-bento-p1', 'Hub comercial', 'Centralize contas, pipeline e oportunidades em uma visão 360° de cada negociação.', '/landing/assets/pillar-hub.jpg', '', '#00D4FF', 'PIPELINE 360°', 'Simulação:', 'R$ 4,2M pipeline', 'Hub Comercial', 'Centralização de contas, pipeline comercial unificado e visão 360° de cada oportunidade em negociação com histórico registrado.']),
  adaptivePillar(['02', 'b360-bento-p2', 'Inteligência de mercado', 'Enriquecimento de contas a partir de dados cadastrais e sinais comerciais registrados.', '/landing/assets/pillar-market.jpg', 'b360-c-pink', '#FF2D9B', 'ENRIQUECIMENTO B2B', 'Simulação:', '96% Match ICP', 'Inteligência de Mercado', 'Enriquecimento de contas a partir de dados cadastrais da empresa e sinais comerciais registrados na plataforma.']),
  adaptivePillar(['03', 'b360-bento-p3', 'Orquestração de vendas', 'Coordene cadências multicanal, passagem de bastão e a próxima ação de vendas.', '/landing/assets/pillar-orchestration.jpg', 'b360-c-gold', '#FFC107', 'CADÊNCIA MULTICANAL', 'Próxima ação:', 'Fila priorizada', 'Orquestração de Vendas', 'Cadências coordenadas entre SDRs e Closers, regras claras de passagem de bastão e direcionamento para a próxima melhor ação.']),
  adaptivePillar(['04', 'b360-bento-p4', 'Performance comercial', 'Acompanhe conversão, velocidade do funil, metas e produtividade da equipe.', '/landing/assets/pillar-performance.jpg', 'b360-c-iris', '#8B7DFF', 'TELEMETRIA & METAS', 'Simulação:', '+24,8% conversão', 'Performance Comercial', 'Telemetria de conversão, velocidade de ciclo entre etapas, metas operacionais e produtividade da equipe nos relatórios da plataforma.']),
  adaptivePillar(['05', 'b360-bento-p5', 'Previsibilidade comercial', 'Acompanhe pipeline ponderado e metas comerciais registradas.', '/landing/assets/pillar-forecast.jpg', '', '#00D4FF', 'FORECAST E METAS', 'Base:', 'Pipeline ponderado', 'Previsibilidade Comercial', 'Previsibilidade a partir do pipeline ponderado e das metas comerciais registradas na plataforma.']),
  adaptivePillar(['06', 'b360-bento-p6', 'Inteligência artificial', 'Copiloto conectado aos dados da empresa, com recomendações no contexto de cada conta.', '/landing/assets/pillar-ai.jpg', 'b360-c-pink', '#FF2D9B', 'COPILOTO DE NEGOCIAÇÕES', 'Modo:', 'NBA contextual', 'Inteligência Artificial', 'Copiloto de negociações contextualizado com dados da organização, diagnóstico de entraves e recomendações acionáveis no contexto da conta.']),
  adaptivePillar(['07', 'b360-bento-p7', 'Automação & conectividade', 'Motor de regras e conectores disponíveis hoje — incluindo Bitrix24 e WhatsApp.', '/landing/assets/pillar-automation.jpg', 'b360-c-gold', '#FFC107', 'MOTOR DE REGRAS & CONECTORES', 'Simulação:', 'Fila idempotente', 'Automação & Conectividade', 'Sincronização por APIs e webhooks com os conectores disponíveis hoje: Bitrix24, WhatsApp Official API e Webhooks/REST.']),
  adaptivePillar(['08', 'b360-bento-p8', 'Engajamento comercial', 'Reúna conversas de WhatsApp, interações e histórico de contatos em uma comunicação integrada.', '/landing/assets/pillar-engagement.jpg', 'b360-c-iris', '#8B7DFF', 'WHATSAPP & INTERAÇÕES', 'Simulação:', '94% sentimento', 'Engajamento Comercial', 'Conversas de WhatsApp registradas na linha do tempo do contato, com opt-in auditável, mesa de tratamento e histórico unificado.']),
  adaptivePillar(['09', 'b360-bento-p9', 'Administração e Operações', 'Fundação operacional: settings globais, equipe e papéis, acesso por módulo e feature flags.', '/landing/assets/pillar-admin.jpg', '', '#00D4FF', 'GOVERNANÇA DA PLATAFORMA', 'Escopo:', 'Por organização', 'Administração e Operações', 'Camada de administração da plataforma: configurações globais, gestão de equipe e papéis, controle de acesso a módulos, feature flags e telemetria de consumo.']),
  adaptivePillar(['10', 'b360-bento-p10', 'Mobile & field sales', 'Registro de reuniões e atividades de campo conectado ao pipeline comercial.', '/landing/assets/pillar-mobile.jpg', 'b360-c-pink', '#FF2D9B', 'FORÇA DE CAMPO', 'Modo:', 'Em campo', 'Mobile & Field Sales', 'Registro de reuniões externas e atividades de campo ligado às contas e oportunidades do pipeline.']),
  adaptivePillar(['11', 'b360-bento-p11', 'Social selling', 'Registro de interações sociais na linha do tempo da conta.', '/landing/assets/pillar-social.jpg', 'b360-c-gold', '#FFC107', 'VENDA SOCIAL', 'Registro:', 'Linha do tempo', 'Social Selling', 'Registro de interações sociais na linha do tempo da conta — módulo concedido por organização.']),
];

// ECOSSISTEMA DE INTEGRAÇÕES OFICIAIS
// biome-ignore format: entradas em uma linha para não repetir a estrutura (duplicação Sonar)
export const ADAPTIVE_INTEGRATIONS = [
  adaptiveIntegration(['Bitrix24', 'Sincronização bidirecional de leads, contatos, negócios e etapas de funil.', '/landing/assets/bitrix24.svg', 'active' as const, 'Conector disponível']),
  adaptiveIntegration(['WhatsApp API', 'Conversas registradas na linha do tempo com controle de opt-out.', '/landing/assets/whatsapp.svg', 'active' as const, 'Conector disponível']),
  adaptiveIntegration(['VoiceHub Telefonia', 'Discador, gravação, transcrição e resumo de chamadas integrados ao funil.', '/landing/assets/voice.svg', 'active' as const, 'Conector disponível']),
  adaptiveIntegration(['Webhooks & REST APIs', 'Disparo e recepção de eventos customizados com autenticação por token.', '/landing/assets/webhooks.svg', 'active' as const, 'Conector disponível']),
  adaptiveIntegration(['HubSpot', 'Conector em homologação para alinhar marketing e pipeline de vendas.', '/landing/assets/hubspot.svg', 'in_dev' as const, 'Em homologação']),
  adaptiveIntegration(['Salesforce', 'Conector em homologação para sincronizar contas e histórico de negociações.', '/landing/assets/salesforce.svg', 'in_dev' as const, 'Em homologação']),
  adaptiveIntegration(['Pipedrive', 'Conector em homologação para gestão visual de etapas e atividades.', '/landing/assets/pipedrive.svg', 'in_dev' as const, 'Em homologação']),
  adaptiveIntegration(['Google Workspace', 'Integração planejada com Google Agenda e e-mails corporativos.', '/landing/assets/google.svg', 'planned' as const, 'Planejado']),
  adaptiveIntegration(['Microsoft 365', 'Integração planejada com Outlook, Teams e calendário corporativo.', '/landing/assets/microsoft.svg', 'planned' as const, 'Planejado']),
  adaptiveIntegration(['Bitrix24', 'Sincronização bidirecional de leads, contatos, negócios e etapas de funil.', '/landing/assets/bitrix24.svg', 'active' as const, '']),
  adaptiveIntegration(['WhatsApp Oficial API', 'Conversas oficiais registradas na linha do tempo com opt-in auditável.', '/landing/assets/whatsapp.svg', 'active' as const, '']),
  adaptiveIntegration(['Webhooks & REST APIs', 'Envio e recepção de eventos entre sistemas, com autenticação.', '/landing/assets/webhooks.svg', 'active' as const, '']),
];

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
          <b>Próxima ação · simulação</b>
          <span>Retomar contato técnico após 4 dias sem resposta na proposta.</span>
        </div>
      );
    case '08':
      return (
        <div className="b360-p-float b360-pf8" aria-hidden="true">
          <b>Conversa registrada · exemplo</b>
          <div className="b360-pf-meta">
            <span>Sentimento simulado</span>
            <strong>94% positivo</strong>
          </div>
          <div className="b360-pf-wave">
            <i style={{ '--h': '8px' } as React.CSSProperties} />
            <i style={{ '--h': '16px' } as React.CSSProperties} />
            <i style={{ '--h': '24px' } as React.CSSProperties} />
            <i style={{ '--h': '12px' } as React.CSSProperties} />
            <i style={{ '--h': '20px' } as React.CSSProperties} />
            <i style={{ '--h': '26px' } as React.CSSProperties} />
            <i style={{ '--h': '14px' } as React.CSSProperties} />
            <i style={{ '--h': '22px' } as React.CSSProperties} />
            <i style={{ '--h': '10px' } as React.CSSProperties} />
            <i style={{ '--h': '18px' } as React.CSSProperties} />
            <i style={{ '--h': '24px' } as React.CSSProperties} />
            <i style={{ '--h': '12px' } as React.CSSProperties} />
          </div>
        </div>
      );
    default:
      return null;
  }
}

// MÓDULOS DO COMMAND CENTER SANDBOX (11 MÓDULOS OFICIAIS DA PLATAFORMA)
// biome-ignore format: entradas em uma linha para não repetir a estrutura (duplicação Sonar)
export const COMMAND_MODULES = [
  commandModule(['Hub Comercial', '▦', 'Pipeline e contas 360°', 'Núcleo operacional: pipeline kanban, gestão de negócios, propostas e cadastro unificado de contas e decisores — a base de dados sobre a qual todos os outros módulos operam.']),
  commandModule(['Inteligência de Mercado', '◎', 'Prospecção e enriquecimento', 'Enriquecimento de contas a partir de dados cadastrais da empresa e sinais comerciais registrados na plataforma, com dossiê 360° antes da abordagem.']),
  commandModule(['Orquestração de Vendas', '⌘', 'Cadências e execução', 'Cadências com opt-out e rate limit, plano diário priorizado, mesa de tratamento e ferramental de execução com playbooks e roteiros.']),
  commandModule(['Performance Comercial', '✦', 'Analytics & metas', 'Acompanhamento de conversão, velocidade do funil, metas e produtividade da equipe nos relatórios da plataforma.']),
  commandModule(['Previsibilidade Comercial', '◔', 'Forecast e metas', 'Previsibilidade a partir do pipeline ponderado e das metas comerciais registradas na plataforma.']),
  commandModule(['Inteligência Artificial', '✧', 'Copiloto comercial', 'Copiloto contextual conectado aos dados da organização, com diagnóstico de entraves, recomendações acionáveis e aprovação humana para ações de alto impacto.']),
  commandModule(['Automação & Conectividade', '⇄', 'Regras & conectores', 'Motor de regras com dry-run, versionamento e idempotência; scanners de leads frios e deals estagnados; roteamento de leads; e conectores disponíveis hoje, incluindo Bitrix24.']),
  commandModule(['Engajamento Comercial', '◈', 'WhatsApp & interações', 'Conversas de WhatsApp registradas na linha do tempo, mesa de tratamento e histórico unificado de contatos e contas.']),
  commandModule(['Administração e Operações', '⚙', 'Fundação da plataforma', 'Camada de administração: settings globais, gestão de equipe e papéis, controle de acesso a módulos, feature flags, catálogo por organização, relatórios de bug, consumo de IA e notificações.']),
  commandModule(['Mobile & Field Sales', '▣', 'Vendas em campo', 'Registro de reuniões externas e atividades de campo ligado às contas e oportunidades do pipeline.']),
  commandModule(['Social Selling', '✺', 'Venda via redes sociais', 'Registro de interações sociais na linha do tempo da conta, concedido por módulo à organização.']),
];

export function BH360LogoMark({ size = 40, decorative = false }: { size?: number; decorative?: boolean }) {
  return (
    <span style={{ width: size, height: size }} className="inline-block relative shrink-0">
      <BirthHubLogo
        variant="icon"
        title={decorative ? undefined : 'Birth Hub 360°'}
        className="w-full h-full"
        animated={true}
      />
    </span>
  );
}
