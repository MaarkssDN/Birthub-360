import { LayoutDashboard, Share2, Smartphone, ShieldCheck, type LucideIcon } from 'lucide-react';
import { createElement, type ComponentType, type SVGProps } from 'react';
import {
  AIIcon,
  AutomationIcon,
  EngagementIcon,
  ForecastIcon,
  HubIcon,
  IntelligenceIcon,
  OrchestrationIcon,
  PerformanceIcon,
} from '../brand/PillarIcons.js';
import type { NavAccent, TabType } from './tabMeta.js';

/**
 * Registro canônico dos 11 módulos oficiais do Birthub 360° — taxonomia do
 * BIRTHUB360_DOCUMENTO_MESTRE_OFICIAL_V4: 8 Pilares (P01–P08) + 3 Módulos
 * complementares (M09–M11). O "Hub" é o centro neural da plataforma (Command
 * Center + Meu Espaço), não um dos 11 módulos — vive fora da numeração oficial.
 *
 * Cada módulo é um workspace independente: a Sidebar global virou um rail de
 * módulos + painel contextual (`Sidebar.tsx`), e os destinos internos de cada
 * módulo são `items` aqui — nunca estado local sem rota (toda tela continua
 * deep-linkável em /app/*).
 */

export type ModuleId =
  | 'hub'
  | 'p01'
  | 'p02'
  | 'p03'
  | 'p04'
  | 'p05'
  | 'p06'
  | 'p07'
  | 'p08'
  | 'm09'
  | 'm10'
  | 'm11';

export type ModuleIcon = ComponentType<
  SVGProps<SVGSVGElement> & { isActive?: boolean; className?: string }
>;

/**
 * Adapta ícones lucide ao contrato `ModuleIcon` (que aceita `isActive` para os
 * PillarIcons animados) sem vazar a prop para o DOM — lucide faz spread de
 * props no <svg> e `isActive` geraria warning de atributo desconhecido.
 */
function asModuleIcon(Icon: LucideIcon): ModuleIcon {
  const Wrapped = ({
    isActive: _isActive,
    className,
    ...rest
  }: SVGProps<SVGSVGElement> & { isActive?: boolean }) =>
    createElement(Icon, { className, ...rest });
  Wrapped.displayName = `ModuleIcon(${Icon.displayName ?? 'lucide'})`;
  return Wrapped;
}

export interface ModuleNavItem {
  /** TabType dono do destino — resolve meta (label/ícone) e activeTab da rota. */
  tab: TabType;
  /** Rótulo exibido; default = TAB_META[tab].label. */
  label?: string;
  /** Sub-rota real sob /app (ex.: `market-intelligence/hub`). Sem path → `/app/<tab>`. */
  path?: string;
  /** Query string anexada à rota (ex.: `view=decisores`). */
  query?: string;
  /** Agrupa itens sob um subtítulo dentro do painel do módulo. */
  section?: string;
  /** Gate de visibilidade equivalente ao da antiga sidebarSections. */
  requires?: 'copilotoIa' | 'commercialIntelligence' | 'mesaTratamento' | 'operations' | 'admin';
}

export interface ProductModule {
  id: ModuleId;
  /** Código oficial do Documento Mestre (P01–P08, M09–M11); Hub não tem código. */
  code: string;
  label: string;
  tagline: string;
  icon: ModuleIcon;
  accent: NavAccent;
  /** Rota de entrada do módulo. `null` = módulo sem workspace web (M10 mobile). */
  home: string | null;
  /** Destino fora de /app (M11 Social Selling é rota top-level com RequireModuleAccess). */
  external?: boolean;
  /** 'mobile' = módulo existe apenas no app Capacitor; rail informa, não navega. */
  availability?: 'web' | 'mobile';
  items: ModuleNavItem[];
  /** TabTypes que ativam o módulo mesmo sem item de nav correspondente (ex.: settings_*). */
  extraTabs?: TabType[];
  /** Prefixos de rota extras que pertencem ao módulo (rotas sem TabType). */
  extraPaths?: string[];
}

export interface ModuleNavPermissions {
  canAccessCommercialIntelligence?: boolean;
  canAccessCopilotoIa?: boolean;
  canAccessMesaTratamento?: boolean;
  canManageOperations?: boolean;
  isAdmin?: boolean;
}

const item = (tab: TabType, label?: string, extra?: Partial<ModuleNavItem>): ModuleNavItem => ({
  tab,
  label,
  ...extra,
});

export const HUB_MODULE: ProductModule = {
  id: 'hub',
  code: 'HUB',
  label: 'Hub Central',
  tagline: 'Command Center e Meu Espaço',
  icon: asModuleIcon(LayoutDashboard),
  accent: 'gold',
  home: '/app',
  items: [
    item('dashboard', 'Portal dos 11 Módulos', { path: 'home' }),
    item('dashboard', 'Cockpit Operacional', { path: 'dashboard' }),
    item('workspace', 'Meu Espaço'),
    item('daily-plan', 'Plano Diário'),
    item('notifications', 'Notificações'),
  ],
};

export const PRODUCT_MODULES: ProductModule[] = [
  {
    id: 'p01',
    code: 'P01',
    label: 'Hub Comercial',
    tagline: 'CRM 360°, negócios e relacionamentos',
    icon: HubIcon,
    accent: 'blue',
    home: '/app/crm',
    extraTabs: ['settings_hub'],
    // MEL-30/Onda 4: settings_* legadas redirecionam para /app/settings/pillars/<slug>;
    // o prefixo mantém o realce do módulo correto na rota canônica do hub.
    extraPaths: ['settings/pillars/hub'],
    items: [
      item('crm', 'Pipeline'),
      item('crm360', 'Gestão de Negócios'),
      item('propostas', 'Propostas'),
      { tab: 'companies', label: 'Empresas', section: 'Relacionamento' },
      item('contacts', 'Contatos & Decisores'),
      {
        tab: 'contacts',
        label: 'Mapeamento de Decisores',
        path: 'contacts',
        query: 'view=decisores',
      },
    ],
  },
  {
    id: 'p02',
    code: 'P02',
    label: 'Inteligência de Mercado',
    tagline: 'Prospecção, LDR e dossiês de conta',
    icon: IntelligenceIcon,
    accent: 'teal',
    home: '/app/prospect',
    extraTabs: ['settings_market'],
    extraPaths: ['settings/pillars/market'],
    items: [
      item('prospect', 'Prospecção'),
      { tab: 'prospect', label: 'Prospecção Inteligente', path: 'prospect/inteligente' },
      { tab: 'market-intelligence', label: 'Pesquisa LDR' },
      {
        tab: 'market-intelligence',
        label: 'Hub de Inteligência',
        path: 'market-intelligence/hub',
      },
    ],
  },
  {
    id: 'p03',
    code: 'P03',
    label: 'Orquestração de Vendas',
    tagline: 'Jornadas, cadências, rotinas e conteúdo',
    icon: OrchestrationIcon,
    accent: 'violet',
    home: '/app/jornadas',
    extraTabs: ['settings_sales'],
    extraPaths: ['settings/pillars/sales'],
    items: [
      { tab: 'jornadas', label: 'Jornadas Comerciais', section: 'Orquestração' },
      item('playbooks', 'Playbooks Comerciais'),
      item('processos', 'Processos de Vendas'),
      { tab: 'roteiros', label: 'Roteiros de Abordagem' },
      { tab: 'cadence', label: 'Cadências' },
      {
        tab: 'activities',
        label: 'Tarefas & Atividades',
        section: 'Rotina Comercial',
      },
      item('calendar', 'Calendário'),
      {
        tab: 'roleplay',
        label: 'Roleplay IA',
        section: 'Treinamento',
      },
      item('qualification_matrix', 'Matriz de Qualificação'),
      item('objections_matrix', 'Matriz de Objeções'),
      item('topic_training', 'Academy'),
      {
        tab: 'chatbook',
        label: 'Chatbook',
        section: 'Conteúdo & Ajuda',
      },
      item('editor', 'Editor de Documentos'),
    ],
  },
  {
    id: 'p04',
    code: 'P04',
    label: 'Performance Comercial',
    tagline: 'Analytics, gamificação e relatórios',
    icon: PerformanceIcon,
    accent: 'gold',
    home: '/app/analytics',
    extraTabs: ['settings_performance'],
    extraPaths: ['war-room', 'settings/pillars/performance'],
    items: [
      item('analytics', 'Analytics'),
      item('winloss', 'Win/Loss'),
      item('reports', 'Relatórios Avançados'),
      item('gamification', 'Gamificação & Ranking'),
    ],
  },
  {
    id: 'p05',
    code: 'P05',
    label: 'Previsibilidade Comercial',
    tagline: 'Forecast, metas e pipeline ponderado',
    icon: ForecastIcon,
    accent: 'gold',
    home: '/app/forecast',
    extraTabs: ['settings_predictability'],
    extraPaths: ['settings/pillars/predictability'],
    // Rotas forecast/metas/pipeline_ponderado são RequireRole(COMMERCIAL_INTELLIGENCE_ROLES)
    // em AppLayout — o item de navegação precisa do mesmo gate, senão SDR/CLOSER/VISUALIZADOR
    // veem o P05 inteiro e caem em "Acesso restrito" ao clicar.
    items: [
      { tab: 'forecast', label: 'Forecast', requires: 'commercialIntelligence' },
      { tab: 'metas', label: 'Metas e Projeções', requires: 'commercialIntelligence' },
      {
        tab: 'pipeline_ponderado',
        label: 'Pipeline Ponderado',
        requires: 'commercialIntelligence',
      },
    ],
  },
  {
    id: 'p06',
    code: 'P06',
    label: 'Inteligência Artificial',
    tagline: 'Copiloto, sinais, riscos e conhecimento',
    icon: AIIcon,
    accent: 'iris',
    home: '/app/intelligence',
    extraTabs: ['settings_ai'],
    extraPaths: [
      'pending-actions',
      'intelligence/elite-agent',
      'intelligence/pending-actions',
      'settings/pillars/ai',
    ],
    items: [
      item('intelligence', 'Hub de IA'),
      {
        tab: 'copiloto_ia',
        label: 'Copiloto IA',
        requires: 'copilotoIa',
      },
      {
        tab: 'commercial_intelligence',
        label: 'Inteligência de Vendas',
        requires: 'commercialIntelligence',
      },
      { tab: 'signals-risks', label: 'Sinais & Riscos', section: 'Risco & Sinais' },
      {
        tab: 'signals-risks',
        label: 'Radar de Sinais',
        path: 'signals-risks/radar',
      },
      {
        tab: 'signals-risks',
        label: 'Riscos de Deals',
        path: 'signals-risks/deal-risks',
      },
      { tab: 'knowledge', label: 'Base de Conhecimento' },
      { tab: 'sdr-diagnostic', label: 'Diagnóstico SDR' },
    ],
  },
  {
    id: 'p07',
    code: 'P07',
    label: 'Automação & Conectividade',
    tagline: 'Automações, integrações e Bitrix24',
    icon: AutomationIcon,
    accent: 'blue',
    home: '/app/integrations',
    extraTabs: ['settings_automation'],
    extraPaths: ['settings/pillars/automation'],
    items: [
      {
        tab: 'automations',
        label: 'Automações',
        requires: 'operations',
      },
      {
        tab: 'integrations',
        label: 'Integrações',
        requires: 'operations',
      },
      { tab: 'bitrix', label: 'Guia Prático Bitrix24' },
    ],
  },
  {
    id: 'p08',
    code: 'P08',
    label: 'Engajamento Comercial',
    tagline: 'Voz, telefonia e mesa de tratamento',
    icon: EngagementIcon,
    accent: 'red',
    home: '/app/mesa-tratamento',
    extraTabs: ['settings_engagement'],
    // Deep-links legados de voz/telefonia (voice-hub, outbound, dialer) seguem
    // resolvendo para o P08 mesmo estando fora da navegação (NAV_HIDDEN_TABS).
    extraPaths: ['voice-hub', 'outbound', 'dialer', 'settings/pillars/engagement'],
    items: [
      // voice-hub/outbound/dialer seguem em NAV_HIDDEN_TABS (503 MODULE_NOT_READY
      // intencional — handoff 17→12). Mesa de Tratamento é o único destino web
      // liberado do pilar até o Agente 12 reabrir o gate.
      { tab: 'mesa-tratamento', label: 'Mesa de Tratamento', requires: 'mesaTratamento' },
    ],
  },
  {
    id: 'm09',
    code: 'M09',
    label: 'Administração e Operações',
    tagline: 'Equipe, acessos, consumo e configurações',
    icon: asModuleIcon(ShieldCheck),
    accent: 'slate',
    home: '/app/settings',
    extraPaths: ['failover', 'resilience', 'characters'],
    items: [
      { tab: 'team', label: 'Equipe', requires: 'admin' },
      { tab: 'module-access', label: 'Acesso a Módulos', requires: 'admin' },
      { tab: 'usage', label: 'Consumo de IA', requires: 'admin' },
      { tab: 'settings', label: 'Ajustes Globais', requires: 'admin' },
    ],
  },
  {
    id: 'm10',
    code: 'M10',
    label: 'Mobile & Field Sales',
    tagline: 'Vendas em campo, offline-first e check-in',
    icon: asModuleIcon(Smartphone),
    accent: 'teal',
    home: null,
    availability: 'mobile',
    items: [],
  },
  {
    id: 'm11',
    code: 'M11',
    label: 'Social Selling',
    tagline: 'Sinais, copy e abordagem em 1 clique',
    icon: asModuleIcon(Share2),
    accent: 'red',
    home: '/social-selling',
    external: true,
    items: [],
  },
];

export const ALL_MODULES: ProductModule[] = [HUB_MODULE, ...PRODUCT_MODULES];

function itemVisible(itemDef: ModuleNavItem, permissions: ModuleNavPermissions): boolean {
  switch (itemDef.requires) {
    case 'copilotoIa':
      return !!permissions.canAccessCopilotoIa;
    case 'commercialIntelligence':
      return !!permissions.canAccessCommercialIntelligence;
    case 'mesaTratamento':
      return !!permissions.canAccessMesaTratamento;
    case 'operations':
      return !!permissions.canManageOperations;
    case 'admin':
      return !!permissions.isAdmin;
    default:
      return true;
  }
}

export function navTarget(itemDef: ModuleNavItem): string {
  const base = itemDef.path ?? itemDef.tab;
  return `/app/${base}${itemDef.query ? `?${itemDef.query}` : ''}`;
}

/**
 * Destino de entrada do módulo para ESTE usuário. A `home` declarada pode ser uma rota
 * gated que o usuário não pode abrir (ex.: P07 home=/app/integrations, operations-only) —
 * nesse caso cai para o primeiro item visível (P07 → /app/bitrix). Sem nenhum item visível
 * e sem home acessível, retorna null: o módulo não deve aparecer no rail/lançador.
 * Módulos externos (M11) e mobile (M10) mantêm a home declarada: o gate real é a rota
 * top-level (RequireModuleAccess) / a disponibilidade, não o item de navegação.
 */
export function resolveModuleHome(
  module: ProductModule,
  permissions: ModuleNavPermissions,
): string | null {
  if (module.external || module.availability === 'mobile') return module.home;
  const visible = getVisibleModuleItems(module, permissions);
  if (module.home) {
    const homeItem = module.items.find((i) => navTarget(i).split('?')[0] === module.home);
    if (!homeItem || visible.includes(homeItem)) return module.home;
  }
  const firstVisible = visible[0];
  return firstVisible ? navTarget(firstVisible) : null;
}

export function getVisibleModuleItems(
  module: ProductModule,
  permissions: ModuleNavPermissions,
): ModuleNavItem[] {
  return module.items.filter((i) => itemVisible(i, permissions));
}

/**
 * A query de um item (ex.: `view=decisores`) casa a URL só por parâmetro EXATO.
 * O antigo `search.includes(query)` acendia o item para `?view=decisores2`,
 * `?xview=decisores` ou `?q=view=decisores` — aria-current="page" errado e
 * item base apagado sem o usuário estar naquela visão.
 */
export function navQueryMatches(search: string, query: string): boolean {
  const actual = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const expected = new URLSearchParams(query);
  for (const [key, value] of expected) {
    if (!actual.getAll(key).includes(value)) return false;
  }
  return true;
}

function matchesNavPath(appPath: string, prefix: string): boolean {
  return appPath === prefix || appPath.startsWith(`${prefix}/`);
}

/** Item ativo do painel para a URL atual (`appPath` sem o prefixo `/app/`). */
export function isModuleNavItemActive(
  itemDef: ModuleNavItem,
  siblings: ModuleNavItem[],
  appPath: string,
  search: string,
): boolean {
  const prefix = itemDef.path ?? itemDef.tab;
  if (!matchesNavPath(appPath, prefix)) return false;
  // Um irmão com prefixo MAIS LONGO que também casa a URL desativa os itens
  // genéricos — ex.: em /app/market-intelligence/hub só "Hub de Inteligência"
  // fica ativo, não "Pesquisa LDR" (prefixo 'market-intelligence' também casa).
  const hasMoreSpecificSibling = siblings.some((o) => {
    if (o === itemDef) return false;
    const otherPrefix = o.path ?? o.tab;
    return (
      otherPrefix !== prefix &&
      otherPrefix.length > prefix.length &&
      matchesNavPath(appPath, otherPrefix)
    );
  });
  if (hasMoreSpecificSibling) return false;
  if (itemDef.query) return navQueryMatches(search, itemDef.query);
  // Item "base" (sem query) não fica ativo quando um irmão com query casa a URL
  // atual — ex.: /app/contacts?view=decisores acende só "Mapeamento de Decisores".
  return !siblings.some(
    (o) =>
      o !== itemDef &&
      o.tab === itemDef.tab &&
      (o.path ?? o.tab) === prefix &&
      !!o.query &&
      navQueryMatches(search, o.query),
  );
}

/** Módulos do rail na ordem oficial (Hub fora — o logo já é o acesso ao Hub). */
export function getRailModules(permissions: ModuleNavPermissions): ProductModule[] {
  return PRODUCT_MODULES.filter((m) => {
    if (m.id === 'm10') return true; // sempre visível: informa que é o app mobile
    if (m.external) return true; // M11: a rota top-level aplica RequireModuleAccess
    // Sem item visível, o módulo não entra no rail: o M09 (todos os itens
    // `requires: 'admin'`, home /app/settings) some para não-admin em vez de
    // cair na página restrita/painel vazio (M-1, auditoria M03 do PR #832).
    return getVisibleModuleItems(m, permissions).length > 0;
    // Sem o antigo `|| m.home !== null`, que anulava o filtro: módulo cujos itens são
    // todos gated para este usuário (ex.: P05/P08 para VISUALIZADOR) sai do rail.
    return resolveModuleHome(m, permissions) !== null;
  });
}

function pathPrefixes(module: ProductModule): string[] {
  const prefixes = module.items.map((i) => i.path ?? i.tab);
  if (module.home) prefixes.push(module.home.replace(/^\/app\/?/, ''));
  if (module.extraPaths) prefixes.push(...module.extraPaths);
  return prefixes.filter(Boolean);
}

function matchesPrefix(appPath: string, prefix: string): boolean {
  return appPath === prefix || appPath.startsWith(`${prefix}/`);
}

/**
 * Resolve o módulo dono da rota atual. Prioridade: prefixo mais longo entre os
 * itens/rotas do módulo; fallback por TabType do primeiro segmento; fallback Hub.
 */
export function getActiveModuleId(pathname: string): ModuleId {
  const appPath = pathname.replace(/^\/app\/?/, '').replace(/\/+$/, '');
  if (!appPath || appPath === 'dashboard' || appPath === 'home') return 'hub';

  let best: { id: ModuleId; length: number } | null = null;
  for (const module of ALL_MODULES) {
    for (const prefix of pathPrefixes(module)) {
      if (matchesPrefix(appPath, prefix) && (!best || prefix.length > best.length)) {
        best = { id: module.id, length: prefix.length };
      }
    }
  }
  if (best) return best.id;

  const firstSegment = appPath.split('/')[0];
  const tab = firstSegment as TabType;
  for (const module of ALL_MODULES) {
    const tabs = new Set<TabType>([...module.items.map((i) => i.tab), ...(module.extraTabs ?? [])]);
    if (tabs.has(tab)) return module.id;
  }
  return 'hub';
}

export function getModuleById(id: ModuleId): ProductModule {
  return ALL_MODULES.find((m) => m.id === id) ?? HUB_MODULE;
}

/**
 * Visibilidade de um tab pela mesma régua do rail/painel (`requires` do item).
 * Usado pela Command Palette para não expor item gated a papel sem acesso
 * (achado Noa 31, 2026-12-13). Fail-closed: tab sem item no registry não é
 * exposta — os únicos tabs sem item são settings_* (gate admin abaixo) e os
 * NAV_HIDDEN_TABS de voz, já filtrados antes pela palette.
 */
export function isTabVisibleInNav(tab: TabType, permissions: ModuleNavPermissions): boolean {
  // Ajustes por pilar (settings_*) são a mesma superfície administrativa de
  // "Ajustes Globais": sem item próprio no registry, herdam o gate admin.
  if (tab.startsWith('settings_')) return !!permissions.isAdmin;
  for (const module of ALL_MODULES) {
    const found = module.items.find((i) => i.tab === tab);
    if (found) return itemVisible(found, permissions);
  }
  return false;
}
