# AURORA GLASS v3 — Proposta de Evolução do Design System

**Status**: PROPOSTA EM IMPLEMENTAÇÃO (não homologado — ver §8 Evidências)
**Data**: 2026-11-27 · **Autor**: Devin (Squad 30 — Produto/UX/Design)
**Branch**: `feat/squad-100-criacao-20261125` · **SHA base**: `8b4d92729e`
**Worktree**: `D:\Github\Birthub-360` (principal)
**Ownership tocado**: `src/styles/` (Agente 03), `src/components/ui/` (Agente 03), `src/components/layout/` (Agente 02), `src/components/icons/` (Squad 30)

> Documento complementar a `BIRTHHUB-360-DESIGN-LANGUAGE.md` (fonte canônica).
> Nada aqui substitui a constituição de marca — é uma camada de superfície
> (vidro, profundidade, tipografia neon suave) sobre os tokens oficiais.

---

## 1. Visão

Identidade **premium, tecnológica e sofisticada**: superfícies de vidro
fosco em camadas, neon translúcido (ciano/rosa/âmbar/violeta), tipografia
que evita branco puro, ícones com volume 3D em CSS puro e motion contínuo
com easing inercial. Sem aparência gamer, sem glow infinito, sem branco
puro dominante.

## 2. Paleta reconciliada (fonte canônica)

| Papel | Token canônico | Hex | Uso Aurora |
|---|---|---|---|
| Ciano tech | `--color-heading-cyan` / `--brand` | `#00D4FF` | vidro, bordas, ícones 3D |
| Rosa tático | `--color-heading-pink` / `--brand-2` | `#FF2D9B` | acento secundário |
| Âmbar/ouro | `--color-heading-gold` / `--neon-gold` | `#FFC107` | métricas, sinais |
| **Violeta** | `--color-heading-iris` / `--iris` | **`#8B7DFF`** | profundidade, IA, nós |
| Tinta | `--color-text-primary` | `#F8F9FF` | texto principal (nunca `#FFF`) |
| Texto corrido | `--color-text-secondary` (`--ink-2`) | cinza azulado | corpo, metadados |

O violeta `#8B7DFF` já é canônico (`--color-heading-iris`, alias `--iris`,
`--accent-violet`). No Aurora ele aparece como: `icon-3d-iris`,
`text-neon-iris`, `aurora-halo-iris`, `aurora-grad-iris` e tema `iris`
dos módulos — **sem criar cor nova**.

## 3. Tokens novos (`src/styles/aurora-glass.css`)

- **Vidro**: `--glass-tint{,-strong,-subtle}`, `--glass-blur{,‑strong}`,
  `--glass-border{,-strong}`, `--glass-highlight` — 3 níveis de
  transparência/profundidade.
- **Profundidade**: `--depth-1…4` (sombras frias em camadas; luz vem de
  cima via `inset 0 1px 0`).
- **Halos**: `--halo-{cyan,pink,gold,iris}` — uso pontual apenas.
- **Motion**: `--motion-{fast,base,slow}` + `--ease-out-expo`,
  `--ease-spring-soft`.
- **Aurora v3.1**: `--aurora-grad-{soft,title,iris}`,
  `--neon-text-{cyan,pink,gold,iris}` (neon "aveludado", mistura 76–80%
  com `--color-text-primary` para contraste AA).

## 4. Cobertura — inventário de componentes

### Já migrados (v3.0 + v3.1)
| Superfície | Mecanismo | Arquivo |
|---|---|---|
| Todos os cards de plataforma | `.bh-platform-card` → vidro | `aurora-glass.css` |
| Topbar / rail / painel de módulo | `.bh-topbar`, `.bh-module-rail`, `.bh-module-panel` | `aurora-glass.css` |
| Fundo do app | `.bh-app-canvas` (aurora radial sutil) | `MainLayout.tsx` |
| Ícones de módulo (rail, topbar, panel, empty state) | `<Icon3D>` + `.aurora-icon-well` | `Icon3D.tsx` |
| Button secondary/tertiary/outline/vancouver | `.aurora-glass-subtle` | `Button.tsx` |
| Input base | `.aurora-glass-subtle` | `Input.tsx` |
| Badge default/secondary | `.aurora-glass-subtle` | `Badge.tsx` |
| Tabela (wrapper) | `.aurora-glass` | `Table.tsx` |
| PageTitleCard / PageHeader | `.bh-platform-card` + `.aurora-icon-well` | `PageTitleCard.tsx` |
| EmptyState | `.icon-3d` | `EmptyState.tsx` |
| Dialog / Drawer / BottomSheet | `.aurora-glass-pop` + `.aurora-scrim` | `Dialog/Drawer/BottomSheet.tsx` |
| DropdownMenu (legado) | `.aurora-glass-pop` + `.aurora-row-hover` | `DropdownMenu.tsx` |
| Skeletons | `.aurora-skeleton` | `Skeleton.tsx` |

### Onda 2 — pendente (próxima sessão, com evidência visual)
- KPI cards / dashboards (`KpiCard`, `MetricCard`, gráficos Recharts):
  aplicar `.aurora-kpi` (hairline de acento no topo) e revisar grid de
  transparência para não "vazar" fundo atrás de dados densos.
- Gráficos: tooltip/popover de chart → `.aurora-glass-pop`; grids e
  eixos em `--ink-2` (já majoritariamente tokenizados).
- Filtros/toolbar: `.aurora-glass-subtle` em segmented controls.
- Tooltips/popovers (`ContextualTip`, `AIContextPopover`): pop glass.
- Notificações/toasts (`Toaster`, `AssistantsDock`): pop glass + scrim
  consistente.
- Páginas de autenticação e landing: **fora do escopo desta onda** —
  landing é propriedade do Agente 36; auth requer revisão de contraste
  dedicada (fundo escuro + vidro pode reduzir legibilidade de formulários).
- Interfaces mobile: validar `BottomSheet`, drawers e rail em
  viewport < 768px + safe-area.

## 5. Tipografia — redução de branco

- `[data-page-accent] .text-white` → `var(--color-text-primary)` (#F8F9FF,
  nunca `#FFF`) — escopo restrito ao shell autenticado.
- `.text-slate-100` → `var(--ink)`; `.text-slate-200/300` → `var(--ink-2)`
  (cinza azulado, pares AA já calibrados).
- Títulos/indicadores: usar `.text-neon-{cyan,pink,gold,iris}` ou
  `.aurora-title` (degradê) — nunca neon puro `#00D4FF` em texto corrido.
- `.aurora-kicker` para eyebrows mono discretos.

## 6. Ícones 3D (`Icon3D`)

- CSS puro (sem WebGL/Three.js) — viável no Capacitor/Android.
- "Poço" de vidro + extrusão por `drop-shadow` + tilt 3D no hover
  (desligado em `prefers-reduced-motion` e touch).
- Tons: `cyan | pink | gold | iris | ok | warn`; tamanhos
  `sm 34 / md 44 / lg 56 / xl 72`.
- `.aurora-icon-well` para wells menores (nav, headers) — mesma linguagem.

## 7. Critérios WCAG 2.2 AA (gate por superfície)

1. Texto ≥ 4.5:1 (3:1 para texto grande ≥18pt/14pt bold) sobre o vidro —
   `--glass-tint` já é ≥72% opaco; validar em light E dark.
2. `--neon-text-*` ≥ 4.5:1 sobre `--surface` nos dois temas.
3. Foco visível: outline 2px `--focus-ring` + halo 4px (já global).
4. `prefers-reduced-motion`: zero transform/tilt/transição decorativa.
5. Vidro nunca sobre texto corrido denso (tabelas, artigos) sem fallback
   opaco — usar `.bh-platform-card` (72–82% opaco) como piso.
6. Contraste de bordas luminosas é decorativo — nunca único indicador
   de estado (AGENTS.md `src/styles/`).

## 8. Evidências e protótipos comparativos

- [x] `npm run typecheck` → PASS (exit 0)
- [x] `biome lint` nos arquivos tocados → limpo
- [x] `npm run build` + `verify:pwa-precache` → PASS (295 entradas)
- [ ] Screenshots light/dark desktop + mobile das superfícies migradas
- [ ] axe-core nas rotas críticas (dashboard, CRM, settings)
- [ ] Protótipo comparativo A/B (vidro atual vs. vidro v3.1 com
      `.aurora-kpi`/`.aurora-title`) — pendente, requer dev server +
      captura via `agent-browser`/Playwright
- [ ] Validação de performance: `backdrop-filter` em listas longas
      (tabelas com blur podem custar FPS no Android — medir)

### Protótipos comparativos propostos (para aprovação visual)
- **A — Actual**: vidro v3.0 (implementado).
- **B — v3.1 completo**: + neon-text, pops, scrim, KPI hairline.
- **C — Conservador**: vidro apenas em cards/pops; tabelas e forms
  permanecem opacos (fallback se blur degradar contraste/perf).

## 9. Restrições registradas

- Sem merge/push/deploy; sem alterar trabalho concorrente de outros
  agentes (consolidação global em andamento).
- Sem aparência gamer: proibido glow infinito, scan loops, arco-íris.
- `backdrop-filter` tem custo — camadas de blur ficam em shells, cards
  e pops; **não** aplicar em itens de lista repetidos.

## 10. Próximos passos

1. Capturar evidências visuais (A/B/C) e rodar axe.
2. Onda 2: KPI cards, gráficos, filtros, toasts, auth (com owner).
3. Atualizar `BIRTHHUB-360-DESIGN-SYSTEM.md` e manuais de componentes/
   animação após homologação visual.
