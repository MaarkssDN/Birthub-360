# HANDOFF 01 — Matriz de decisão · Onda 1 Aurora Glass (ilha V2, estados, intenções indeterminadas)

**De**: 00 — Astra (orquestrador da missão Aurora Glass) + evidência de subagente read-only
**Para**: Orquestrador Humano (decisão) · cópia 09 — Silas (ciência)
**Data**: 2026-11-28 · **Onda**: 1 — Fundação e Tokens
**Base**: `feat/squad-100-criacao-20261125` @ `8b4d92729e` · worktree `agente/30-aurora-glass-v32` (em preparação)

> Contexto: o Orquestrador Humano ordenou **preservar** a ilha V2, `feedback/` e
> `states/v2` nesta onda, e classificou `characters`/`hub`/iframes do
> SocialSelling como **intenção indeterminada — preservar até evidência**.
> Este documento entrega a matriz por arquivo pedida, com evidência de
> imports/rotas/testes, para decisão de reconciliação × remoção.

---

## PARTE A — Ilha V2 e código morto candidato

Veredito proposto por grupo (decisão é por ilha/grupo, não arquivo a arquivo —
ver achado 1 abaixo):

| Grupo | Arquivos | Importadores em `src/` | Rota/render | Testes | Veredito proposto |
|---|---|---|---|---|---|
| Primitivos V2 | `components/ui/v2/{Button,Badge,Card,Dialog,Input,index}` | só `landing/v2/Landing360V2` + `states/v2/*` | não | `tests/unit/components/ui/v2.a11y.test.tsx` | **INDECISO** — decisão acoplada à ilha inteira |
| Estados V2 | `components/states/v2/*` (5 arq.) | nenhum fora do próprio `index.ts` | não | nenhum | **INDECISO** (acoplado à ilha; usa `motion-v2.css` morto) |
| KPI V2 | `components/kpi/v2/KpiCardV2` | nenhum (importa `ui/v2/Card`, órfão) | não | nenhum | **INDECISO** |
| Charts V2 | `components/charts/v2/*` | nenhum (vivos são `components/charts/index.tsx`) | não | nenhum | **INDECISO** |
| Onboarding V2 | `components/onboarding/v2/*` | nenhum (vivo é `FirstStepsChecklist`) | não | nenhum | **INDECISO** |
| Layout V2 | `components/layout/v2/SidebarV2.tsx` | **nenhum — nem a ilha o consome** | não | nenhum | **INDECISO** — candidato mais fraco da ilha |
| Landing V2 | `features/landing/v2/Landing360V2.tsx` | **nenhum** — `App.tsx` usa `pages/Landing360.js` | **não — inalcançável** | nenhum | **INDECISO** — único consumidor de `ui/v2`+`Reveal`; docstring: "wiring da rota é handoff do Agente 31"; docs marcam "RC — checkpoint visual obrigatório" |
| Motion V2 | `components/motion/{Reveal,MotionWrapper}`, `lib/motion-v2.ts`, `styles/{design-v2,motion-v2}.css` | `Reveal` só por `Landing360V2`; `MotionWrapper` zero uso; CSS sem import | não | nenhum | **INDECISO** — `motion-v2.ts` é o único consumidor das 9 flags `design.*` (hoje 100% inertes) |
| Tokens lux/design-v2 | `styles/luxury-tokens.css` (só importado por `index.css`, que **não é carregado**), `styles/index.css` | nenhum caminho vivo | não | nenhum | **INDECISO** — `luxury-tokens.css` pode ser base de reconciliação L1–L4 (só `aurora-glass.css:429` usa `--lux-obsidian` com fallback); `index.css` é **REMOVER-CANDIDATO** (só duplica `globals.css` + regra `:focus-visible` já existente em `globals.css:1250`) |
| `components/feedback/*` (EmptyState, ErrorState, LoadingState, StaleDataIndicator, index) | — | **zero em `src/`** — 20+ features usam `components/ui/EmptyState.js` | não | `feedbackStates.test.tsx`, `onda4And5Complete.test.tsx` | **REMOVER-CANDIDATO** — sistema V1 de estados 100% paralelo, só testes o referenciam |
| `hooks/use-ui-state.ts` | — | nenhum | não | nenhum | **REMOVER-CANDIDATO** — docstring referencia `*StateV2` (mortos) |
| `components/layout/ThemeToggle.tsx` | — | nenhum (existe `ui/ThemeSwitcher` + toggles inline) | não | nenhum | **REMOVER-CANDIDATO** |
| `features/voice-hub/pages/Landing.tsx` + `components/landing/**` (13 arq.) | — | ninguém importa `Landing.tsx` — `App.tsx` usa `LandingInnovative.tsx` autocontido | não | `smoke.test.tsx` | **REMOVER-CANDIDATO** — landing legada substituída; só smoke test a compila |
| `features/hub/**` (HubScreen, widgets, APIs cliente, `hub-orbit.css`) | — | nenhum; `/hub` redireciona p/ `/app` (`App.tsx:139`) | não | 2 testes unitários de API | **REMOVER-CANDIDATO com ressalva** — backend `/api/agent/commercial-v3` está montado e vivo (`agent.routes.ts:489`); remover frontend não afeta API, mas perde o único cliente UI existente |
| `features/landing/components/landing360/**` (14 arq., ~191 hex) | — | cluster autocontido; `Landing360.tsx` NÃO os importa | não | nenhum | **INDECISO** — docs exigem "RC — checkpoint visual obrigatório" antes de alterar; candidato forte a remoção após checkpoint |
| `features/landing/pages/Landing360Impeccable.{tsx,css}` | — | nenhum — `App.tsx` monta `Landing360` | não | `Landing360Impeccable.test.tsx` | **INDECISO** — versão alternativa completa com teste; e2e confirma que produção usa `Landing360` |
| `features/landing/components/pillars/viewers/**` + `PillarRegistry` | `Landing360.tsx:78,2458` (rota VIVA `/`, `/welcome`, `/login`) | **sim** | sim | — | **MANTER — VIVO** (refuta suspeita do inventário Onda 0: é o modal de detalhe dos pilares em produção) |

### Achados estruturais

1. **A ilha V2 é um sistema fechado e autocontido**: o único ponto de
   entrada seria `Landing360V2`, que não tem rota nem importador. Toda a
   cadeia (`ui/v2` → `states/v2`/`kpi/v2`/`charts/v2`/`onboarding/v2` →
   `Reveal` → `motion-v2` → `feature-flags`) pende dela. A decisão correta
   é **uma só, pela ilha inteira** — remover arquivo a arquivo quebra a
   coerência do DS v2 que a onda-8 preservou deliberadamente
   (`identidade-unificada/01-DIAGNOSTICO-E-INVENTARIO.md:171`).
2. **`components/feedback/*` é o único sistema de estados paralelo
   realmente morto**: zero importadores em `src/`; o DS vivo de estados é
   `components/ui/EmptyState.tsx` (+ `states/v2`, morto). Só testes o
   referenciam.
3. **`pillars/viewers/*` NÃO é morto** — corrigir o inventário Onda 0
   (estava marcado "provável"). Cuidado ao podar `landing/`.
4. **CSS órfãos de token**: `index.css`, `luxury-tokens.css`,
   `design-v2.css`, `motion-v2.css` nunca são carregados por
   `main.tsx`/`index.html`. `index.css` é remoção segura; os demais estão
   acoplados à decisão da ilha V2 / reconciliação de tokens L1–L4.
5. **Flags `design.*`**: `motion-v2.ts` é o único consumidor — se a ilha
   morrer, as 9 flags ficam 100% inertes (confirmado; não há outro uso).

---

## PARTE B — Intenção indeterminada (preservar — evidência de classificação)

| Alvo | Evidência | Classificação |
|---|---|---|
| **`src/features/characters/**`** | Rota real oculta: `AppLayout.tsx:24-28` (lazy) + `:646` `<Route path="characters">`; comentário: "Galeria interna de personagens — deliberadamente sem entrada em TAB_META/Sidebar: acesso direto por URL autenticada apenas". Backend vivo `/api/agent/characters` (`agent.routes.ts:44-45,486`). `ModuleAgentWidget` (global, `MainLayout.tsx:90`) consome `characterCatalog`. Testes extensos (routes, catalog, gallery). | **Conteúdo intencional e vivo** — "Central de Personagens" do enxame; superfície oculta por design, não legado. Manter. |
| **`src/features/hub/**`** | `HubScreen` sem importador e sem rota (`/hub` → redirect `/app`, `App.tsx:139`). `hub-orbit.css` só por `HubScreen.tsx:27`. APIs cliente só por `CommercialAgentCellPanel` + 2 testes. Backend `hubTasks.service.ts` vivo (`routes.ts:228`). | **Dead code frontend comprovado** — mas backend commercial-v3 e hubTasks vivos. REMOVER-CANDIDATO com ressalva (ver Parte A). |
| **`SocialSellingHub.tsx` + iframes `/tools/social-selling/*.html`** | Rota viva `/social-selling` (`App.tsx:152-161`, `ProtectedRoute` + `RequireModuleAccess`). Os 3 HTMLs existem em `public/tools/social-selling/` e são servidos estaticamente (guard `/tools/*` coberto por testes). Rebranding intencional documentado; CLAUDE.md §13: "aplicações legadas embutidas por iframe". Substituição por React nativo é pendência formal M11-01. | **Funcionalidade real com UI legada** — MANTER-RECONCILIAR (trabalho planejado de substituição, não remoção nesta missão). |

---

## Decisões solicitadas ao Orquestrador Humano

1. **Ilha V2 inteira** (`ui/v2`, `states/v2`, `kpi/v2`, `charts/v2`,
   `onboarding/v2`, `layout/v2`, `Landing360V2`, `motion/*`,
   `lib/motion-v2`, `design-v2.css`, `motion-v2.css`):
   - (a) REMOVER tudo de uma vez;
   - (b) MANTER-RECONCILIAR (migrar tokens p/ Aurora em onda futura);
   - (c) MANTER congelado até `Landing360V2` ganhar rota (handoff Agente 31).
   - Recomendação do orquestrador: **(b)** se houver intenção de retomar a
     landing V2; **(a)** se a reconciliação já ocorreu via `Landing360` +
     Aurora (evidência sugere que sim — V2 nunca foi ligada).
2. **`components/feedback/*` + `hooks/use-ui-state.ts`**: autorizar remoção
   em onda futura (não nesta — preservados por determinação)?
3. **`index.css`, `ThemeToggle.tsx`, `voice-hub/pages/Landing.tsx` +
   `components/landing/*`**: autorizar remoção em onda futura?
4. **`features/hub/**`**: remover frontend mantendo backend, ou preservar
   até decisão sobre commercial-v3?
5. **`landing360/**` (14 arq.) e `Landing360Impeccable`**: gate de checkpoint
   visual humano antes de qualquer poda — confirmar que entram na Onda 3
   (Persuade), não em limpeza técnica.
6. **`luxury-tokens.css`**: reconciliar como fonte de tokens L3/L4 ou
   aposentar após migração dos `--type-*`/`--neon-*` para `aurora-glass.css`?

## Registro de exceções vigentes (Onda 1)

- **voice-hub**: exceção temporária — acesso bloqueado por 503; migração de
  `/landing-new` permanece na Onda 3; reavaliar antes de reabrir o Voice Hub.
- **Landing360 + login embutido**: fora de escopo da Onda 1; sujeitos a
  aprovação visual própria (Onda 3).
