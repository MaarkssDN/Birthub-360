# 03-E — RECONCILIAÇÃO FORENSE DO SISTEMA V2 (Etapa 03)

**Data**: 2026-11-28 · **Branch auditada**: `feat/squad-100-criacao-20261125` @ `8b4d92729e`
**Worktree de integração**: `integracao/identidade-unificada` @ wt-01 (base `8b4d92729e` + commit Aurora `55846a1620`)
**Método**: diff por `git hash-object`/`git ls-tree` + leitura cruzada + grep de consumidores.
Subagente explorador + verificação manual dos hashes críticos pelo coordenador.

---

## 1. Veredito executivo

**Todo o conteúdo V2 já existe commitado em `integracao/onda-8` (HEAD `564844ee44`) — em versão igual ou superior à dos 23+ arquivos untracked da worktree principal.** Os untracked são duplicatas byte-quase-idênticas das versões de `integracao/onda-3-dem20261123`/`agente/33-componentes-base`, com **uma exceção relevante**: `src/config/feature-flags.ts` untracked é a versão **frágil** (auto-true em DEV + `localStorage` cru sem guarda SSR/`SecurityError`), enquanto onda-8 tem a versão **endurecida** com testes dedicados.

**Nenhuma versão precisa ser resgatada da worktree principal.** A fonte canônica do design-v2 passa a ser `integracao/onda-8`.

## 2. Evidência de hashes (verificada manualmente)

| Arquivo | untracked (main) | onda-3 / agente-33 | **onda-8 (canônica)** |
|---|---|---|---|
| `ui/v2/Button.tsx` | `db0291bd` | `db0291bd` | `b6d2e6cf` (difere — formato) |
| `ui/v2/Card.tsx` | `558d9fca` | `558d9fca` (33) | `ff662ee4` (difere) |
| `config/feature-flags.ts` | `40951197` **frágil** | `40951197` | `a24ce5f8` **endurecida** |
| `motion/Reveal.tsx` | `fcbc3c0a` | `fcbc3c0a` | `ebf769cc` (difere) |
| `lib/motion-v2.ts` | `b763ad2b` | `b763ad2b` | `383cbac0` (difere) |
| `styles/design-v2.css` | `884ca532` | `884ca532` | `208ea7a7` (difere) |

Padrão: untracked ≡ onda-3/agente-33; onda-8 diverge em **todos** os arquivos amostrados — coerente com o hardening + wiring descrito abaixo. Divergências amostradas são de formatação (quotes) + conteúdo real (flags, imports).

## 3. O que a onda-8 tem que a main NÃO tem

| Item | onda-8 | main (`feat/squad-100`) |
|---|---|---|
| `globals.css` | `@import "./design-v2.css"` + `"./motion-v2.css"` | **sem imports → CSS v2 é dead code** |
| `App.tsx` | wiring `isDesignV2Enabled`/`DESIGN_V2_FLAGS` + `lazy(Landing360V2)` + rotas `/` e `/welcome` com fallback V1 | ausente — Landing360V2 inalcançável |
| `MainLayout.tsx` | `SidebarV2` por flag + `SkipLink` (a11y) | ausente |
| `feature-flags.ts` | `getSafeLocalStorage()` try/catch + guarda `typeof window` (SSR-safe), fail-safe `false` | `import.meta.env.DEV → true` + localStorage cru |
| Testes | `tests/unit/config/feature-flags.unit.test.ts`, `tests/e2e/landing-v1-v2-optin.spec.ts` (3 specs: V1 default, V2 opt-in, fallback SecurityError) | ausentes |
| `states/v2`, `kpi/v2`, `charts/v2`, `onboarding/v2` | commitados, **zero consumidores** em qualquer árvore | untracked, zero consumidores |

## 4. Estado tracked na base `8b4d92729e` (wt-01)

- `src/components/feedback/EmptyState.tsx` e `src/components/motion/MotionWrapper.tsx` **já são tracked** (consumidos por `tests/unit/onda4And5Complete.test.tsx`).
- Todo o restante V2 está **ausente** da base — não é regressão, nunca foi commitado nela.
- `documentacao-aplicacao/v2/DESIGN-PREMIUM-V2.md` existe commitado na onda-8/onda-3.

## 5. Matriz de classificação (P/R/A/RC/M/S/D)

| Família | Classe | Decisão |
|---|---|---|
| `ui/v2/*` (Badge/Button/Card/Dialog/Input/index) | **RC** | Reconciliar: prova de equivalência Aurora × V2 antes de aposentar (D-02). Fonte: onda-8 |
| `states/v2/*` | **RC→Migrar** | Migrar tokens p/ Aurora; componentes sem consumidores — adotar só se a prova de equivalência justificar (D-02) |
| `charts/v2/*`, `onboarding/v2/*`, `kpi/v2/*` | **M/E** | Commitados na onda-8, zero consumidores — registrar como "adotados sem consumidores"; donos: Nara/38, Suri/37, Ema/32 |
| `layout/v2/SidebarV2.tsx` | **RC** | Reconciliar com `src/components/layout/**` (dono Agente 02) — wiring só existe na onda-8 |
| `landing/v2/Landing360V2.tsx` | **RC** | Checkpoint visual humano obrigatório (D-05); fonte: onda-8 |
| `styles/design-v2.css`, `motion-v2.css`, `lib/motion-v2.ts`, `motion/Reveal.tsx` | **S→L6** | Fundir no Motion System L6 (tokens `--dur-*`/`--ease-*` criados na Etapa 02); nunca fonte paralela |
| `config/feature-flags.ts` | **A (onda-8)** | Versão endurecida é estritamente superior; untracked é funcionalmente inferior (bug SecurityError + DEV auto-true) |
| `feedback/{ErrorState,LoadingState,StaleDataIndicator,index,__tests__}`, `a11y/*` | **A (onda-8)** | Consumidores reais (painéis settings onda-8, SkipLink no MainLayout onda-8, teste tracked) |
| Untracked `feature-flags.ts` e demais duplicatas | **D (descartáveis)** | Conteúdo integralmente coberto por commits existentes — descarte seguro SOMENTE após merge da reconciliação; preservação já existe em `D:\PRESERVACAO\V2-OUTRA-FRENTE\` |
| `design-system/handoff` | **—** | Branch não existe localmente; remoto a verificar pelo Squad Git (D-08) |

## 6. Decisões de destino (alinhadas a D-02/D-03)

1. **Fonte canônica V2 = `integracao/onda-8`** — não portar nada dos untracked.
2. **Namespace de flags**: novo namespace unificado (D-03) será implementado sobre a versão endurecida da onda-8 — as 10 flags `design.*` serão auditadas/substituídas na Etapa 05.
3. **Nada é commitado na `integracao/identidade-unificada` nesta etapa** — a reconciliação de componentes acontece quando a prova de equivalência (Etapa 03 completa / matriz 03) autorizar migração; até lá, V2 permanece "adotado, não ativado".
4. **Worktree principal**: os ~23 untracked V2 + `feature-flags.ts` frágil podem ser removidos da árvore de trabalho em operação de saneamento futura (Squad Git / preservação-faseada) — NÃO executar agora; a preservação em `D:\PRESERVACAO\V2-OUTRA-FRENTE\` já cobre.

## 7. Execução na wt-01 (atualização 2026-11-28 ~14h)

**Port seletivo já realizado** (sessão anterior, ver HISTORICO): 27 arquivos
de `564844ee44` (onda-8) portados para `integracao/identidade-unificada` —
`ui|states|charts|onboarding|kpi|layout/v2`, `Landing360V2`, `motion-v2.ts`,
`design-v2.css`/`motion-v2.css` (não importados), `Reveal.tsx`,
`feature-flags.ts` **endurecida**, `v2.a11y.test.tsx`.

**Correção de reconciliação aplicada nesta sessão**:
`charts/v2/chartThemeV2.ts` usava paleta "navy" obsoleta (Strategic Command
Center) com 9 hex literais → **reprovado pelo gate `verify:design-tokens`**
(o próprio ratchet funcionou). Reescrito importando do espelho TS canônico
`identidade-visual/birthhub360/tokens/birthhub360.ts` (BIRTHHUB_COLORS_DARK
+ BIRTHHUB_SEMANTICS_DARK): ciano/íris/sucesso/dourado/perigo oficiais,
zero hex literal. Gate PASS após correção.

**Gates wt-01 (pós-port + tokens L6)**:
- `verify:design-tokens` → **PASS** (3.191 hex congelados, 0 divergências)
- `biome lint` (23 arquivos portados) → limpo
- `npm run build` + `verify:pwa-precache` → **PASS** (296 entradas)
- `npm run typecheck` → em execução (disco lento; ~1h+)

## 8. Pendências da Etapa 03

- [x] Hashes confirmados manualmente (amostra representativa: Button, Card,
      feature-flags, Reveal, motion-v2, design-v2.css — untracked ≡ onda-3/33;
      onda-8 diverge = versão canônica endurecida)
- [x] `verify:design-tokens` implementado e enforcement comprovado
- [ ] Typecheck final (em curso)
- [ ] Prova de equivalência Aurora × V2 por componente (matriz doc 03)
- [ ] `@radix-ui/react-dialog` usado por `ui/v2/Dialog.tsx`/`Drawer.tsx` sem
      declaração em package.json (lacuna pré-existente também na onda-8 —
      resolver via npm install ou substituir por primitivo próprio)
- [ ] framer-motion diverge: base `^13.1.1` × onda-8 `^14.14.0` —
      `motion-v2.ts`/`Reveal.tsx` podem depender da v14; validar no typecheck
- [ ] Registrar donos dos módulos sem consumidores (states/v2→Ema/32,
      charts→Nara/38, onboarding→Suri/37)
