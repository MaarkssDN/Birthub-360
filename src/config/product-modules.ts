export interface ProductModule {
  key: string;
  label: string;
  description: string;
  iconName: string;
  colorTheme: string;
  alwaysActive?: boolean;
  status?: 'active' | 'coming_soon';
  planTier?: string;
}

export const PRODUCT_MODULES: ProductModule[] = [
  {
    key: 'crm-comercial',
    label: 'CRM Comercial',
    description: 'Gestão de leads, pipeline e funil de vendas.',
    iconName: 'LayoutTemplate',
    colorTheme: 'bg-blue-100 text-blue-600',
    alwaysActive: true,
    status: 'active',
  },
  {
    key: 'prospeccao-ldr',
    label: 'Prospecção LDR',
    description: 'Prospecção ativa, lead scoring e inteligência de mercado.',
    iconName: 'Search',
    colorTheme: 'bg-green-100 text-green-600',
    status: 'active',
  },
  {
    key: 'cadencias-outbound',
    label: 'Cadências Outbound',
    description: 'Sequências multicanal com auto-stop e supressão de opt-out.',
    iconName: 'Mic',
    colorTheme: 'bg-purple-100 text-purple-600',
    status: 'active',
  },
  {
    key: 'orquestracao-vendas',
    label: 'Orquestração de Vendas',
    description: 'Jornadas, playbooks, roteiros e matrizes de vendas.',
    iconName: 'Radar',
    colorTheme: 'bg-orange-100 text-orange-600',
    status: 'active',
  },
  {
    key: 'propostas-contratos',
    label: 'Propostas e Contratos',
    description: 'Criação de propostas, contratos e assinatura digital.',
    iconName: 'FileText',
    colorTheme: 'bg-indigo-100 text-indigo-600',
    status: 'active',
  },
  {
    key: 'agenda-reunioes',
    label: 'Agenda e Reuniões',
    description: 'Calendário, tarefas e booking público com Google Meet.',
    iconName: 'Calendar',
    colorTheme: 'bg-cyan-100 text-cyan-600',
    status: 'active',
  },
  {
    key: 'inbox-atendimento',
    label: 'Inbox de Atendimento',
    description: 'Mesa de tratamento unificada e fila omnichannel.',
    iconName: 'Inbox',
    colorTheme: 'bg-pink-100 text-pink-600',
    status: 'active',
  },
  {
    key: 'social-selling',
    label: 'Social Selling',
    description: 'Prospecção ativa e vendas sociais.',
    iconName: 'Globe',
    colorTheme: 'bg-green-100 text-green-600',
    status: 'active',
  },
  {
    key: 'mobile-field',
    label: 'Mobile & Field',
    description: 'App mobile offline-first e FieldMeetingRecorder.',
    iconName: 'Smartphone',
    colorTheme: 'bg-gray-100 text-gray-600',
    status: 'coming_soon',
  },
  {
    key: 'ia-copiloto',
    label: 'IA Copiloto',
    description: 'Copiloto contextual, elite-agent e pending-actions (HITL).',
    iconName: 'Cpu',
    colorTheme: 'bg-purple-100 text-purple-600',
    status: 'active',
  },
  {
    key: 'enxame-agentes',
    label: 'Enxame de Agentes',
    description: 'AgentBus, Supervisor e agentes comerciais operacionais.',
    iconName: 'Bot',
    colorTheme: 'bg-blue-100 text-blue-600',
    status: 'active',
  },
  {
    key: 'criador-agentes',
    label: 'Criador de Agentes',
    description: 'SuperagentCreator, evals, guardrails e AgentQualityPanel.',
    iconName: 'Wrench',
    colorTheme: 'bg-teal-100 text-teal-600',
    status: 'active',
  },
  {
    key: 'base-conhecimento',
    label: 'Base de Conhecimento',
    description: 'RAG pgvector, ingestão e busca híbrida semântica.',
    iconName: 'BookOpen',
    colorTheme: 'bg-amber-100 text-amber-600',
    status: 'active',
  },
  {
    key: 'automacoes',
    label: 'Automações',
    description: 'Motor de regras, workflows e triggers com outbox.',
    iconName: 'Zap',
    colorTheme: 'bg-yellow-100 text-yellow-600',
    status: 'active',
  },
  {
    key: 'ecossistema-conectores',
    label: 'Ecossistema de Conectores',
    description: '21 providers, Bitrix24, WhatsApp, e-mail e calendários.',
    iconName: 'Plug',
    colorTheme: 'bg-sky-100 text-sky-600',
    status: 'active',
  },
  {
    key: 'api-webhooks',
    label: 'API e Webhooks',
    description: 'API keys, webhooks de saída HMAC e dev portal.',
    iconName: 'Code',
    colorTheme: 'bg-violet-100 text-violet-600',
    status: 'active',
  },
  {
    key: 'analytics-bi',
    label: 'Analytics & BI',
    description: 'Relatórios executivos, Win/Loss, War Room e gamificação.',
    iconName: 'BarChart3',
    colorTheme: 'bg-emerald-100 text-emerald-600',
    status: 'active',
  },
  {
    key: 'forecast-metas',
    label: 'Forecast e Metas',
    description: 'Forecast calibrado, pipeline ponderado e health score.',
    iconName: 'Target',
    colorTheme: 'bg-rose-100 text-rose-600',
    status: 'active',
  },
  {
    key: 'hub-inteligencia',
    label: 'Hub de Inteligência',
    description: 'Revenue Command Center executivo e análise de dados com IA.',
    iconName: 'Cpu',
    colorTheme: 'bg-purple-100 text-purple-600',
    status: 'active',
  },
  {
    key: 'voz-telefonia',
    label: 'Voz e Telefonia',
    description: 'VoiceHub, discador, gravação e STT (em breve).',
    iconName: 'Mic',
    colorTheme: 'bg-gray-100 text-gray-600',
    status: 'coming_soon',
  },
  {
    key: 'lgpd-compliance',
    label: 'LGPD e Compliance',
    description: 'Direitos do titular, anonimização e trilha de auditoria.',
    iconName: 'Shield',
    colorTheme: 'bg-slate-100 text-slate-600',
    status: 'active',
  },
];

export type ProductModuleKey = string;
