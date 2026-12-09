# 03 — DESIGN SYSTEM UNIFICADO, COMPONENTES, ICON3D E FEATURE FLAGS

**Missão 1 · Etapa 03 (Consolidação do Design System)** · 2026-11-27
Status: MATRIZ DE CLASSIFICAÇÃO — preliminar; a classificação definitiva
por componente ocorre na Etapa 03 do roadmap, com evidência de uso real.

---

## 1. As três gerações de interface — veredito de arquitetura

| Geração | O que é | Veredito |
|---|---|---|
| **V1** | Primitivos `src/components/ui/*` (shadcn/ui + Tailwind) | **Preservar + Aprimorar** — base funcional; já recebeu camada Aurora nos 15 primitivos |
| **V2** | `ui/v2`, `states/v2`, `charts/v2`, `onboarding/v2`, `layout/v2`, `design-v2.css`, `motion-v2.*` | **Reconciliar** — primitivos duplicados migram p/ Aurora ou aposentam; estados/charts/onboarding com valor migram p/ tokens oficiais |
| **Aurora Glass v3** | `aurora-glass.css` + Icon3D + remap de primitivos/layout | **Aprimorar → oficial** — vira a linguagem de superfícies (v3.2) |

**Proibição explícita**: manter V1, V2 e Aurora como três sistemas
concorrentes. Um único DS: primitivos V1 estilizados pela camada Aurora
+ tokens L1–L6 + Icon3D + Motion System.

## 2. Matriz de componentes (classificação preliminar)

Legenda: P=Preservar · R=Reutilizar · A=Aprimorar · RC=Reconciliar ·
M=Migrar · S=Substituir · D=Descontinuar após comprovação de segurança.

### Primitivos `src/components/ui/` (V1 + Aurora aplicado)

| Componente | Classificação | Nota |
|---|---|---|
| Button | A | variants secondary/tertiary/outline/vancouver → `.aurora-glass-subtle` |
| Input | A | base → `.aurora-glass-subtle` |
| Badge | A | default/secondary → `.aurora-glass-subtle` |
| Card | A | herda `.bh-platform-card` via CSS |
| Table | A | wrapper → `.aurora-glass` |
| PageTitleCard | A | chip `.aurora-icon-well` |
| EmptyState | A | poço `.icon-3d` |
| Dialog / Drawer / BottomSheet | A | `.aurora-glass-pop` + `.aurora-scrim` |
| DropdownMenu | A | pop glass + row-hover; removeu hex cru |
| Skeleton | A | `.aurora-skeleton` |
| Demais primitivos ui/* | P/R | auditar um a um na Etapa 03 |

### Componentes novos untracked (avaliar na Etapa 03)

| Componente | Origem | Classificação preliminar |
|---|---|---|
| `src/components/feedback/{ErrorState,LoadingState,StaleDataIndicator}.tsx` | frente estados (nova) | RC — comparar com `states/v2/*`; manter UM conjunto |
| `src/components/states/v2/*` (4 componentes) | V2 preservado | RC — estados operacionais úteis; migrar p/ tokens Aurora |
| `src/components/kpi/` | frente dashboards | RC — KPI cards são alvo do `.aurora-kpi` |
| `src/components/charts/v2/` | V2 preservado | RC — chartThemeV2 → tokens semânticos |
| `src/components/onboarding/v2/` | V2 preservado | RC — wizard/checklist; jornada comercial usa motion cinematográfico |
| `src/components/layout/v2/SidebarV2.tsx` | V2 preservado | RC/possível D — sidebar atual já evoluiu (ModuleRail/ModuleNavPanel); provar não-uso antes de aposentar |
| `src/components/a11y/` | acessibilidade | P — reforçar na Etapa 05 |
| `src/components/motion/Reveal.tsx` | motion | RC — fundir no Motion System L6 |
| `src/features/landing/v2/Landing360V2.tsx` | V2 preservado | RC — landing tem checkpoint específico (Etapa 07) |
| `src/features/landing/components/landing360/` + `pillars/viewers/*` | landing nova | RC — checkpoint visual obrigatório antes de alterar |

### Shell e navegação

| Componente | Classificação | Nota |
|---|---|---|
| AppTopbar | A | `.bh-topbar` + Icon3D no chip do módulo |
| MainLayout | A | `.bh-app-canvas` no `<main>` |
| ModuleRail | A | ícones Icon3D |
| ModuleNavPanel | A | `.bh-module-panel` + `--icon-3d-accent` por tema |
| Sidebar/rotas (`App.tsx`) | P | propriedade do Agente 31 — mudanças via handoff |

## 3. Icon3D — especificação v3.2

Evoluir `src/components/icons/Icon3D.tsx` (CSS puro, já acessível):

- [ ] Translucidez real: `color-mix` no poço (reage ao fundo — vidro
      verdadeiro)
- [ ] Reflexo especular direcional `::before` gradiente 145°
- [ ] Extrusão: 4 camadas drop-shadow + fallback `@supports`
- [ ] `:active` scale(0.96) — feedback tátil
- [ ] `will-change` somente no hover; reduced-motion zera tilt
- [ ] Escalas padronizadas sm/md/lg/xl; tons semânticos
      cyan/pink/gold/iris/ok/warn; variantes dark/light
- [ ] Fallback de baixo desempenho (sombra única / sem tilt)
- [ ] Aplicação seletiva documentada (wells de módulo, KPIs, empty
      states, hero) — nunca em todos os ícones
- [ ] Manual de iconografia na Etapa 09

## 4. Motion System unificado

- Fundir `src/lib/motion-v2.ts` + `src/styles/motion-v2.css` em L6.
- Dois níveis: Comercial (cinematográfico, até 1200ms, easing
  `cubic-bezier(.16,1,.3,1)`) × Operacional (≤300ms, funcional).
- `prefers-reduced-motion` obrigatório; `data-perf="low"` para
  dispositivos fracos.
- Manter `src/lib/motion.ts` (Framer Motion) como runtime; tokens L6
  como fonte de durações/easings.
- Microinterações: magnetic/hover/tilt já existentes — padronizar
  durations e easings via tokens.

## 5. Feature flags `design.*` — auditoria preliminar

**Inventário** (`src/config/feature-flags.ts`): 10 flags —
`design.newTokens`, `design.newComponents`, `design.newNavigation`,
`design.newUIStates`, `design.newLanding`, `design.newOnboarding`,
`design.newDashboards`, `design.newMotion`, `design.newBrandAssets`,
`design.v2Enabled`.

**Divergência confirmada**:
- Versão no working tree atual: **antiga** — `import.meta.env.DEV`
  liga tudo em dev; `localStorage` sem proteção (quebra em SSR e
  Web Storage bloqueado).
- Versão em `integracao/onda-8` (`564844ee44`): **endurecida** —
  `getSafeLocalStorage()` com try/catch, retorna `false` sem storage,
  + E2E V1/V2 opt-in. **Esta é a base a adotar.**

**Consumidores reais** (grep em `src/`):
- Worktree atual: apenas `feature-flags.ts` (definição),
  `features/landing/v2/Landing360V2.tsx`, `lib/motion-v2.ts` —
  ou seja, **flags majoritariamente inertes** (sem wiring em
  componentes de UI).
- `integracao/onda-8`: adiciona consumo em `App.tsx` e
  `MainLayout.tsx`.

**Classificação preliminar**:
- `design.v2Enabled` — flag global; candidatos a **substituir** por
  flags da identidade unificada (`design.aurora`, `design.typeTokens`,
  `design.icon3d`, etc.) — decisão da Etapa 05.
- `design.newMotion` — tem consumidor (`motion-v2.ts`); manter até a
  fusão do Motion System.
- Demais 8 flags — **inertes**; auditar na Etapa 05: promover a flags
  reais do rollout unificado ou descontinuar com registro.

**Requisitos do gerenciamento unificado** (Etapa 05): ambiente,
tenant, usuário, percentual, grupos de homologação, rollout
progressivo, auditoria, fallback, rollback — feature flags de UI
**não** substituem controles de segurança do backend. Preservar
opt-in seguro e fallback SSR/Web Storage (já na versão onda-8).

## 6. Cobertura de transição

Durante a convivência V1↔V2↔Aurora: manter cobertura automatizada das
experiências V1 e V2 (E2E opt-in da onda-8 + `v2.a11y.test.tsx`
reconciliado com o DS final) até a homologação integral.
