/**
 * Glossário único de telas — fonte única de rótulos (frente design 8, 39 Tina).
 *
 * Regra-mãe: um destino, um nome, em todo lugar (menu lateral, topbar,
 * breadcrumb, command palette, título da tela, manual e agentes de IA).
 * Rota e TabType NÃO mudam — muda só o rótulo exibido, e só depois da
 * decisão do Marks nos itens marcados com `decision`.
 *
 * Estado desta leva: registro aditivo, ainda NÃO ligado ao shell
 * (src/components/layout/** é propriedade de 31 Noa — handoff §18).
 * Nenhuma tela foi renomeada: onde sidebar × tabMeta divergem, os dois
 * rótulos atuais ficam registrados e `label` mantém o nome hoje exibido
 * no menu até o Marks decidir. Diagnóstico completo em
 * worktrees/design-39-tina-glossario/glossario-e-fonte-unica.md.
 */

export type ScreenStatus = "ativo" | "indisponível" | "oculto";

export interface PendingDecision {
  /** Pergunta para o Marks — quem batiza tela é ele. */
  question: string;
  options: string[];
}

export interface ScreenEntry {
  /** Identidade do destino (rota+view), não do tab: um tab pode ter vários destinos. */
  id: string;
  /** TabType atual (identificador técnico, não renomear). */
  tab: string;
  /** Rota conhecida; ausente quando o diagnóstico não confirmou o caminho. */
  path?: string;
  /** Query que distingue o destino dentro da mesma rota (ex.: "?view=decisores"). */
  query?: string;
  /** Nome canônico exibido. Com `decision` pendente, é o nome atual do menu. */
  label: string;
  /** Rótulo hoje no menu lateral (moduleRegistry), quando diverge de `label`. */
  sidebarLabel?: string;
  /** Rótulo hoje no tabMeta (topbar/breadcrumb/palette), quando diverge de `label`. */
  tabMetaLabel?: string;
  /** Nomes antigos/siglas: só para busca na palette, nunca exibidos. */
  aliases: string[];
  status: ScreenStatus;
  /** Decisão de nomenclatura pendente do Marks; ausente = nome consolidado. */
  decision?: PendingDecision;
}

const decidir = (question: string, options: string[]): PendingDecision => ({
  question,
  options,
});

export const SCREEN_REGISTRY: readonly ScreenEntry[] = [
  // dashboard: um tab, dois destinos — tabMeta chamava os dois de "Command Center".
  {
    id: "dashboard-home", tab: "dashboard", path: "/app/home",
    label: "Portal dos 11 Módulos", tabMetaLabel: "Command Center",
    aliases: ["Command Center", "Portal"], status: "ativo",
  },
  {
    id: "dashboard-cockpit", tab: "dashboard", path: "/app/dashboard",
    label: "Cockpit Operacional", tabMetaLabel: "Command Center",
    aliases: ["Command Center", "Cockpit"], status: "ativo",
    decision: decidir('Aposentar "Command Center" de vez (vira só alias de busca)?', [
      "Cockpit Operacional", "Command Center",
    ]),
  },
  { id: "workspace", tab: "workspace", label: "Meu Espaço", aliases: [], status: "ativo" },
  { id: "daily-plan", tab: "daily-plan", label: "Plano Diário", aliases: [], status: "ativo" },
  { id: "notifications", tab: "notifications", label: "Notificações", aliases: [], status: "ativo" },
  {
    id: "crm", tab: "crm", label: "Pipeline", tabMetaLabel: "Pipeline CRM",
    aliases: ["Pipeline CRM", "Funil", "Funil de Negócios"], status: "ativo",
    decision: decidir("Pipeline ou Funil de Negócios (pt-BR pleno)?", [
      "Pipeline", "Funil de Negócios",
    ]),
  },
  { id: "crm360", tab: "crm360", label: "Gestão de Negócios", aliases: [], status: "ativo" },
  { id: "propostas", tab: "propostas", label: "Propostas", aliases: [], status: "ativo" },
  { id: "companies", tab: "companies", label: "Empresas", aliases: [], status: "ativo" },
  {
    id: "contacts", tab: "contacts", label: "Contatos & Decisores",
    tabMetaLabel: "Decisores", aliases: ["Decisores", "Contatos"], status: "ativo",
  },
  {
    id: "contacts-decisores", tab: "contacts", query: "?view=decisores",
    label: "Mapeamento de Decisores", tabMetaLabel: "Decisores",
    aliases: ["Decisores"], status: "ativo",
  },
  { id: "prospect", tab: "prospect", label: "Prospecção", aliases: [], status: "ativo" },
  {
    id: "prospect-inteligente", tab: "prospect", path: "prospect/inteligente",
    label: "Prospecção Inteligente", tabMetaLabel: "Prospecção",
    aliases: [], status: "ativo",
  },
  {
    id: "market-intelligence", tab: "market-intelligence",
    label: "Pesquisa LDR", tabMetaLabel: "Pesquisa de Mercado",
    aliases: ["Pesquisa de Mercado", "LDR"], status: "ativo",
    decision: decidir("Pesquisa de Mercado (pt-BR) ou manter Pesquisa LDR como termo de venda?", [
      "Pesquisa de Mercado", "Pesquisa LDR",
    ]),
  },
  {
    id: "market-intelligence-hub", tab: "market-intelligence",
    path: "market-intelligence/hub", label: "Hub de Inteligência",
    tabMetaLabel: "Pesquisa de Mercado", aliases: [], status: "ativo",
  },
  { id: "jornadas", tab: "jornadas", label: "Jornadas Comerciais", aliases: [], status: "ativo" },
  {
    id: "playbooks", tab: "playbooks", label: "Playbooks Comerciais", aliases: [],
    status: "ativo",
    decision: decidir('"Playbooks" vira "Roteiros de Vendas"? (colide com Roteiros de Abordagem — trocar os dois juntos)', [
      "Playbooks Comerciais", "Roteiros de Vendas",
    ]),
  },
  { id: "processos", tab: "processos", label: "Processos de Vendas", aliases: [], status: "ativo" },
  { id: "roteiros", tab: "roteiros", label: "Roteiros de Abordagem", aliases: [], status: "ativo" },
  { id: "cadence", tab: "cadence", label: "Cadências", aliases: [], status: "ativo" },
  { id: "activities", tab: "activities", label: "Tarefas & Atividades", aliases: [], status: "ativo" },
  { id: "calendar", tab: "calendar", label: "Calendário", aliases: [], status: "ativo" },
  {
    id: "roleplay", tab: "roleplay", label: "Roleplay IA", tabMetaLabel: "Roleplay",
    aliases: ["Roleplay", "Treino de Abordagem"], status: "ativo",
    decision: decidir("Treino de Abordagem com IA (pt-BR) ou manter Roleplay IA como nome do recurso?", [
      "Treino de Abordagem com IA", "Roleplay IA",
    ]),
  },
  { id: "qualification-matrix", tab: "qualification", label: "Matriz de Qualificação", aliases: [], status: "ativo" },
  { id: "objections-matrix", tab: "objections", label: "Matriz de Objeções", aliases: [], status: "ativo" },
  {
    id: "topic-training", tab: "topic_training", label: "Academy", aliases: ["Academia"],
    status: "ativo",
    decision: decidir("Academia ou Academy como nome próprio?", ["Academia", "Academy"]),
  },
  {
    id: "chatbook", tab: "chatbook", label: "Chatbook", aliases: [], status: "ativo",
    decision: decidir("Chatbook é nome próprio de produto (manter e registrar como nome, não termo)?", [
      "Chatbook (nome próprio)",
    ]),
  },
  { id: "editor", tab: "editor", label: "Editor de Documentos", aliases: [], status: "ativo" },
  {
    id: "analytics", tab: "analytics", label: "Analytics", aliases: ["Análises"],
    status: "ativo",
    decision: decidir("Análises ou manter Analytics?", ["Análises", "Analytics"]),
  },
  {
    id: "winloss", tab: "winloss", label: "Win/Loss", aliases: ["Ganhos e Perdas"],
    status: "ativo",
    decision: decidir("Ganhos e Perdas ou manter Win/Loss?", ["Ganhos e Perdas", "Win/Loss"]),
  },
  { id: "reports", tab: "reports", label: "Relatórios Avançados", aliases: [], status: "ativo" },
  { id: "gamification", tab: "gamification", label: "Gamificação & Ranking", aliases: [], status: "ativo" },
  {
    id: "forecast", tab: "forecast", label: "Forecast", aliases: ["Previsão de Receita"],
    status: "ativo",
    decision: decidir("Previsão de Receita ou manter Forecast? (o módulo já se chama Previsibilidade Comercial)", [
      "Previsão de Receita", "Forecast",
    ]),
  },
  { id: "metas", tab: "metas", label: "Metas e Projeções", aliases: [], status: "ativo" },
  {
    id: "pipeline-ponderado", tab: "pipeline_ponderado", label: "Pipeline Ponderado",
    aliases: [], status: "ativo",
    decision: decidir("Acompanha a decisão Pipeline × Funil (ex.: Funil Ponderado)?", [
      "Pipeline Ponderado", "Funil Ponderado",
    ]),
  },
  { id: "intelligence", tab: "intelligence", label: "Hub de IA", aliases: [], status: "ativo" },
  { id: "copiloto-ia", tab: "copiloto_ia", label: "Copiloto IA", aliases: [], status: "ativo" },
  { id: "commercial-intelligence", tab: "commercial_intelligence", label: "Inteligência de Vendas", aliases: [], status: "ativo" },
  // signals-risks: três itens de menu, um tab só — três destinos com nome próprio.
  { id: "signals-risks", tab: "signals-risks", label: "Sinais & Riscos", aliases: [], status: "ativo" },
  {
    id: "signals-radar", tab: "signals-risks", label: "Radar de Sinais",
    tabMetaLabel: "Sinais & Riscos", aliases: [], status: "ativo",
  },
  {
    id: "signals-deal-risks", tab: "signals-risks", label: "Riscos de Deals",
    tabMetaLabel: "Sinais & Riscos", aliases: ["Riscos de Negócios"], status: "ativo",
    decision: decidir('"Riscos de Deals" vira "Riscos de Negócios" (sem sinônimo decorativo)?', [
      "Riscos de Negócios", "Riscos de Deals",
    ]),
  },
  { id: "knowledge", tab: "knowledge", label: "Base de Conhecimento", aliases: [], status: "ativo" },
  { id: "sdr-diagnostic", tab: "sdr-diagnostic", label: "Diagnóstico SDR", aliases: [], status: "ativo" },
  { id: "automations", tab: "automations", label: "Automações", aliases: [], status: "ativo" },
  { id: "integrations", tab: "integrations", label: "Integrações", aliases: [], status: "ativo" },
  { id: "bitrix-guide", tab: "bitrix", label: "Guia Prático Bitrix24", aliases: [], status: "ativo" },
  { id: "mesa-tratamento", tab: "mesa-tratamento", label: "Mesa de Tratamento", aliases: [], status: "ativo" },
  // Ocultos por gate: estado não é nome; o discador NÃO se chama Cadências
  // (colidia com a Cadências real no tabMeta — corrigido aqui no registro).
  { id: "voice-hub", tab: "voice-hub", label: "Voice Hub", aliases: [], status: "oculto",
    decision: decidir("Nome pt-BR quando reabrir o gate?", ["Voice Hub"]) },
  { id: "outbound", tab: "outbound", label: "Outbound AI", aliases: [], status: "oculto",
    decision: decidir("Nome pt-BR quando reabrir o gate?", ["Outbound AI"]) },
  { id: "dialer", tab: "dialer", label: "Discador", tabMetaLabel: "Cadências (discador indisponível)",
    aliases: [], status: "indisponível" },
  { id: "team", tab: "team", label: "Equipe", aliases: [], status: "ativo" },
  { id: "module-access", tab: "module-access", label: "Acesso a Módulos", aliases: [], status: "ativo" },
  { id: "usage", tab: "usage", label: "Consumo de IA", aliases: [], status: "ativo" },
  { id: "settings", tab: "settings", label: "Ajustes Globais", aliases: [], status: "ativo" },
  // Ajustes por pilar: padrão único "Ajustes de <módulo>" (nome do módulo inteiro).
  { id: "settings-hub", tab: "settings_pillar", label: "Ajustes do Hub", aliases: [], status: "ativo" },
  { id: "settings-mercado", tab: "settings_pillar", label: "Ajustes de Mercado", aliases: [], status: "ativo" },
  { id: "settings-orquestracao", tab: "settings_pillar", label: "Ajustes de Orquestração", aliases: [], status: "ativo",
    decision: decidir('Padrão "Ajustes de <módulo inteiro>": "Ajustes de Orquestração de Vendas"?', [
      "Ajustes de Orquestração de Vendas", "Ajustes de Orquestração",
    ]) },
  { id: "settings-performance", tab: "settings_pillar", label: "Ajustes de Performance", aliases: [], status: "ativo" },
  { id: "settings-previsibilidade", tab: "settings_pillar", label: "Ajustes de Previsibilidade", aliases: [], status: "ativo" },
  { id: "settings-ia", tab: "settings_pillar", label: "Ajustes de IA", aliases: [], status: "ativo" },
  { id: "settings-automacao", tab: "settings_pillar", label: "Ajustes de Automação", aliases: [], status: "ativo" },
  { id: "settings-engajamento", tab: "settings_pillar", label: "Ajustes de Engajamento", aliases: [], status: "ativo" },
  // Módulos M10/M11 (nome de módulo, não de tela).
  {
    id: "module-field-sales", tab: "module", label: "Mobile & Field Sales",
    aliases: ["Vendas em Campo"], status: "ativo",
    decision: decidir('"Vendas em Campo" no lugar de Mobile & Field Sales?', [
      "Vendas em Campo", "Mobile & Field Sales",
    ]),
  },
  {
    id: "module-social-selling", tab: "module", label: "Social Selling",
    aliases: ["Venda Social"], status: "ativo",
    decision: decidir("Social Selling é nome próprio de módulo ou vira Venda Social?", [
      "Social Selling (nome próprio)", "Venda Social",
    ]),
  },
];

/** Siglas/termos aceitos — significado registrado uma vez (regra 1 do glossário). */
export const ACCEPTED_TERMS: Readonly<Record<string, string>> = {
  CRM: "gestão de relacionamento com o cliente (sigla consagrada)",
  IA: "inteligência artificial",
  SDR: "pré-vendas que qualifica oportunidades (sigla consagrada)",
  LDR: "sigla do time de pesquisa — manter ou aposentar é decisão do Marks",
  KPI: "indicador-chave de desempenho (sigla consagrada)",
  Hub: "termo aceito para central de um módulo",
  Copiloto: "termo aceito para assistente de IA",
  Cockpit: "termo aceito para painel operacional",
  Chatbook: "nome próprio de produto (a confirmar pelo Marks)",
  Bitrix24: "nome próprio (CRM de terceiro)",
};

const normalize = (value: string): string =>
  value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export function getScreen(id: string): ScreenEntry | undefined {
  return SCREEN_REGISTRY.find((entry) => entry.id === id);
}

/** Resolve o destino exato por rota+query — é o que topbar/breadcrumb devem usar. */
export function findScreenByPath(path: string, query = ""): ScreenEntry | undefined {
  return SCREEN_REGISTRY.find(
    (entry) => entry.path === path && (entry.query ?? "") === query,
  );
}

/** Busca da palette: casa label canônico e aliases (nome antigo acha a tela). */
export function searchScreens(term: string): ScreenEntry[] {
  const needle = normalize(term);
  if (!needle) return [];
  return SCREEN_REGISTRY.filter(
    (entry) =>
      entry.status !== "oculto" &&
      [entry.label, ...entry.aliases].some((name) =>
        normalize(name).includes(needle),
      ),
  );
}

/** Destinos onde sidebar × tabMeta ainda divergem do nome canônico. */
export function divergentScreens(): ScreenEntry[] {
  return SCREEN_REGISTRY.filter(
    (entry) =>
      (entry.sidebarLabel !== undefined && entry.sidebarLabel !== entry.label) ||
      (entry.tabMetaLabel !== undefined && entry.tabMetaLabel !== entry.label),
  );
}

/** Decisões de nomenclatura aguardando o Marks — não decidir por ele. */
export function pendingDecisions(): ScreenEntry[] {
  return SCREEN_REGISTRY.filter((entry) => entry.decision !== undefined);
}

export interface RegistryIssue {
  id: string;
  problem: string;
}

/**
 * Trava de unicidade: id repetido, label canônico repetido entre destinos
 * ativos, alias colidindo com o label de outro destino, label vazio.
 * Alias igual ao próprio label é redundância, também apontada.
 */
export function validateRegistry(
  registry: readonly ScreenEntry[] = SCREEN_REGISTRY,
): RegistryIssue[] {
  const issues: RegistryIssue[] = [];
  const seenIds = new Set<string>();
  const activeLabels = new Map<string, string>();
  for (const entry of registry) {
    if (seenIds.has(entry.id)) {
      issues.push({ id: entry.id, problem: "id duplicado" });
    }
    seenIds.add(entry.id);
    if (!entry.label.trim()) {
      issues.push({ id: entry.id, problem: "label vazio" });
    }
    if (entry.status === "ativo") {
      const key = normalize(entry.label);
      const owner = activeLabels.get(key);
      if (owner !== undefined && owner !== entry.id) {
        issues.push({
          id: entry.id,
          problem: `label "${entry.label}" repetido (também em ${owner})`,
        });
      }
      activeLabels.set(key, entry.id);
    }
  }
  for (const entry of registry) {
    for (const alias of entry.aliases) {
      const key = normalize(alias);
      if (key === normalize(entry.label)) {
        issues.push({ id: entry.id, problem: `alias "${alias}" igual ao próprio label` });
      } else {
        const owner = activeLabels.get(key);
        if (owner !== undefined && owner !== entry.id) {
          issues.push({
            id: entry.id,
            problem: `alias "${alias}" colide com o label de ${owner}`,
          });
        }
      }
    }
  }
  return issues;
}
