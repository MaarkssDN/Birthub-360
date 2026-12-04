/**
 * Catálogo comercial oficial de módulos (SKUs) da plataforma — 21 módulos.
 * Fonte canônica de entitlement por organização (ver PRODUCT_CATALOG_V1.md e
 * src/features/organization-modules). É camada distinta da taxonomia de UX dos
 * 11 pilares (moduleRegistry.ts / Documento Mestre V4): um SKU comercial pode
 * abranger várias telas/pilares, e um pilar pode conter vários SKUs.
 *
 * Regras (decisões do usuário de 29/11/2026 — ADENDO 36):
 * - Somente entitlement: NÃO há preço, plano ou motor de cobrança aqui.
 *   `planTier` permanece opcional e vazio por decisão.
 * - `status: 'coming_soon'` = módulo "em breve": listado no catálogo e no
 *   /setup, mas não ativável (sem rota ativa). Hoje: mobile-field e
 *   voz-telefonia, até reabrir o gate 17→12.
 * - `alwaysActive` = módulo obrigatório da organização (hoje só crm-comercial).
 */

export type ProductModuleStatus = 'active' | 'coming_soon';

export interface ProductModule {
  key: string;
  label: string;
  description: string;
  iconName: string;
  colorTheme: string;
  alwaysActive?: boolean;
  /** Default 'active'. 'coming_soon' = em breve, não ativável, sem rota ativa. */
  status?: ProductModuleStatus;
}

export const PRODUCT_MODULES: ProductModule[] = [
  // ── Camada comercial (9) ────────────────────────────────────────────────
  {
    key: 'crm-comercial',
    label: 'CRM Comercial',
    description: 'Gestão de leads, contatos, empresas e funil de vendas.',
    iconName: 'LayoutTemplate',
    colorTheme: 'bg-blue-100 text-blue-600',
    alwaysActive: true,
    status: 'active',
  },
  {
    key: 'prospeccao-ldr',
    label: 'Prospecção & LDR',
    description: 'Prospecção multi-fonte, dossiê 360° e lead scoring ICP.',
    iconName: 'Radar',
    colorTheme: 'bg-cyan-100 text-cyan-600',
    status: 'active',
  },
  {
    key: 'cadencias-outbound',
    label: 'Cadências Outbound',
    description: 'Sequências multicanal com auto-stop e supressão de opt-out.',
    iconName: 'Send',
    colorTheme: 'bg-indigo-100 text-indigo-600',
    status: 'active',
  },
  {
    key: 'orquestracao-vendas',
    label: 'Orquestração de Vendas',
    description: 'Jornadas, playbooks, roteiros e matrizes de qualificação.',
    iconName: 'Workflow',
    colorTheme: 'bg-violet-100 text-violet-600',
    status: 'active',
  },
  {
    key: 'propostas-contratos',
    label: 'Propostas & Contratos',
    description: 'Propostas, contratos e assinatura digital.',
    iconName: 'FileSignature',
    colorTheme: 'bg-emerald-100 text-emerald-600',
    status: 'active',
  },
  {
    key: 'agenda-reunioes',
    label: 'Agenda & Reuniões',
    description: 'Calendário, booking público e integração com Google Meet.',
    iconName: 'Calendar',
    colorTheme: 'bg-sky-100 text-sky-600',
    status: 'active',
  },
  {
    key: 'inbox-atendimento',
    label: 'Inbox & Atendimento',
    description: 'Mesa de tratamento e fila omnichannel de atendimento.',
    iconName: 'Inbox',
    colorTheme: 'bg-amber-100 text-amber-600',
    status: 'active',
  },
  {
    key: 'social-selling',
    label: 'Social Selling',
    description: 'Prospecção ativa e vendas em redes sociais.',
    iconName: 'Globe',
    colorTheme: 'bg-green-100 text-green-600',
    status: 'active',
  },
  {
    key: 'mobile-field',
    label: 'Mobile Field',
    description: 'App de campo offline-first com gravação de reuniões (em breve).',
    iconName: 'Smartphone',
    colorTheme: 'bg-slate-100 text-slate-600',
    status: 'coming_soon',
  },
  // ── Camada de inteligência (7) ──────────────────────────────────────────
  {
    key: 'ia-copiloto',
    label: 'IA Copiloto',
    description: 'Copiloto contextual, elite-agent, NBA e pending-actions (HITL).',
    iconName: 'Sparkles',
    colorTheme: 'bg-fuchsia-100 text-fuchsia-600',
    status: 'active',
  },
  {
    key: 'enxame-agentes',
    label: 'Enxame de Agentes',
    description: 'AgentBus, Supervisor e agentes operacionais com observabilidade.',
    iconName: 'Network',
    colorTheme: 'bg-purple-100 text-purple-600',
    status: 'active',
  },
  {
    key: 'criador-agentes',
    label: 'Criador de Agentes',
    description: 'SuperagentCreator, evals e guardrails de qualidade de agentes.',
    iconName: 'Bot',
    colorTheme: 'bg-teal-100 text-teal-600',
    status: 'active',
  },
  {
    key: 'base-conhecimento',
    label: 'Base de Conhecimento',
    description: 'RAG pgvector com ingestão, embeddings e busca híbrida.',
    iconName: 'BookOpen',
    colorTheme: 'bg-orange-100 text-orange-600',
    status: 'active',
  },
  {
    key: 'automacoes',
    label: 'Automações',
    description: 'Motor de regras, workflows e triggers com dry-run.',
    iconName: 'Zap',
    colorTheme: 'bg-yellow-100 text-yellow-700',
    status: 'active',
  },
  {
    key: 'ecossistema-conectores',
    label: 'Ecossistema de Conectores',
    description: 'Providers de integrações com credenciais cifradas e sync.',
    iconName: 'Plug',
    colorTheme: 'bg-rose-100 text-rose-600',
    status: 'active',
  },
  {
    key: 'api-webhooks',
    label: 'API & Webhooks',
    description: 'API keys, webhooks de saída com assinatura HMAC e dev portal.',
    iconName: 'Webhook',
    colorTheme: 'bg-lime-100 text-lime-700',
    status: 'active',
  },
  // ── Camada de gestão e conformidade (5) ─────────────────────────────────
  {
    key: 'analytics-bi',
    label: 'Analytics & BI',
    description: 'Relatórios executivos, Win/Loss autopsy, War Room e gamificação.',
    iconName: 'BarChart3',
    colorTheme: 'bg-sky-100 text-sky-700',
    status: 'active',
  },
  {
    key: 'forecast-metas',
    label: 'Forecast & Metas',
    description: 'Forecast calibrado, pipeline ponderado, metas e health score.',
    iconName: 'Target',
    colorTheme: 'bg-green-100 text-green-700',
    status: 'active',
  },
  {
    key: 'hub-inteligencia',
    label: 'Hub de Inteligência',
    description: 'Revenue Command Center e inteligência executiva.',
    iconName: 'Cpu',
    colorTheme: 'bg-purple-100 text-purple-600',
    status: 'active',
  },
  {
    key: 'voz-telefonia',
    label: 'Voz & Telefonia',
    description: 'VoiceHub, discador, gravação e STT (em breve).',
    iconName: 'Phone',
    colorTheme: 'bg-red-100 text-red-600',
    status: 'coming_soon',
  },
  {
    key: 'lgpd-compliance',
    label: 'LGPD & Compliance',
    description: 'Direitos do titular, anonimização e trilha de auditoria.',
    iconName: 'ShieldCheck',
    colorTheme: 'bg-slate-100 text-slate-700',
    status: 'active',
  },
];

export type ProductModuleKey = string;
