# AURORA GLASS v3.2 — Plano de Evolução (NÃO HOMOLOGADO · NO-GO)

**Status**: PLANO — aguardando isolamento operacional da worktree e homologação independente.
**Data**: 2026-11-27 · **Autor**: Devin (Squad 30)
**Worktree**: `D:\Github\Birthub-360` (principal — CONGELADA para `src/` até isolamento)
**Branch**: `feat/squad-100-criacao-20261125` · **Snapshot de preservação**: `d3ccc717fc`
**Patch de preservação**: `.agents/handoffs/aurora-glass/v3-worktree.patch`

> v3.2 NÃO cria identidade paralela. É aprofundamento da camada Aurora
> Glass sobre a paleta Neon oficial (imutável). Fonte canônica:
> `BIRTHHUB-360-DESIGN-LANGUAGE.md` + `AURORA-GLASS-V3.md`.

---

## 1. Princípio norteador

O vidro é **infraestrutura de superfície**, não decoração. Cada nível de
transparência tem função: fundo → navegação → conteúdo → flutuante →
destaque. Neon é dosado por hierarquia tipográfica, nunca uniforme.

## 2. Tipografia semântica (substitui o remap `text-white` da v3.1)

A v3.1 usou `[data-page-accent] .text-white` — funciona, mas é remendo.
A v3.2 propõe **tokens semânticos de tipografia**:

```
--type-display   → títulos de página (neon gradiente suave, aurora-grad-title)
--type-heading   → títulos de card/seção (neon-text da família do módulo)
--type-subtitle  → subtítulos (ink-2 azulado, nunca branco)
--type-body      → texto corrido (ink-2; ink apenas para ênfase)
--type-kpi       → indicadores/KPIs (neon-text-{gold,cyan} dessaturado)
--type-meta      → metadados mono (ink-2 + tracking)
--type-link      → links (brand com underline-offset; hover sobe saturação)
--type-active    → estados ativos/selecionados (neon-text + peso)
```

- #F8F9FF deixa de ser "texto padrão" — vira topo da escala só para
  display em dark. Corpo converge para `--ink-2` (cinza azulado).
- Implementação: utilities `.type-display|heading|subtitle|body|kpi|meta|link|active`
  + migração progressiva por feature (não big-bang).
- WCAG: cada par texto/fundo ≥ 4.5:1 medido em light E dark (axe +
  checagem manual dos neon-text).

## 3. Escala de Neon translúcido (intensidades)

| Intensidade | Token | Uso |
|---|---|---|
| `neon-100` | `--neon-text-*` (atual) | títulos display |
| `neon-200` | `color-mix(neon 65%, ink)` | headings de card |
| `neon-300` | `color-mix(neon 45%, ink-2)` | subtítulos com tint |
| `neon-400` | `color-mix(neon 30%, ink-2)` | links/estados sutis |
| `neon-solid` | cor canônica pura | APENAS fills/bordas, nunca texto corrido |

Regras: texto corrido nunca recebe neon; neon-text só em display,
headings, KPIs e estados ativos. Previsível entre temas via `color-mix`
sobre tokens (não hex).

## 4. Taxonomia de superfícies (5 níveis)

| Nível | Classe | Blur | Opacidade | Uso |
|---|---|---|---|---|
| Fundo | `.bh-app-canvas` | — | — | aurora radial ambiente |
| Navegação | `.bh-module-rail`, `.bh-module-panel`, `.bh-topbar` | 32px | 68–78% | chrome fixo |
| Conteúdo | `.bh-platform-card`, `.aurora-glass` | 22px | 68–82% | cards, painéis |
| Flutuante | `.aurora-glass-pop` | 28px | 78% | modal, drawer, popover, toast |
| Destaque | `.aurora-halo-*`, `.aurora-kpi` | — | — | hero, CTA, KPI hairline |

Hierarquia garantida por: opacidade crescente + `--depth-*` crescente +
borda mais forte no flutuante. Nada de vidro sobre vidro sem separação
de ≥1 nível de blur.

## 5. Icon3D v3.2

Aprimoramentos (mantendo CSS puro, sem WebGL):
- Translucidez real: `color-mix` no poço em vez de alpha fixo — o ícone
  "reage" ao fundo (vidro verdadeiro).
- Reflexo especular direcional: `::before` com gradiente linear 145°
  (topo-esquerda) em vez de highlight uniforme.
- Extrusão por 3 `drop-shadow` já existe — refinar para 4 camadas com
  fallback `@supports not (filter: drop-shadow)` → sombra única.
- Microinteração: tilt ±6°/translateY(-2px) já existe; adicionar
  `:active` scale(0.96) para feedback tátil.
- Performance: `will-change` SOMENTE no hover (nunca em resting —
  `.motion-gpu` já cobre o padrão); `prefers-reduced-motion` zera tilt.

## 6. Fallback para baixo desempenho

```css
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .aurora-glass, .aurora-glass-strong, .aurora-glass-subtle,
  .aurora-glass-pop, .bh-platform-card, .bh-module-rail,
  .bh-module-panel, .bh-topbar {
    background: var(--surface); /* opaco tokenizado */
    backdrop-filter: none;
  }
}
/* Gating extra por hardware: html[data-perf="low"] → idem,
   setado por heurística navigator.hardwareConcurrency/deviceMemory */
```

## 7. Reconciliação V2 × Aurora

- `src/components/ui/v2/*`, `src/styles/design-v2.css`,
  `motion-v2.css`, `src/components/states/v2/*`, `layout/v2/` existem
  como **untracked** (trabalho de outro agente — Agente 33).
  Plano: após isolamento, auditar uso real; se inertes → handoff para
  remoção; se vivos → migrar para tokens Aurora, nunca manter dois
  sistemas de card/button/dialog paralelos.
- Flags V2: mapear onde `variant="v2"`/imports `ui/v2` são consumidos
  antes de qualquer merge — risco de duplicidade visual.

## 8. Investigações incorporadas ao plano

1. **Erro `classList null`**: caçar em `src/` — provável ref/efeito
   chamando `classList` em nó desmontado ou ref de portal. Critério:
   reprodução + teste de regressão antes de fechar.
2. **Bloqueadores de autenticação**: mapear gates de auth que impedem
   QA visual autenticado (login demo/seed) — pré-requisito de TODA
   evidência abaixo.
3. **Cobertura CI da identidade visual**: hoje não há gate que detecte
   regressão de tokens/cores. Propor: script `verify:design-tokens`
   (hex hardcoded fora da paleta canônica + contraste mínimo) no CI —
   handoff para Agente 94/99.

## 9. Matriz de evidências exigidas (aceite)

| # | Evidência | Ferramenta | Critério |
|---|---|---|---|
| E1 | Dark + Light | screenshots Playwright/agent-browser | paridade visual, sem perda de contraste |
| E2 | Desktop/tablet/mobile (390px) | mesma captura | zero overflow, safe-area ok |
| E3 | Antes/depois | mesma rota, 2 builds | diff revisável |
| E4 | Contraste WCAG | axe-core + manual dos neon-text | ≥4.5:1 texto, ≥3:1 UI |
| E5 | axe-core | `@axe-core/playwright` nas rotas críticas | 0 serious/critical |
| E6 | Teclado | Tab/Shift+Tab/Esc | ordem lógica, foco visível |
| E7 | focus-visible | captura | outline+halo consistente |
| E8 | reduced-motion | emulação | zero transform/tilt |
| E9 | Android/Capacitor | device ou emulação + `chrome://inspect` | FPS estável, blur não trava |
| E10 | Regressão visual | `test:visual` (Playwright snapshots) | diffs explicados |
| E11 | Gates | `typecheck`, `lint`, `build`, `verify:pwa-precache` | exit 0 |

## 10. Critérios de aceite (DoD v3.2)

- [ ] Isolamento confirmado (worktree própria ou freeze formal do
      Agente 00) antes de qualquer edição em `src/`.
- [ ] Inventário v2 reconciliado (sem sistema paralelo).
- [ ] Tokens `--type-*` implementados e adotados nos primitivos.
- [ ] Escala `neon-*` documentada e aplicada (zero neon em texto corrido).
- [ ] Taxonomia de 5 superfícies aplicada sem vidro-sobre-vidro.
- [ ] Icon3D v3.2 (translucidez, reflexo, :active) sem regressão de FPS.
- [ ] `@supports` fallback + flag `data-perf="low"` implementados.
- [ ] E1–E11 com artefatos anexados ao handoff.
- [ ] Brandbook, Design System, Design Language, Motion System,
      manual de componentes e iconografia atualizados.
- [ ] Parecer independente (Agente 09/Silas) — **NO-GO até lá**.

## 11. Ordem de execução proposta (ondas)

1. **O0 — Preservação**: patch + hashes registrados (feito nesta sessão).
2. **O1 — Isolamento**: worktree `agente/30-aurora-glass-v32` a partir de
   `feat/squad-100-criacao-20261125` + cherry-pick do patch v3.
3. **O2 — Tokens**: `--type-*`, escala `neon-*`, fallback `@supports`.
4. **O3 — Primitivos**: migrar Card/Button/Input/Badge/Table/EmptyState/
   PageTitleCard para `--type-*`; Icon3D v3.2.
5. **O4 — Cobertura**: KPI cards, gráficos/tooltips, filtros, toasts,
   notificações, menus, busca, auth (com owner), mobile.
6. **O5 — Evidências**: E1–E11.
7. **O6 — Docs**: Brandbook/DS/DL/Motion/manuais + handoff final.

## 12. Estado das evidências existentes (reuso — não repetir pesado)

- `typecheck` PASS e `biome lint` limpo valem para o estado **pós-v3.1
  até o hash do último arquivo tocado**; o build+precache rodou **antes**
  das edições v3.1 (Dialog/Drawer/BottomSheet/DropdownMenu/Skeleton +
  CSS v3.1) — portanto **NÃO cobre v3.1 completa**. Hashes dos arquivos
  validados estão no handoff de preservação; build de confirmação
  deve rodar na worktree isolada (O1), não na principal.

## 13. Consolidação com as ondas de reconciliação da identidade visual

O plano v3.2 **não cria uma frente paralela** — ele é a camada de
superfície/motion da reconciliação já em curso. Mapeamento para evitar
duplicidade:

| Onda v3.2 | Frente equivalente existente | Dono | Relação |
|---|---|---|---|
| O2 tokens `--type-*`/`neon-*` | Auditoria de tokens (`TOKEN-AUDIT.md`, Agente 33) | 03/33 | v3.2 CONSOME os tokens canônicos; não recria paleta |
| O3 primitivos | Design System v2 (`ui/v2`, `design-v2.css` — untracked, frente Agente 33) | 03/33 | Reconciliação: v2 migra para tokens Aurora ou é aposentado |
| O4 cobertura KPI/gráficos/auth | Waves de UX/UI (`squad-30-v2-*`, `.agents/runs/3x-*-v2.md`) | 30/31/32 | v3.2 fornece a linguagem; waves fornecem as telas |
| O5 evidências E1–E11 | Gate visual (`birthhub-visual-qa`, `test:visual`) | 05/34 | Reutiliza harness existente; adiciona axe |
| O6 docs | Brandbook/DS/DL/Motion/manuais | 39/33 | Atualização após homologação |

**Regra de não-duplicidade**: qualquer onda de tela (v2) que implemente
componente visual DEVE usar os tokens/classes Aurora — proibido criar
variantes de card/botão/input fora do design system. Divergências vão
para handoff, não para código paralelo.

**Ressalva formal registrada**: o build+precache executado em
2026-11-27 ~03:09 **não homologa a v3.1** — precedeu as edições de
Dialog/Drawer/BottomSheet/DropdownMenu/Skeleton e o bloco CSS v3.1.
Nenhum gate anterior é automaticamente válido para v3.1/v3.2; a
confirmação de build ocorrerá na worktree isolada (O1).
