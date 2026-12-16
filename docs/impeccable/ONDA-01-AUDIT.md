# Impeccable · Onda 01 — audit (estado inicial, antes de qualquer mudança de UI)

Escopo: app autenticado `/app/*` (modo Operate). Landing e login fora (regra do PRODUCT.md/DESIGN.md).
Método: leitura de código + detector `impeccable detect --json src` (engine 0.1.18, Linux) + goldens
visuais de `visual-regression/baselines/visual.spec.ts/` (regerados em 2026-12-10, depois da última
mudança de tokens). Navegador NÃO disponível nesta nuvem (download de browsers bloqueado pelo
ambiente): nenhuma verificação renderizada ao vivo, nenhum contraste medido em pixel.

## Nota de saúde

| # | Dimensão | Nota | Achado principal |
|---|---|---|---|
| 1 | Acessibilidade | 2 | `bg-brand text-white` em 37 lugares (branco sobre #00D4FF ≈ 1,7:1), proibido pela constituição |
| 2 | Performance | 2 | ~430 animações contínuas/spinners e glows/blur em quase todo card; rotas já são lazy |
| 3 | Theming | 2 | ~4.800 classes de paleta crua do Tailwind em 196 arquivos e ~930 hex em `.tsx` fora dos tokens |
| 4 | Responsivo | 2 | FABs e widget de agente cobrem conteúdo no mobile; select de dono do CRM vaza a viewport |
| 5 | Integridade | 2 | Status fabricados ("Pipeline Saudável", "SISTEMA OPERACIONAL", badge "Ativo" com valor nulo) |
| **Total** | | **10/20** | **Aceitável (trabalho significativo)** |

## Veredito de integridade
Reprovado em parte. Há um sistema real (tokens em `globals.css`, rail + painel de módulo, ⌘K,
estados operacionais), mas a execução derivou: paleta neon de 3 cores virou ~11 cores de módulo
(`moduleThemes.ts`), um verde-limão `--neon-lime #d4f434` que o DESIGN.md não cita virou a cor do
botão `brand` (`Button.tsx`), e sinais de status sem dado por trás contradizem "Zero Mock".

## Detector (determinístico)
49 achados; 40 em `src/features/landing/**` (fora de escopo). No escopo:
- `bounce-easing`: `LiveCopilotHUD.tsx:618-626`, `globals.css:599`, `aurora-glass.css:780`.
- `side-tab` (border-l-4): `voice-hub/pages/Results.tsx:374`, `voice-hub/pages/Dashboard/Results.tsx:190`.
- `ai-color-palette` (gradientes violeta): `characters/characterCatalogAgents.ts:184,370,619`, `characterCatalogPillars.ts:163,194`.
- `codex-grid-background`: `globals.css:1631`.
- `gradient-text`: `official-identity.css:398,403` (gradiente de título previsto no Design Language — falso positivo
  quanto à regra da casa), `voice-hub/components/landing/*` (landing do Voice Hub, dono 65 Lena).

## Achados por severidade
- **[P0] Status fabricados** — `crm/components/CrmBoardToolbar.tsx:216-220` (diagnóstico fixo "Pipeline Saudável"
  com ponto pulsando mesmo com 0 negócios); `dashboard/components/SinglePageDashboard.tsx:863-865` ("SISTEMA
  OPERACIONAL" sem ligação com estado); badge "Ativo" com valor "—". Viola PRODUCT.md "Zero Mock". → `harden`, `clarify`.
- **[P1] Contraste: branco sobre marca** — `SinglePageDashboard.tsx:921` e mais 36 ocorrências. WCAG 1.4.3. → `colorize`.
- **[P1] Busca da topbar quebra em 4 linhas** — `layout/AppTopbar.tsx:150` sem `truncate`/`whitespace-nowrap`;
  aparece em todo golden desktop/laptop. → `layout`, `adapt`.
- **[P1] Camadas flutuantes cobrem navegação e conteúdo** — `ModuleAgentWidget` `fixed bottom-4 left-4 z-50`
  cobre o último módulo da sidebar; Voice FAB + AssistantsDock empilham no mobile. → `adapt`, `distill`.
- **[P1] Badge "Dica da IA" ilegível no claro** — `ContextualTip.tsx:40` `text-amber-300` sobre `amber/20`. → `colorize`.
- **[P2] Rótulos truncados na sidebar e título "Comm…" no mobile** — `ModuleNavPanel.tsx`, topbar mobile. → `typeset`, `adapt`.
- **[P2] Ícones do rail só com `title`** — `ModuleRail.tsx:139`; reconhecimento depende de hover. → `clarify`.
- **[P2] Emoji como ícone** em colunas do kanban (`KanbanColumn.tsx`) e título de dica. → `polish`.
- **[P2] Animação decorativa contínua** — Radar `animate-spin-slow` no cabeçalho do dashboard, pulsos sem estado. → `animate`.
- **[P3] Dica de CRM depende de hover** ("Passe o cursor…") num app que roda em Android. → `clarify`.

## Padrões sistêmicos
- Cores cruas do Tailwind (`amber-*`, `emerald-*`, `violet-*`…) e hex em JSX no lugar dos tokens semânticos.
- Toda superfície ganha pill badge, glow e tile de ícone: nada se destaca porque tudo se destaca.
- Mesmos dados de localização repetidos em 4 lugares (header do painel, breadcrumb, h1, item ativo).

## O que funciona
- Modelo de navegação em 3 níveis (rail → painel do módulo → breadcrumb), com estado ativo claro.
- `jsx-a11y` em nível `error` no lint e passando; SkipLink; `prefers-reduced-motion` tratado em `src/lib/motion.ts`.
- Temas claro e escuro completos e estruturalmente idênticos; estado vazio de Automações com CTA real.

## Comandos de base (Onda 01)
Ver `ONDA-01-ESTADO-INICIAL.md` § "Resultados de base".
