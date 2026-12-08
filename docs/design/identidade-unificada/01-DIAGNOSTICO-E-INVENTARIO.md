# 01 — DIAGNÓSTICO DAS TRÊS FRENTES E INVENTÁRIO DE ARTEFATOS

**Missão 1 · Etapa 01 (Consolidação forense)** · 2026-11-27
Método: leitura de documentos canônicos + verificação git local
(`git cat-file`, `merge-base --is-ancestor`, `worktree list`) +
manifestos SHA-256 já verificados. Nenhuma auditoria pesada repetida.

---

## 1. Diagnóstico das três frentes

### OPERAÇÃO A — AURORA GLASS (Squad 30 · execução Devin)

- **Estado real**: v3.0+v3.1 **implementada e não-commitada** na worktree
  principal `D:\Github\Birthub-360`, branch
  `feat/squad-100-criacao-20261125` (HEAD `8b4d92729e` — commit-base
  exato). Posterior ao snapshot integral `d3ccc717fc`.
- **Escopo implementado** (21 arquivos): nova camada
  `src/styles/aurora-glass.css` (~480 linhas: tokens de vidro,
  profundidade, halos, `.aurora-glass{,-strong,-subtle,-pop}`,
  `.aurora-scrim`, `.aurora-icon-well`, `.aurora-kpi`,
  `.aurora-skeleton`, `.icon-3d`, `.bh-app-canvas`, `.bh-topbar`,
  `.bh-module-panel`, propagação `.bh-platform-card`, neon-text suave,
  fallbacks reduced-motion) + `src/components/icons/Icon3D.tsx` +
  remap de 15 componentes `ui/` e 4 `layout/` + `src/main.tsx`.
- **Preservação verificada**: `D:\PRESERVACAO\AURORA-GLASS-V3\` —
  `v3-worktree.patch` (21 arquivos), `arquivos/` (cópia integral),
  `RESTORE.md` (procedimento de restauração em worktree limpa),
  `MANIFESTO-SHA256.txt` (verificado 100% OK em 2026-11-27),
  `RELATORIO-ENCERRAMENTO.txt`, `handoff-preservacao.md`.
- **Evidências**: typecheck PASS, biome lint limpo; build+precache
  **PARCIAL** — rodou ~03:09 de 2026-11-27, ANTES das edições v3.1
  (Dialog/Drawer/BottomSheet/DropdownMenu/Skeleton + CSS v3.1).
  **Nenhum gate anterior homologa v3.1/v3.2.**
- **Plano v3.2**: `docs/design/AURORA-GLASS-V3.2-PLANO.md` — aprovado,
  NÃO iniciado. Cobre tokens `--type-*`, escala `neon-*`, taxonomia de
  5 superfícies, Icon3D v3.2, fallback `@supports`/`data-perf="low"`,
  reconciliação V2, investigações (`classList null`, bloqueadores de
  auth, gate `verify:design-tokens`) e matriz de evidências E1–E11.
- **Risco**: working tree principal contém MUITAS outras modificações
  não relacionadas (testes, rotas prospecting, integrações) — o patch
  de preservação isola apenas os 21 arquivos Aurora; qualquer merge
  deve usar o patch, nunca `git add -A`.

### OPERAÇÃO B — RECONCILIAÇÃO DA IDENTIDADE V2.1

- **Código preservado**: `D:\PRESERVACAO\V2-OUTRA-FRENTE\` — 23 arquivos
  untracked, `MANIFESTO-SHA256.txt` verificado 100% OK:
  `src/components/ui/v2/` (Badge, Button, Card, Dialog, Input, index),
  `src/components/layout/v2/SidebarV2.tsx`,
  `src/components/states/v2/` (EmptyState, ErrorState, LoadingState,
  StaleDataIndicator, index), `src/components/charts/v2/`
  (chartThemeV2, index), `src/components/onboarding/v2/`
  (OnboardingChecklistV2, WizardStepsV2, index),
  `src/features/landing/v2/Landing360V2.tsx`,
  `src/lib/motion-v2.ts`, `src/styles/design-v2.css`,
  `src/styles/motion-v2.css`,
  `tests/unit/components/ui/v2.a11y.test.tsx`,
  `documentacao-aplicacao/v2/DESIGN-PREMIUM-V2.md`.
- **Os mesmos 23 arquivos existem como untracked** no working tree
  atual — coerente com a preservação (mesma origem, Agente 33/Célia).
- **Commit relacionado**: `64c0a17477` — "feat(design-system):
  incorporar componentes V2, estados operacionais e testes do Lote 02"
  — confirmado ancestral de `agente/33-componentes-base`, cujo HEAD é
  o próprio `64c0a17477`. Em cima dele: `23f61c3f6b` (Lote 01 — suíte
  de validação + gate de contraste WCAG 2.2 AA). **Ponto de atenção**:
  a branch `agente/33-componentes-base` pode conter versões
  commitadas dos componentes V2 que divergem dos 23 arquivos
  untracked preservados — reconciliar por hash/conteúdo antes de
  qualquer merge (ver Matriz de arquivos, §4).
- **Planejamentos**: `.agents/runs/31-noa…38-nara-*-v2.md` (8 runs do
  Squad 30 v2), `squad-30-v2-run-a11y-home-cards.md`, handoffs
  `devin-para-00-continuidade-v2-consolidacao-no-go-20261120.md`,
  `03-para-00-continuidade-design-tokens-v2-…`, `roadmap-v2-onda-*`,
  `ONDA-DESIGN-PREMIUM-2026-11-24{,-RESULTADO}.md`.
- **Risco central**: V2 é sistema paralelo — `ui/v2` duplica
  Card/Button/Dialog/Input/Badge. Regra da missão unificada: migrar
  para tokens Aurora ou aposentar; nunca dois Design Systems.

### OPERAÇÃO C — DESIGN SYSTEM (Lotes 01–03)

- **Handoff canônico**: `.agents/handoffs/HANDOFF-DESIGN-SYSTEM.md`
  ("Design System Bible" gerado do código real + screenshots).
- **Ferramental de evidência** em `design-system-guide/`:
  `capture.mjs` (263 screenshots reais × 7 viewports), `states.mjs`,
  `compshots.mjs`, `compindex.mjs` (465 componentes), `tokens.mjs`
  (166 tokens, **233 hex hardcoded catalogados**, 512 classes
  Tailwind), `icons.mts` (82 brand + 227 lucide + 16 inline), `build.mjs`.
- **Dados gerados**: `screens/` 263 PNGs, `data/*.json` (medições DOM
  computadas), `components/` 24 recortes, `brand/` logos oficiais.
- **Tokens canônicos auditados**: `docs/design/TOKEN-AUDIT.md`.
- **Lotes**: escopo UI States/Lotes em `32-ema-ui-states-v2.md` e
  handoff `32-para-30-estados-ui-feedback.md`. Correções a11y do
  candidato `c05b219bee` no escopo da consolidação.
- **Papel na arquitetura**: fonte de verdade para tokens/evidências —
  qualquer token novo (`--type-*`, `--neon-*`, `--glass-*`) deve ser
  validado contra `tokens.mjs`/`TOKEN-AUDIT.md`.

---

## 2. Inventário de artefatos de preservação

| Artefato | Caminho | Estado |
|---|---|---|
| Aurora Glass v3 (patch+arquivos+manifesto) | `D:\PRESERVACAO\AURORA-GLASS-V3\` | ✅ Manifesto SHA-256 verificado 100% (2026-11-27) |
| Frente V2.1 (23 arquivos) | `D:\PRESERVACAO\V2-OUTRA-FRENTE\` | ✅ Manifesto SHA-256 verificado 100% |
| Snapshot integral do working tree | commit `d3ccc717fc` | ✅ commit existe |
| Bundle de todas as refs | `D:\PRESERVACAO\todas-refs-20261127.bundle` | ✅ presente (não auditado linha a linha) |
| Checkout principal preservado | `D:\PRESERVACAO\checkout-principal-20261126\` | ✅ presente |
| Docs de consolidação | `D:\PRESERVACAO\CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md` + `.agents/handoffs/CONSOLIDACAO-IDENTIDADE-VISUAL-UNIFICADA.md` | ✅ idênticos |

**Não declarado sem comprovação**: acesso ao Google Drive (MCP
`google-workspace` falhou 2× em `list_tools` nesta sessão) e aos
repositórios `MaarkssDN/Land-page` e `BIRTHUB-360-AI-OPERATIONS-CENTER`
não foi re-verificado nesta missão — o conteúdo relevante já está
incorporado via `FONTE-DE-VERDADE.md` (errata V2.1 documenta o N1 em
`mission-06/n1-final` commit `0d08b31`).

---

## 3. Verificação das referências Git citadas

| Referência | Tipo | Verificação 2026-11-27 |
|---|---|---|
| `feat/squad-100-criacao-20261125` @ `8b4d92729e` | branch local | ✅ HEAD da worktree principal; base exata do Aurora |
| `d3ccc717fc` | commit snapshot | ✅ "preservacao(checkout): snapshot integral do working tree 2026-11-26" |
| `564844ee44a23dd0fffc994b180779550295336a` | commit | ✅ HEAD de `integracao/onda-8` (worktree `D:/Github/Birthub-360-resgate-worktrees`) |
| `c05b219beea457ace70ce79b41417426ac20de17` | commit | ✅ ancestral de `integracao/onda-3-dem20261123` (parecer Silas a11y) |
| `64c0a174778a2dfe717e42f24e0a18aecbb983bf` | commit | ✅ ancestral de `agente/33-componentes-base` (Lote 02 V2) |
| `integracao/onda-3-dem20261123` | branch local | ✅ existe |
| `integracao/onda-8` | branch local | ✅ existe; contem feature-flags resilientes + E2E V1/V2 opt-in |
| `agente/33-componentes-base` | branch local | ✅ existe (worktree Antigravity `reconstruct_ux_ui_system`) |
| `feat/squad-100-criacao-20261125` | branch | ✅ branch de trabalho atual |
| PRs #541, #545, #546, #547 | GitHub | ⏳ não re-verificados nesta sessão (fora do escopo forense local; registrar na Etapa 05) |

**Amostra de worktrees ativas**: ~120 worktrees listadas
(`git worktree list`), incluindo `squads/squad-30/wt-32` (UI states),
`wt-coord`/`wt-integracao` por squad, `dem-20261123-*`, `handoff-*`,
Antigravity `.gemini/antigravity/worktrees/*`. **Nenhuma deve ser
alterada por esta operação.**

---

## 4. Matriz de sobreposição entre agentes e squads

| Frente | Squads/Agentes envolvidos | Sobreposição com a missão unificada |
|---|---|---|
| Aurora Glass v3.x | Squad 30 (Violeta coord.; 31 Noa shell, 32 Ema estados, 33 Célia DS, 34 Ari a11y, 35 Mia motion, 39 Tina marca) + execução Devin | Núcleo — vira a camada de superfície oficial |
| Identidade V2.1 / Design Premium V2 | Squad 30 v2 (runs 31–38), Agente 33/Célia (componentes-base), Agente 03/33 (tokens) | Risco de sistema paralelo — reconciliar/aposentar |
| Design System Lotes 01–03 | Agente 33 (Célia) dono de tokens/componentes; evidência `design-system-guide/` | Fonte de verdade de tokens e evidências |
| Feature flags `design.*` | `integracao/onda-8` (Squad Git + endurecimento SSR/WebStorage) | Infra de rollout — reconciliar com flags locais |
| Acessibilidade das candidatas | Agente 34/Ari + candidato `c05b219bee` (parecer Silas) | Correções a preservar e integrar |
| Auditoria independente | Agente 09/Silas + Squad 100 (Catarina coord.) | Gate final — NO-GO até parecer |
| Mobile/Capacitor | Squad 80 (Navi coord.; 86 Alana mobile UI) | Etapa 08 do roadmap |
| Landing/Auth (comercial) | Squad 30 (36 Léo landing), Squad 90 (96 Nera auth) | Etapa 07 com checkpoints específicos |

**Duplicidades a eliminar**: três gerações de UI (V1 primitivos,
`ui/v2`, Aurora Glass) + dois arquivos de feature flags divergentes
(worktree atual × `integracao/onda-8`) + múltiplos CSS de identidade
(`official-identity.css`, `globals.css`, `design-v2.css`,
`aurora-glass.css`, `motion-v2.css`).

---

## 5. Matriz de arquivos — exclusivos e divergentes

| Arquivo(s) | Estado | Classificação preliminar |
|---|---|---|
| `src/styles/aurora-glass.css` | untracked (21 arquivos Aurora) | **Aprimorar** → vira camada oficial de superfícies (v3.2) |
| `src/components/icons/Icon3D.tsx` | untracked | **Aprimorar** → biblioteca Icon3D v3.2 |
| `src/components/ui/v2/*`, `states/v2/*`, `charts/v2/*`, `onboarding/v2/*`, `layout/v2/SidebarV2.tsx`, `features/landing/v2/Landing360V2.tsx` | untracked + commitados em `agente/33-componentes-base` (`64c0a17477`) | **Reconciliar** — migrar tokens ou aposentar; proibido paralelo |
| `src/styles/design-v2.css`, `src/styles/motion-v2.css`, `src/lib/motion-v2.ts` | untracked | **Reconciliar** — fundir motion v2 no Motion System único |
| `src/config/feature-flags.ts` | untracked (versão ANTIGA, sem safe-storage) × versão endurecida em `integracao/onda-8` | **Substituir** pela versão de `integracao/onda-8` + evolução p/ flags unificadas |
| `src/components/ui/*` (15 primitivos) | tracked, modificados pelo Aurora | **Preservar+Aprimorar** — já consomem `.aurora-glass*` |
| `src/components/layout/*` (AppTopbar, MainLayout, ModuleRail, ModuleNavPanel) | tracked, modificados pelo Aurora | **Preservar+Aprimorar** |
| `src/components/feedback/*` (ErrorState, LoadingState, StaleDataIndicator) | untracked (nova frente de estados) | **Reconciliar** com `states/v2` — escolher UM conjunto |
| `src/components/kpi/`, `src/components/a11y/`, `src/components/motion/Reveal.tsx` | untracked | **Reconciliar** — avaliar se duplicam v2/Aurora |
| `tests/unit/components/ui/v2.a11y.test.tsx` | untracked | **Reconciliar** — teste deve cobrir o DS final, não o paralelo |
| `identidade-visual/birthhub360/tokens/birthhub360.css` | tracked | **Fonte cromática oficial** — camada 1 da arquitetura |
| `public/design-lab/identidade-v2/FONTE-DE-VERDADE.md` | tracked | **Fonte de decisões** — imutável quanto a C02/C03/C04 |
| Paleta "Strategic Command Center" (Navy/Gold) em `.claude/CLAUDE.md`, `globals.css` | tracked/obsoleto | **Substituir/reconciliar** — convergir para Neon oficial |

---

## 6. Mapeamento das implementações aproveitáveis

| Implementação | Aproveitamento |
|---|---|
| `aurora-glass.css` (taxonomia de vidro, halos, scrim, fallbacks) | **Integral** — base da linguagem de superfícies v3.2 |
| `Icon3D.tsx` (CSS puro, tones, tilt, acessível) | **Integral + evolução** — translucidez, reflexo, :active, fallback |
| Neon-text "aveludado" (display/headings/KPIs) | **Integral** — resolve C04 sem perder identidade neon |
| Tokens canônicos `identidade-visual/birthhub360/tokens` | **Integral** — fonte cromática imutável |
| `design-system-guide/` (evidência: screenshots, tokens.json, compindex) | **Integral** — baseline de regressão visual e auditoria |
| `integracao/onda-8` feature-flags (safe localStorage, SSR, E2E opt-in) | **Integral** — base do gerenciamento de flags |
| `ui/v2`, `states/v2`, `charts/v2`, `onboarding/v2`, `motion-v2` | **Parcial** — estados, charts e onboarding têm valor; primitivos duplicados migram p/ Aurora ou aposentam |
| Correções a11y `c05b219bee` | **Integral** — preservar no merge |
| `documentacao-aplicacao/v2/` + `design-lab/identidade-v2/` | **Integral** — conteúdo documental para Brandbook/manuais |
| Lote 01 (gate contraste WCAG) `23f61c3f6b` | **Integral** — vira `verify:design-tokens` estendido |

---

## 7. Lacunas e bloqueios identificados

1. **Google Drive inacessível** nesta sessão (MCP falhou) — registro de
   continuidade e pasta `BIRTHUB 360 - IDENTIDADE UNIFICADA` ficam
   PENDENTES de sincronização.
2. **Working tree principal "suja"** — dezenas de arquivos de outras
   frentes misturados; isolamento obrigatório antes de qualquer edição.
3. **Divergência feature-flags** — versão local antiga × versão
   endurecida de `integracao/onda-8`.
4. **`agente/33-componentes-base` vs untracked V2** — possível divergência
   de conteúdo a resolver por hash antes do merge.
5. **Build não homologa v3.1** — evidência de build deve ser refeita na
   worktree isolada.
6. **Flags `design.*` majoritariamente inertes** — consumidores reais
   restritos a `App.tsx`/`MainLayout.tsx` (onda-8), `Landing360V2`,
   `motion-v2`; 10 flags sem wiring completo.
7. **Pendências técnicas herdadas**: erro `classList null`, bloqueadores
   de auth p/ QA visual, `tsx` module-init, fixtures de teste.
