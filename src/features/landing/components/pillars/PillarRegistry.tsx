import {
  BarChart3,
  Bot,
  Database,
  Layers,
  type LucideIcon,
  Network,
  PhoneCall,
  Settings,
  Share2,
  Smartphone,
  TrendingUp,
  Workflow,
} from 'lucide-react';
import type React from 'react';
import {
  HubComercialViewer,
  MercadoViewer,
  OrquestracaoViewer,
  VisualizerAdminOps,
  VisualizerAutomacao,
  VisualizerEngajamento,
  VisualizerFieldSales,
  VisualizerHubComercial,
  VisualizerIaCopilot,
  VisualizerMercado,
  VisualizerOrquestracao,
  VisualizerPerformance,
  VisualizerPrevisibilidade,
  VisualizerSocialSelling,
} from './viewers/index.js';

export {
  HubComercialViewer,
  MercadoViewer,
  OrquestracaoViewer,
  VisualizerAdminOps,
  VisualizerAutomacao,
  VisualizerEngajamento,
  VisualizerFieldSales,
  VisualizerHubComercial,
  VisualizerIaCopilot,
  VisualizerMercado,
  VisualizerOrquestracao,
  VisualizerPerformance,
  VisualizerPrevisibilidade,
  VisualizerSocialSelling,
};

export type PillarThemeColor = 'cyan' | 'pink' | 'gold' | 'iris';
export type PillarId = '01' | '02' | '03' | '04' | '05' | '06' | '07' | '08' | '09' | '10' | '11';
export type PillarAvailability = 'Operacional' | 'Disponível no CRM' | 'Conector API Ativo';

export interface PillarCapability {
  title: string;
  desc: string;
}

export interface PillarBenefit {
  value: string;
  label: string;
  trend?: string;
  context?: string;
}

export interface PillarData {
  id: PillarId;
  num: string;
  badge: string;
  title: string;
  modalTitle: string;
  tagline: string;
  commercialDescription: string;
  detailedDesc: string;
  themeColor: PillarThemeColor;
  icon: LucideIcon;
  route: string;
  ctaText: string;
  availability: PillarAvailability;
  capabilities: PillarCapability[];
  metrics: PillarBenefit[];
  renderVisualizer: (theme?: 'dark' | 'light') => React.ReactNode;
}

// ============================================================================
// 1. COMPONENTES DE VISUALIZAÇÃO CONTEXTUAL (SIMULAÇÃO OPERACIONAL BASEADA EM DADOS)
// ============================================================================

/** 01 — Hub Comercial: extraído para ./viewers/HubComercialViewer.tsx */
/** 02 — Inteligência de Mercado: extraído para ./viewers/MercadoViewer.tsx */
/** 03 — Orquestração de Vendas: extraído para ./viewers/OrquestracaoViewer.tsx */
/** 04 — Performance Comercial: extraído para ./viewers/PerformanceViewer.tsx */
/** 05 — Previsibilidade Comercial: extraído para ./viewers/PrevisibilidadeViewer.tsx */
/** 06 — Inteligência Artificial: extraído para ./viewers/IaCopilotViewer.tsx */
/** 07 — Automação e Conectividade: extraído para ./viewers/AutomacaoViewer.tsx */
/** 08 — Engajamento Comercial: extraído para ./viewers/EngajamentoViewer.tsx */

// ============================================================================
// 2. REGISTRO TIPADO DOS PILARES COMERCIAIS (PILLAR_REGISTRY)
// ============================================================================

/** 09 — Admin & Operations: extraído para ./viewers/AdminOpsViewer.tsx */
/** 10 — Mobile & Field Sales: extraído para ./viewers/FieldSalesViewer.tsx */
/** 11 — Social Selling: extraído para ./viewers/SocialSellingViewer.tsx */

// Capacidades e métricas seguem o mesmo formato em todos os pilares — os construtores
// abaixo mantêm o shape exportado (PillarCapability/PillarBenefit) sem repetir a
// estrutura de objeto em cada entrada.
function pillarCapability(title: string, desc: string): PillarCapability {
  return { title, desc };
}

function pillarMetric(value: string, label: string, trend: string): PillarBenefit {
  return { value, label, trend, context: 'Simulação' };
}

// Nos pilares 01–08 a descrição comercial e a detalhada são o mesmo texto — declarada uma
// única vez por pilar para não duplicar a copy dentro do registry.
const HUB_DESC =
  'Elimine a fragmentação entre planilhas e sistemas isolados. O Hub Comercial consolida o histórico completo de negociações, decisores envolvidos, estágios de evolução e valores ponderados em uma esteira única e transparente.';
const MERCADO_DESC =
  'Mapeie e qualifique o mercado endereçável (TAM) com precisão cirúrgica. Identifique empresas ativas no Brasil por CNAE, receita presumida, quadro societário (QSA) e descubra o contato corporativo direto de quem realmente decide.';
const ORQUESTRACAO_DESC =
  'Acabe com o improviso nas abordagens. A plataforma orquestra sequências combinadas de e-mail, telefone, WhatsApp e redes profissionais, indicando ao vendedor o passo mais efetivo a cada momento da jornada.';
const PERFORMANCE_DESC =
  'Transforme intuição em indicadores matemáticos. Analise a taxa real de passagem entre estágios, meça os dias de permanência em cada fase e acompanhe metas individuais e coletivas em painéis de alta resolução.';
const PREVISIBILIDADE_DESC =
  'Projeções financeiras confiáveis para tomadas de decisão da diretoria. O motor estatístico do Birth Hub 360 calcula o forecast ponderando taxas históricas de ganho/perda, maturidade do lead e sinais de engajamento.';
const IA_DESC =
  'Uma IA comercial nativa que compreende o contexto único da sua organização. O Copiloto analisa conversas, detecta entraves ocultos, recomenda respostas para objeções difíceis e apoia a preparação para reuniões decisivas.';
const AUTOMACAO_DESC =
  'Operação comercial sem silos. Conecte o Birth Hub 360 aos conectores em produção (Bitrix24, WhatsApp Official API, VoiceHub e Webhooks/REST APIs) por APIs abertas, com HubSpot, Salesforce e Pipedrive em homologação.';
const ENGAJAMENTO_DESC =
  'Comunicação direta da tela do CRM sem dispositivos externos. Realize chamadas em nuvem via VoiceHub, obtenha transcrição automática com extração de sentimentos e unifique mensagens oficiais do WhatsApp em uma timeline única.';

export const PILLARS_EDITORIAL_DATA: Record<string, PillarData> = {
  '01': {
    id: '01',
    num: '01',
    badge: 'PIPELINE 360° & CONTAS UNIFICADAS',
    title: 'Hub Comercial',
    modalTitle: '01. Hub Comercial',
    tagline: 'Centralize contas, pipeline e oportunidades em uma visão 360° de cada negociação.',
    commercialDescription: HUB_DESC,
    detailedDesc: HUB_DESC,
    themeColor: 'cyan',
    icon: Layers,
    route: '/app/crm',
    ctaText: 'Acessar Pipeline no CRM',
    availability: 'Disponível no CRM',
    capabilities: [
      pillarCapability(
        'Kanban & Grid Multidimensional',
        'Visualização dinâmica de deals por valor, probabilidade de fechamento e urgência de ação.',
      ),
      pillarCapability(
        'Visão 360° de Contas & Decisores',
        'Mapeamento de organogramas, múltiplos contatos e histórico de interações por empresa.',
      ),
      pillarCapability(
        'Timeline Auditável de Negociação',
        'Registro cronológico inviolável de atividades, notas, propostas enviadas e status de aceite.',
      ),
      pillarCapability(
        'Governança & RLS Multi-Tenant',
        'Isolamento estrito de dados por organização e controle granular de papéis operacionais (RBAC).',
      ),
    ],
    metrics: [
      pillarMetric('+42%', 'Velocidade de Negociação', 'Ciclo médio reduzido'),
      pillarMetric('Zero', 'Deals Esquecidos', 'Rastreabilidade total'),
      pillarMetric('< 3 cliques', 'Auditoria de Contas', 'Navegação instantânea'),
    ],
    renderVisualizer: (theme) => <VisualizerHubComercial theme={theme} />,
  },

  '02': {
    id: '02',
    num: '02',
    badge: 'PROSPECÇÃO B2B & SINAIS DE COMPRA',
    title: 'Inteligência de Mercado',
    modalTitle: '02. Inteligência de Mercado',
    tagline:
      'Enriqueça dados B2B, identifique sinais de compra e qualifique decisores com precisão.',
    commercialDescription: MERCADO_DESC,
    detailedDesc: MERCADO_DESC,
    themeColor: 'pink',
    icon: Database,
    route: '/app/market-intelligence',
    ctaText: 'Explorar Inteligência de Mercado',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Consulta em Massa de Empresas B2B',
        'Acesso instantâneo a dados cadastrais, porte, regime tributário e saúde financeira de CNPJs.',
      ),
      pillarCapability(
        'Mapa de Sócios & Decisores (QSA)',
        'Identificação de diretores, sócios-administradores e canais diretos de contato corporativo.',
      ),
      pillarCapability(
        'Score Preditivo de ICP',
        'Algoritmo que classifica a aderência de cada empresa ao Perfil de Cliente Ideal da sua operação.',
      ),
      pillarCapability(
        'Conformidade Rigorosa com LGPD',
        'Tratamento de dados com rastreabilidade, base legal declarada e privacidade por design.',
      ),
    ],
    metrics: [
      pillarMetric('3x mais', 'Precisão na Qualificação', 'Filtro por ICP'),
      pillarMetric('-70%', 'Tempo de Pesquisa Cadastral', 'Automação CNPJ'),
      pillarMetric('100%', 'Conformidade LGPD', 'Base legal auditada'),
    ],
    renderVisualizer: (theme) => <VisualizerMercado theme={theme} />,
  },

  '03': {
    id: '03',
    num: '03',
    badge: 'CADÊNCIA MULTICANAL & NEXT BEST ACTION',
    title: 'Orquestração de Vendas',
    modalTitle: '03. Orquestração de Vendas',
    tagline: 'Coordene cadências multicanal, passagem de bastão e a próxima ação de vendas.',
    commercialDescription: ORQUESTRACAO_DESC,
    detailedDesc: ORQUESTRACAO_DESC,
    themeColor: 'gold',
    icon: Workflow,
    route: '/app/cadence',
    ctaText: 'Ver Cadências de Vendas',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Cadências Omnichannel Automatizadas',
        'Sequenciamento inteligente de toques por múltiplos canais com intervalos calculados.',
      ),
      pillarCapability(
        'Next Best Action (NBA) Preditivo',
        'Sugestão dinâmica da melhor abordagem baseada na resposta e estágio do lead.',
      ),
      pillarCapability(
        'Passagem de Bastão SDR → Closer',
        'Transição estruturada com checklist obrigatório de qualificação e agendamento automático.',
      ),
      pillarCapability(
        'Fila Diária Priorizada (Daily Plan)',
        'Rotina diária organizada por impacto financeiro e risco de esfriamento do contato.',
      ),
    ],
    metrics: [
      pillarMetric('+65%', 'Disciplina de Follow-ups', 'Régua automatizada'),
      pillarMetric('4 dias', 'Ciclo de Qualificação', 'Transição ágil'),
      pillarMetric('100%', 'Leads no SLA', 'Sem gargalos ocultos'),
    ],
    renderVisualizer: (theme) => <VisualizerOrquestracao theme={theme} />,
  },

  '04': {
    id: '04',
    num: '04',
    badge: 'TELEMETRIA DO FUNIL & VELOCIDADE',
    title: 'Performance Comercial',
    modalTitle: '04. Performance Comercial',
    tagline: 'Acompanhe conversão, velocidade do funil, metas e produtividade da equipe.',
    commercialDescription: PERFORMANCE_DESC,
    detailedDesc: PERFORMANCE_DESC,
    themeColor: 'iris',
    icon: BarChart3,
    route: '/app/analytics',
    ctaText: 'Abrir Painel de Analytics',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Métricas de Conversão por Etapa',
        'Taxas percentuais de conversão detalhadas por origem, vendedor e segmento de mercado.',
      ),
      pillarCapability(
        'Velocidade do Ciclo de Venda (Velocity)',
        'Tempo médio de permanência por estágio com alertas automáticos de deals estagnados.',
      ),
      pillarCapability(
        'Gestão Dinâmica de Metas Operacionais',
        'Acompanhamento de atingimento de metas com projeção de fechamento baseada nos dados atualizados.',
      ),
      pillarCapability(
        'Relatórios de Produtividade do Time',
        'Volume de ligações, reuniões agendadas e propostas emitidas por integrante.',
      ),
    ],
    metrics: [
      pillarMetric('+28%', 'Eficiência de Conversão', 'Eliminação de atritos'),
      pillarMetric('18 dias', 'Ciclo Médio de Vendas', 'Visibilidade total'),
      pillarMetric('Contínua', 'Apuração de Metas', 'Telemetria contínua'),
    ],
    renderVisualizer: (theme) => <VisualizerPerformance theme={theme} />,
  },

  '05': {
    id: '05',
    num: '05',
    badge: 'PIPELINE PONDERADO & MODELAGEM ESTATÍSTICA',
    title: 'Previsibilidade Comercial',
    modalTitle: '05. Previsibilidade Comercial',
    tagline: 'Modele probabilidades, pipeline ponderado e cenários baseados no histórico real.',
    commercialDescription: PREVISIBILIDADE_DESC,
    detailedDesc: PREVISIBILIDADE_DESC,
    themeColor: 'cyan',
    icon: TrendingUp,
    route: '/app/forecast',
    ctaText: 'Ver Previsão de Receita',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Pipeline Ponderado por Probabilidade',
        'Ponderação estatística por histórico real de conversão em vez de palpites comerciais.',
      ),
      pillarCapability(
        'Cenários de Fechamento (Conservador/Provável/Otimista)',
        'Modelagem de 3 faixas de faturamento para alinhamento orçamentário seguro.',
      ),
      pillarCapability(
        'Detecção Precoce de Deal Slippage',
        'Identificação imediata de negociações que estão postergando a data de fechamento.',
      ),
      pillarCapability(
        'Auditoria Retroativa de Win/Loss',
        'Calibração contínua dos fatores probabilísticos com base nos motivos reais de perda.',
      ),
    ],
    metrics: [
      pillarMetric('94%', 'Confiabilidade Estatística', 'Modelo calibrado'),
      pillarMetric('45 dias', 'Antecipação de Desvios', 'Correção de rota'),
      pillarMetric('3 Faixas', 'Cenários Modelados', 'Orçamento seguro'),
    ],
    renderVisualizer: (theme) => <VisualizerPrevisibilidade theme={theme} />,
  },

  '06': {
    id: '06',
    num: '06',
    badge: 'COPILOTO DE IA CONTEXTUAL & DIAGNÓSTICO',
    title: 'Inteligência Artificial',
    modalTitle: '06. Inteligência Artificial',
    tagline: 'Um copiloto conectado aos dados da empresa e ao contexto das negociações.',
    commercialDescription: IA_DESC,
    detailedDesc: IA_DESC,
    themeColor: 'pink',
    icon: Bot,
    route: '/app/intelligence',
    ctaText: 'Acessar Hub de Inteligência',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Diagnóstico Contextual de Deals',
        'Avaliação do risco de perda e sugestão de argumentos táticos corretivos.',
      ),
      pillarCapability(
        'Matriz Inteligente de Objeções',
        'Banco vivo de respostas para objeções de preço, concorrência e autoridade decisória.',
      ),
      pillarCapability(
        'Simulação & Roleplay de Negociação',
        'Treinamento contínuo de vendedores com IA simulando perfis reais de compradores.',
      ),
      pillarCapability(
        'Resumos Automáticos de Interações',
        'Síntese imediata dos pontos críticos acordados em chamadas e reuniões gravadas.',
      ),
    ],
    metrics: [
      pillarMetric('2h / dia', 'Otimização Operacional', 'Menos burocracia'),
      pillarMetric('+35%', 'Superação de Objeções', 'Argumentos táticos'),
      pillarMetric('-50%', 'Rampa de Novos Vendedores', 'Treinamento contínuo'),
    ],
    renderVisualizer: (theme) => <VisualizerIaCopilot theme={theme} />,
  },

  '07': {
    id: '07',
    num: '07',
    badge: 'ECOSSISTEMA DE APIS & CONECTIVIDADE MULTI-CRM',
    title: 'Automação & Conectividade Multi-CRM',
    modalTitle: '07. Automação & Conectividade Multi-CRM',
    tagline: 'Sincronize CRMs, acione gatilhos e integre ferramentas por APIs e webhooks.',
    commercialDescription: AUTOMACAO_DESC,
    detailedDesc: AUTOMACAO_DESC,
    themeColor: 'gold',
    icon: Network,
    route: '/app/automations',
    ctaText: 'Ver Central de Automações',
    availability: 'Conector API Ativo',
    capabilities: [
      pillarCapability(
        'Sincronização Bidirecional por API/Webhook',
        'Espelhamento de leads, empresas, contatos e etapas nos conectores em produção; HubSpot, Salesforce e Pipedrive seguem em homologação.',
      ),
      pillarCapability(
        'Webhooks Customizados com Retry Exponencial',
        'Garantia de integridade e reenvio automático em caso de instabilidade de terceiros.',
      ),
      pillarCapability(
        'Gatilhos Automáticos Multi-Sistema',
        'Disparo de ações imediatas mediante eventos de mudança de status ou aceite de proposta.',
      ),
      pillarCapability(
        'Observabilidade & Logs Técnicos Auditáveis',
        'Painel completo de telemetria de requisições, latência e status de conectores.',
      ),
    ],
    metrics: [
      pillarMetric('99.98%', 'Sucesso de Sincronização', 'Fila idempotente'),
      pillarMetric('Zero', 'Perda de Eventos', 'Retry automático'),
      pillarMetric('< 120ms', 'Latência do Event Bus', 'Entrega imediata'),
    ],
    renderVisualizer: (theme) => <VisualizerAutomacao theme={theme} />,
  },

  '08': {
    id: '08',
    num: '08',
    badge: 'TELEFONIA EM NUVEM & VOZ COM IA',
    title: 'Engajamento Comercial',
    modalTitle: '08. Engajamento Comercial',
    tagline: 'Reúna telefonia, interações e histórico de contatos em uma comunicação integrada.',
    commercialDescription: ENGAJAMENTO_DESC,
    detailedDesc: ENGAJAMENTO_DESC,
    themeColor: 'iris',
    icon: PhoneCall,
    route: '/app/voice-hub',
    ctaText: 'Conhecer o VoiceHub',
    availability: 'Operacional',
    capabilities: [
      pillarCapability(
        'Discador em Nuvem WebRTC (VoiceHub)',
        'Ligação com 1 clique direto da plataforma ou aplicativo móvel com discagem inteligente.',
      ),
      pillarCapability(
        'Gravação & Transcrição Automática com IA',
        'Conversão imediata de áudio em texto com identificação de interlocutores e sentimento.',
      ),
      pillarCapability(
        'WhatsApp Business API Oficial Integrada',
        'Troca de mensagens centralizada e atrelada diretamente ao cadastro do lead ou negócio.',
      ),
      pillarCapability(
        'Timeline Unificada Omnichannel',
        'Visão histórica consolidada de todas as chamadas, mensagens e e-mails trocados.',
      ),
    ],
    metrics: [
      pillarMetric('+50%', 'Produtividade de Ligações', 'Discador com 1 clique'),
      pillarMetric('100%', 'Auditoria de Interações', 'Gravações vinculadas'),
      pillarMetric('Instantâneo', 'Resumo com IA', 'Transcrição ponta a ponta'),
    ],
    renderVisualizer: (theme) => <VisualizerEngajamento theme={theme} />,
  },

  '09': {
    id: '09',
    num: '09',
    badge: 'GOVERNANÇA & FUNDAÇÃO OPERACIONAL',
    title: 'Admin & Operations',
    modalTitle: '09. Admin & Operations',
    tagline:
      'Camada de administração da plataforma: settings, equipe, acesso por módulo e telemetria.',
    commercialDescription:
      'A fundação operacional que sustenta todos os módulos comerciais: configurações globais, gestão de equipe e papéis, controle de acesso granular por módulo, feature flags e observabilidade de consumo. Não é um módulo comercial — é o que torna a operação auditável e escalável.',
    detailedDesc:
      'A fundação operacional que sustenta todos os módulos comerciais: configurações globais, gestão de equipe e papéis (RBAC), controle de acesso granular por módulo, feature flags com rollout controlado, catálogo de módulos por organização e relatórios de bug, consumo de IA e notificações.',
    themeColor: 'cyan',
    icon: Settings,
    route: '/app/settings',
    ctaText: 'Abrir Administração',
    availability: 'Disponível no CRM',
    capabilities: [
      pillarCapability(
        'Settings Globais & Feature Flags',
        'Configurações da organização com rollout controlado de funcionalidades por tenant.',
      ),
      pillarCapability(
        'Equipe, Papéis & Module Access',
        'Gestão de usuários com RBAC e concessão granular de acesso aos 11 módulos.',
      ),
      pillarCapability(
        'Telemetria de Consumo & IA',
        'Monitoramento de uso da plataforma, consumo de tokens de IA e relatórios de bug integrados.',
      ),
      pillarCapability(
        'Resiliência & Failover',
        'Painéis de resiliência operacional e failover para continuidade da receita.',
      ),
    ],
    metrics: [
      pillarMetric('11 módulos', 'Catálogo por organização', 'Concessão granular'),
      pillarMetric('RBAC', 'Controle de papéis', 'Mínimo privilégio'),
      pillarMetric('100%', 'Auditoria de acessos', 'Logs imutáveis'),
    ],
    renderVisualizer: (theme) => <VisualizerAdminOps theme={theme} />,
  },

  '10': {
    id: '10',
    num: '10',
    badge: 'FORÇA DE CAMPO & APP ANDROID',
    title: 'Mobile & Field Sales',
    modalTitle: '10. Mobile & Field Sales',
    tagline:
      'Vendas em campo com gravação de reuniões, sincronização offline e IA edge no app Android.',
    commercialDescription:
      'O vendedor não para quando sai do escritório. O FieldMeetingRecorder registra reuniões externas com áudio e IA edge, sincroniza offline e devolve os insights ao pipeline — tudo pelo app Android dedicado construído com Capacitor.',
    detailedDesc:
      'O vendedor não para quando sai do escritório. O FieldMeetingRecorder registra reuniões externas com gravação de áudio, transcrição por IA edge e sincronização offline; o app Android via Capacitor mantém a mesma plataforma na palma da mão, com os mesmos dados e governança do desktop.',
    themeColor: 'pink',
    icon: Smartphone,
    route: '/app',
    ctaText: 'Conhecer o App de Campo',
    availability: 'Disponível no CRM',
    capabilities: [
      pillarCapability(
        'FieldMeetingRecorder',
        'Gravação de reuniões externas com transcrição automática e extração de próximos passos.',
      ),
      pillarCapability(
        'Sincronização Offline-first',
        'Registros capturados em campo sincronizam com o CRM quando a conexão retorna.',
      ),
      pillarCapability(
        'IA Edge no Dispositivo',
        'Processamento local de áudio e texto para reduzir latência e custo de API.',
      ),
      pillarCapability(
        'App Android via Capacitor',
        'Aplicativo nativo com a mesma experiência da plataforma web, incluindo Voice Hub dedicado.',
      ),
    ],
    metrics: [
      pillarMetric('100%', 'Reuniões registradas', 'Sem retrabalho de anotações'),
      pillarMetric('Offline', 'Operação sem sinal', 'Fila de sincronização'),
      pillarMetric('Edge AI', 'Processamento local', 'Menor latência'),
    ],
    renderVisualizer: (theme) => <VisualizerFieldSales theme={theme} />,
  },

  '11': {
    id: '11',
    num: '11',
    badge: 'VENDA SOCIAL & COPY ASSISTIDO',
    title: 'Social Selling',
    modalTitle: '11. Social Selling',
    tagline:
      'Abordagens personalizadas por canal com copywriting assistido por IA e persistência de interações.',
    commercialDescription:
      'Venda onde o decisor está: LinkedIn, WhatsApp e e-mail. O módulo gera abordagens personalizadas por conta e decisor, com copywriting assistido por IA e persistência de cada interação — concedido por módulo à organização.',
    detailedDesc:
      'Venda onde o decisor está: LinkedIn, WhatsApp e e-mail. O SocialSellingHub combina geração de abordagens personalizadas por conta e decisor, copywriting assistido por IA (shadow copy), abordagem estruturada por canal e persistência de interações para alimentar o pipeline com contexto real.',
    themeColor: 'gold',
    icon: Share2,
    route: '/social-selling',
    ctaText: 'Abrir Social Selling',
    availability: 'Disponível no CRM',
    capabilities: [
      pillarCapability(
        'ApproachGeneratorCard',
        'Geração de abordagens personalizadas por canal usando contexto da conta e do decisor.',
      ),
      pillarCapability(
        'Shadow Copywriting por IA',
        'Rascunhos de mensagens em tom consultivo prontos para revisão e aprovação humana.',
      ),
      pillarCapability(
        'Abordagem Estruturada por Canal',
        'Sequências adaptadas a LinkedIn, WhatsApp e e-mail com cadência própria.',
      ),
      pillarCapability(
        'Persistência de Interações',
        'Cada toque registrado na linha do tempo 360° da conta, alimentando o Hub Comercial.',
      ),
    ],
    metrics: [
      pillarMetric('3+ canais', 'Abordagem multicanal', 'LinkedIn · WhatsApp · E-mail'),
      pillarMetric('IA', 'Copy assistido', 'Aprovação humana'),
      pillarMetric('360°', 'Contexto unificado', 'Interações persistidas'),
    ],
    renderVisualizer: (theme) => <VisualizerSocialSelling theme={theme} />,
  },
};
