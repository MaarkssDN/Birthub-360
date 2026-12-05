# AU-O01-S04 · Matriz de Rastreabilidade — 100 Itens AURORA UNITY

- **Slot:** AU-O01-S04 — Governança e rastreabilidade (executor real: **01 — Ória**)
- **Missão:** B360-MISSAO-AURORA-UNITY-001 (pacote `B360-MISSAO-AURORA-001`)
- **Onda:** AU-O01 (Fase 0 — decisões e documentação) · **Modo: DOC**
- **Base:** checkout `onda-037-catalogo-21-c1` @ `4a0c45071a92fa4abe3e960ae00a64c83369c59a` (worktree suja de outras missões — não tocada)
- **Data:** 2026-12-04
- **Fontes primárias usadas:**
  - `06_RASTREABILIDADE_ITENS_AURORA.txt` (pacote) — mapa preliminar por faixas de IDs
  - `03_MATRIZ_DE_ONDAS_E_COBERTURA.txt` (pacote) — atribuição item→slot/onda
  - `00_LEIA_PRIMEIRO.txt`, `01_AGENTE_00_MESTRE.txt`, `02_GOVERNANCA_E_GATES.txt`
- **LIMITAÇÃO DECLARADA (fato):** o checklist original de 100 itens **não existe como arquivo enumerado** no repo nem no pacote. O pacote contém apenas o mapa por faixas do arquivo `06`. Portanto: (a) a descrição por item individual é **NÃO VERIFICADA** contra a fonte original; (b) a atribuição onda→item abaixo deriva do mapa `06` + slots de `03`; (c) itens 8–10, 18 e 30 **não têm slot atribuído em nenhuma onda** — ver `S04-lacunas` no handoff e seção 4 deste documento.

## 1. Status globais aplicáveis

Todos os 100 itens estão **PENDENTES**: Fase 1 (primeira onda EXEC, AU-O03) exige **GATE A1 = autorização humana expressa** (`.agents/MISSAO_ATIVA-AURORA-UNITY.md` §Gates). Nenhum item pode ser declarado concluído nesta fase — inclusive os marcados `[x]` em checklists históricos de sessões (ver §3).

Legenda de status por item:
- `MAPEADO` — faixa atribuída a slot/onda no pacote; descrição herdada do mapa `06` (fidelidade ao item original: NÃO VERIFICADA)
- `LACUNA` — sem slot atribuído; conteúdo original não localizado
- `PRE-EVIDÊNCIA` — existe trabalho/evidência prévia no repo relacionada ao tema (não é conclusão do item)

## 2. Matriz item → onda/slot → status → evidência

| Itens | Tema (mapa `06`) | Onda/Slot (pacote `03`) | Status | Evidência / fonte real localizada |
|---|---|---|---|---|
| 1–2 | Tokens TS duplicados / utilitários WCAG | AU-O03-S01 | MAPEADO · PENDENTE (GATE A1) | **Confirmado:** `src/features/voice-hub/components/tokens.ts` e `src/features/voice-hub/components/design-system/tokens.ts` existem (duplicatas); `docs/design/TOKEN-AUDIT.md` documenta duplicação byte-a-byte (318 linhas) e recomenda `src/lib/color-utils.ts` — **que não existe** no HEAD. |
| 3–7 | Voice Hub (hex→CSS vars, fontes/radius, easing, estados) | AU-O03-S02 | MAPEADO · PENDENTE | Voice Hub ativo em `src/features/voice-hub/`; audit prévio em `docs/design/TOKEN-AUDIT.md`. |
| 8–10 | **NÃO DETALHADOS na conversa** | **NENHUM** | **LACUNA** | Ver §4. |
| 11 | Classes arbitrárias Tailwind | AU-O03-S03 | MAPEADO · PENDENTE | `src/components/ui/semanticTokensValidator.ts` existe com `auditTailwindArbitraryClasses()` (regex de classes `bg-[#…]`/`p-[Npx]`); referenciado por `tests/unit/onda4And5Complete.test.tsx:24`. Checklist histórico ONDA-4 marcou `[x]` ("Eliminação de classes arbitrárias…" — sessão em `Desktop/Sessoes-Analise/lush-honey.md` ~L41996), mas **checkbox de sessão ≠ prova**; varredura real pendente em AU-O02. |
| 12–16 | Tokens semânticos (sync/stale/offline, densidades) | AU-O04-S01 (+S02 para z-index/portais) | MAPEADO · PENDENTE | `src/styles/globals.css` tem tokens `--bg/--surface/--ink/--brand…`; `official-identity.css` mapeia legados→canônicos (auditoria `identidade-visual/v2/01-auditoria/inventario-identidade.md` §C). |
| 17 | `semanticTokensValidator` no CI | AU-O03-S04 | MAPEADO · PENDENTE | Arquivo existe (acima). **NÃO VERIFICADO:** integração CI fail-closed — não localizado workflow dedicado; verificar `.github/workflows/` em AU-O02-S06/AU-O03-S04. |
| 18 | **NÃO DETALHADO** | **NENHUM** | **LACUNA** | Ver §4. |
| 19–20 | Motion / z-index | AU-O04-S02 (z-index/portais), AU-O04-S03 (duração/easing/Framer) | MAPEADO · PENDENTE | `src/lib/motion.ts` existe (573 linhas, easings/durações/variants/hooks reduced-motion — audit inventário §C). `design-v2.css`/`motion-v2.css` **NÃO existem** no repo com esses nomes; equivalentes prováveis: `identidade-visual/v2/03-design-system/tokens/birthhub360-v2.css` e `public/design-lab/identidade-v2/04-motion-system/tokens/motion.css` — **divergência de nomenclatura a resolver por AU-O01-S01**. |
| 21–24, 29 | Contraste, variantes `*-active`, badges | AU-O05-S01 | MAPEADO · PENDENTE | `src/components/ui/Badge.tsx`, `Badge.stories.tsx` existem; overrides AA light em `official-identity.css` (audit §C). |
| 25–28, 35 | Glows/gradientes, forced-colors | AU-O05-S03 | MAPEADO · PENDENTE | Gradientes `--grad-*`/`--glow-*` documentados em `identidade-visual/brand-system/08-GUIAS-DE-IMPLEMENTACAO/checklist-de-qualidade.md` §1. |
| 30 | **NÃO DETALHADO explicitamente na sequência** | **NENHUM** | **LACUNA** | Ver §4. |
| 31–34 | Badges distinguíveis, `moduleThemes` anti-rainbow, charts/legenda | AU-O05-S02 | MAPEADO · PENDENTE | `moduleThemes` referenciado em `src/components/layout/MainLayout.tsx`, `ModuleNavPanel.tsx`, `src/features/home/CentralModulesHome*.tsx` (grep). Charts: Recharts+ECharts (audit MODERNIZACAO-UI-ONDA-A §1). |
| 36–40 | Fontes (Sora/Inter/IBM Plex Mono) e escala | AU-O06-S01 (display), S02 (Inter), S03 (mono), S04 parcial | MAPEADO · PENDENTE | `@font-face` self-hosted em `public/fonts/` via `globals.css` (audit §C); divergências documentais em `docs/design/BIRTHHUB-360-DESIGN-LANGUAGE.md` (Plus Jakarta/JetBrains — desatualizado). |
| 41–45 | Wrapping / text-wrap / truncamento | AU-O06-S04 | MAPEADO · PENDENTE | Sem evidência prévia localizada; depende de baseline AU-O02-S04. |
| 46–55 | Geometria (sidebar, radius/spacing, page header, safe areas) | AU-O07-S01..S04 | MAPEADO · PENDENTE | `src/components/layout/` com shells concorrentes (`Sidebar`, `FuturisticSidebar`, `MainLayout`, `FloatingDock`…) — débito documentado em `docs/design/MODERNIZACAO-UI-ONDA-A.md` §1.3 e inventário §E. |
| 56, 67–69 | Popovers/toast/theme toggle | AU-O09-S04 (popover/toast), AU-O09-S05 (theme toggle) | MAPEADO · PENDENTE | `Toaster.tsx`+`lib/toast.ts`, `ThemeSwitcher.tsx`, `ThemeContext` (voice-hub design-system) existem; implementações próprias, sem `sonner`/`cmdk` (audit §1). |
| 57–58 | Primitivos duplicados (Input/CyberInput; Modal/Dialog/Drawer) | AU-O08-S03 (Input), AU-O08-S04 (Modal/Dialog/Drawer) | MAPEADO · PENDENTE | `Input.tsx`, `CyberInput.tsx`, `Modal.tsx`, `Dialog.tsx`, `Drawer.tsx`, `BottomSheet.tsx`, `ConfirmDialog.tsx` coexistem em `src/components/ui/` (listagem real, 97 arquivos). |
| 59–62, 70 | Card/KPI/Table/Button/IconButton | AU-O09-S01..S03 | MAPEADO · PENDENTE | `Card.tsx`, `KpiCard.tsx`, `Table.tsx`, `Button.tsx`, `IconButton.tsx`, `AuroraButton.tsx` existem (listagem real). |
| 63–66 | Quatro estados (Loading/Empty/Error/Stale) | AU-O08-S01 (Empty/Error), AU-O08-S02 (Loading/Stale) | MAPEADO · PENDENTE | **`src/components/feedback/` contém hoje apenas `EmptyState.tsx`** — Error/Loading/Stale residem em `src/components/ui/` (`Skeleton.tsx`, `ErrorBoundary.tsx`, `OperationalStateContainer.tsx`, `BlockedState.tsx`); consolidação é o escopo do item. Regra dos 4 estados em `DESIGN.md` §estados e PRODUCT.md. |
| 71–78 | Cards/superfícies (cards operacionais, KPI, integração/agentes, transparência/halos) | AU-O10-S01..S04 | MAPEADO · PENDENTE | Aurora Glass v3.1: handoffs `.agents/handoffs/*aurora-glass*` e `RELATORIO-ENCERRAMENTO-AURORA-GLASS-20261127.txt`; inventário `.agents/handoffs/00-para-humano-aurora-glass-inventario-onde-0-20261128.md`. NÃO VERIFICADO: conteúdo integral do inventário (não lido integralmente nesta sessão). |
| 79–88 | UX e fluxos (onboarding, ⌘K, erros de API/formulários, bulk ops/undo, notificações/offline) | AU-O11-S01..S04 | MAPEADO · PENDENTE | `CommandPalette.tsx`, `src/features/onboarding/`, `src/features/notifications/` existem; auditoria prévia em CHECKLIST-ONDAS ONDA-010/013. |
| 89–95 | Acessibilidade (teclado/foco, contraste, forced-colors, semântica/leitores) | AU-O12-S01 (teclado/foco), S02 (contraste/forced-colors), S04 (semântica) | MAPEADO · PENDENTE | axe/`@axe-core/playwright` configurados (audit §1, ONDA-010-T07 via CI run 46196444714); `src/components/a11y/` é propriedade do Agente 34. |
| 96–98 | Motion residual / reduced-motion / semântica dinâmica | AU-O12-S03 (reduced-motion), S04 (semântica) | MAPEADO · PENDENTE | `src/lib/motion.ts` tem hooks `useReducedMotion` e `MotionConfig reducedMotion="user"` (audit §C); `useReducedMotion` duplicado em voice-hub (`components/useReducedMotion.ts` e `design-system/useReducedMotion.ts`) — candidato a item correlato de deduplicação. |
| 99 | Verificação visual global / paridade rotas | AU-O13-S01 | MAPEADO · PENDENTE | Baselines visuais Playwright existem (`e2e/visual*.spec.ts`, snapshots); CHECKLIST-ONDAS ONDA-003-T06 registra 14 PNGs reclassificados. |
| 100 | DoD / aceite final | AU-O13-S02 (+ reconciliação final em AU-O14-S01/S02) | MAPEADO · PENDENTE | Este documento + matriz de aceite `S04-matriz-aceite-e-gate-fase1.md` são o embrião; `docs/DEFINITION_OF_DONE.md` e `docs/orchestration/PROTOCOLO_QUALIDADE_E_ACEITE.md` são as fontes de DoD vigente. |

## 3. Cruzamento com trabalhos equivalentes já existentes (fato)

| Trabalho | Local | Relação com os 100 itens |
|---|---|---|
| Checklist de Qualidade de Identidade | `identidade-visual/brand-system/08-GUIAS-DE-IMPLEMENTACAO/checklist-de-qualidade.md` | ~50 verificações em 9 seções — **checklist real de aceite de identidade**, mas NÃO é o checklist de 100 itens; usar como insumo de critérios em AU-O13-S02. |
| Auditoria de identidade V2 (DEM-20261113-004) | `identidade-visual/v2/01-auditoria/*`, `06-matriz/matriz-conformidade-final.md`, `07-relatorio-00/relatorio-mestre.md` | Matriz de conformidade (~26 checagens automáticas aprovadas em `public/design-lab/identidade-v2/06-conformidade/resultado.json`); cobre paleta/tipografia/motion/personagens — **parcialmente sobreposta** aos itens 12–40, 89–98. Status V2: RASCUNHO não homologado. |
| Pacote V2 em `public/design-lab/identidade-v2/` | `10-aceite/matriz-requisitos.json`, `FONTE-DE-VERDADE.md` (V2.1, errata N1) | Matriz de requisitos do pacote V2 + decisões humanas H-01..H-14 em `09-decisoes-humanas/` — insumo direto para AU-O01-S01/S02/S03. |
| Token audit voice-hub | `docs/design/TOKEN-AUDIT.md` (2026-09-30) | Origem provável dos itens 1–2, 11, 17 e parte de 3–7. |
| Modernização UI Onda A–G | `docs/design/MODERNIZACAO-UI-ONDA-A.md` + pareceres `.agents/reviews/24-aprovacao-onda-ui-*.md` | Plano de ondas A–G já executado parcialmente (onda-ui-a..g com aprovações do Agente 24); **trabalho equivalente anterior** — reconciliar para não duplicar (AGENTS.md §34). |
| Inventário visual | `.agents/VISUAL_ARCHITECTURE_INVENTORY.md`, `.agents/VISUAL_REGRESSION_REPORT.md`, `.agents/FRONTEND_DESIGN_RECONSTRUCTION_REPORT.md`, `docs/design/TOKEN-AUDIT.md` | Insumos de baseline para AU-O02. |
| Aurora Glass v3.1 | `.agents/handoffs/00-para-humano-aurora-glass-*`, `02-para-humano-aurora-glass-onde-1-*`, `RELATORIO-ENCERRAMENTO-AURORA-GLASS-20261127.txt` | Preservação de identidade — relevante aos itens 71–78 e ao gate de paridade. |

## 4. Lacunas 8–10, 18 e 30 — o que se sabe e o que falta

**Fato:** nenhum slot de nenhuma onda AU-O01..AU-O14 cobre os itens 8, 9, 10, 18 e 30 (verificado em `03_MATRIZ_DE_ONDAS_E_COBERTURA.txt` — busca por "itens 8/18/30" retorna apenas a declaração de não-detalhamento). O mapa `06` declara explicitamente "NÃO DETALHADOS, localizar fonte".

**Fontes consultadas sem resultado:**
- Pacote `BIRTHUB360_AURORA_UNITY_PROMPTS` (todos os TXT raiz + `ONDAS/AU-O01..O14`) — só o mapa `06` menciona esses IDs.
- Repo `D:\Github\Birthub-360` no SHA `4a0c45071a` — buscas por "checklist 100", "100 itens", `semanticTokensValidator` (achado, mas não é checklist), `design-v2.css`/`motion-v2.css` (ausentes).
- Desktop: `PROMPT ORIGINAL.txt` (retrospectiva de sessões — não contém o checklist), `Sessoes-Analise/` (43 sessões exportadas até 02/12 — nenhuma contém a lista enumerada de 100 itens de modernização visual), `NEXUS-PRIME-*.md` (100 planos de outra missão), `PROXIMOS-100-PLANOS-BIRTHUB360.md` (fonte NEXUS), `ARQUIVOS/DELIBERACOES-PENDENTES-V3.md` (ConductorX — não relacionado).

**Hipótese (não verificada):** o checklist de 100 itens existe apenas na conversa original que originou o pacote AURORA UNITY (provavelmente sessão web/Devin não exportada para os locais verificados). Os itens 8–10 provavelmente se situam entre "Voice Hub (3–7)" e "classes arbitrárias (11)" — hipótese baseada em adjacência numérica, **sem evidência**; pode ser sobre tokens/componentes intermediários.

**Ação necessária (humano/00):**
1. Fornecer o texto integral do checklist original (ou a sessão que o contém) para enumeração item a item — **pré-requisito do GATE A1** (AU-O03), conforme `06`: "Antes de iniciar Fase 1, enumerar TODOS os 100 IDs individualmente com descrição real e dono".
2. Alternativa: autorizar formalmente a **reconciliação por faixas** (95 itens mapeados + 5 lacunas registradas como exceção documentada), com os 5 itens bloqueando apenas os slots que os tocariam — o que hoje é **nenhum slot**, portanto não bloqueia nenhuma onda, mas viola a regra "não considerar itens não detalhados concluídos" e impede fechar a matriz 1–100 em AU-O14-S01 sem ressalva.
3. Enquanto isso: **nenhum item 8–10/18/30 pode ser implementado** — e felizmente nenhum slot os reivindica, então não há risco de implementação sem escopo.

## 5. Contagem de cobertura (T07)

| Categoria | Qtd | Itens |
|---|---|---|
| Mapeados a onda/slot (faixa) | **95** | todos exceto 8,9,10,18,30 |
| Lacuna sem slot | **5** | 8, 9, 10, 18, 30 |
| Descrição individual verificada contra fonte original | **0** | fonte enumerada não localizada |
| Com pré-evidência de trabalho anterior | ~30 (faixas 1–7, 11, 17, 19–20, 31–35, 36–40, 46–55, 63–69, 71–78, 89–98) | ver §2 |

**Riscos:** (a) faixas podem não corresponder 1:1 aos itens reais — a numeração veio do mapa, não do checklist; (b) itens "mapeados" podem estar mal atribuídos se a conversa original numerou diferente; (c) checkboxes `[x]` de sessões históricas (ex.: ONDA-4) não são evidência de conclusão — tratados como NÃO VERIFICADO.

**Limitações do modo DOC:** nenhum teste, build, lint ou scanner foi executado (não aplicável — zero alteração de código); verificações foram `read`/`ls`/`grep`/`git status|rev-parse|log` somente.
