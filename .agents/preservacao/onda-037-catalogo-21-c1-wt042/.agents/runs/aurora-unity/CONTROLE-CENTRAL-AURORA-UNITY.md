# CONTROLE CENTRAL DE EXECUÇÃO — AURORA UNITY (B360-MISSAO-AURORA-001)

- **Orquestrador:** Agente 00 — Astra (Antigravity Swarm Coordinator, conv `99452753-189d-4363-944f-d7e7cd96cc75`)
- **Repositório oficial:** `D:\Github\Birthub-360` (checkout sujo preservado — intocável)
- **Worktree de integração:** `C:\Users\Marcelo\.gemini\antigravity\worktrees\onda-025-limpo\aurora_unity_unification` (branch `aurora_unity_unification`, alvo base `origin/main` @ `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3`)
- **Lock exclusivo ativo:** `D:\Github\Birthub-360\.agents\MISSAO_ATIVA-AURORA-UNITY.md`
- **Data/hora atualização:** 2026-12-04T18:03-03:00
- **NO-GO Global:** **VIGENTE** (proibido merge na `main`, push remoto, deploy, publicação ou exclusão destrutiva).

---

## 1. Status Global das 14 Ondas

| Onda | Fase | Modo | Slots | Gate de Entrada | Status | SHA Base / Auditado | Parecer Silas (09) |
|---|---|---|---|---|---|---|---|
| **AU-O01** | Fase 0 — decisões e documentação | DOC | 4 | Escopo inicial + lock | **CONCLUÍDA (AUDITADA)** | `4a0c45071a` | `APROVADO_COM_RESSALVAS` (`09-AURORA-UNITY-AU-O01-2026-12-04.md`) |
| **AU-O02** | Fase 0.1 — baseline e inventário | LEITURA | 6 | AU-O01 + lock | **CONCLUÍDA (AUDITADA)** | `4a0c45071a` | `APROVADO_COM_RESSALVAS` (`09-AURORA-UNITY-AU-O02-2026-12-04.md`) + Errata §5 |
| **AU-O03** | Fase 1A — fundação de tokens | EXEC | 4 | **GATE A1 CONCEDIDO** (2026-12-04 17:41 -03, "AUTORIO A FASE 1" + `@[plugin:swarm]`) | **EM EXECUÇÃO (SWARM)** | `1aaebb82bc` (`origin/main`) | Pendente pós-integração Tess |
| **AU-O04** | Fase 1B — tokens semânticos | EXEC | 4 | AU-O03 auditada + APIs estáveis | **AGUARDANDO AU-O03** | `1aaebb82bc` + delta O03 | Pendente |
| **AU-O05** | Fase 2 — contraste e cor | EXEC | 4 | Gate Fase 2 + AU-O04 auditada | **BLOQUEADA (Gate Fase 2)** | — | — |
| **AU-O06** | Fase 3A — tipografia | EXEC | 4 | AU-O05 auditada | **BLOQUEADA** | — | — |
| **AU-O07** | Fase 3B — geometria | EXEC | 4 | AU-O06 auditada + layout ownership | **BLOQUEADA** | — | — |
| **AU-O08** | Fase 4A — estados e contratos | EXEC | 4 | AU-O07 auditada | **BLOQUEADA** | — | — |
| **AU-O09** | Fase 4B — primitivos e migrações | EXEC | 5 | AU-O08 auditada | **BLOQUEADA** | — | — |
| **AU-O10** | Fase 5 — cards e superfícies | EXEC | 4 | AU-O09 auditada + decisão blob Aurora Glass | **BLOQUEADA** | — | — |
| **AU-O11** | Fase 6 — UX e fluxos | EXEC | 4 | AU-O10 auditada + alinhamento NEXUS PRIME | **BLOQUEADA** | — | — |
| **AU-O12** | Fase 7 — sweep a11y e motion | EXEC | 4 | AU-O11 auditada | **BLOQUEADA** | — | — |
| **AU-O13** | Fase 8 — verificação visual global | VALIDACAO | 3 | AU-O12 auditada | **BLOQUEADA** | — | — |
| **AU-O14** | Fase 9 — auditoria e homologação | VALIDACAO | 2 | AU-O13 concluída + SHA candidato | **BLOQUEADA** | — | — |

---

## 2. Itens e Decisões Classificados como BLOQUEADOS (Deliberação Humana)

Conforme regra inegociável da missão ("Classifique como BLOQUEADA qualquer tarefa que dependa de deliberação humana; não inventar conteúdo"):

1. **BLQ-AU-01 — Itens 8–10, 18 e 30 do checklist de 100 itens:** **BLOQUEADOS**. Nenhum conteúdo será inventado; nenhum slot de AU-O03/AU-O04 os reivindica. Reconciliação opera sobre os 95 itens mapeados por faixa em `S04-matriz-100-itens.md`.
2. **BLQ-AU-02 — Exclusão física de arquivos órfãos/duplicados (`components/tokens.ts`, `src/index.css`, `luxury-tokens.css`):** **BLOQUEADA** (depende de gate humano + alinhamento BIRTH ZERO). Em AU-O03-S01, `components/tokens.ts` é mantido como barril compatível sem exclusão.
3. **BLQ-AU-03 — Escolha do blob canônico de `aurora-glass.css` (dentre 4 linhagens: `d9be7e3b` v3.1 pura, `0b4ba800` v3.2, `bb43304a` reconciliada, `4ff4d58c` lote-5) e fusão de `design-v2.css`/`motion-v2.css`:** **BLOQUEADA** até deliberação humana específica. Em AU-O04-S04, `design-v2.css`/`motion-v2.css` são apenas avaliados documentalmente sem fusão automática.
4. **BLQ-AU-04 — Waivers ou afrouxamento de thresholds de CI/scanners:** **PROIBIDO / BLOQUEADO**. Em AU-O03-S04, o gate de `semanticTokensValidator` no CI opera em modo **fail-closed anti-regressão** sobre baseline medido auditável, sem criar waivers silenciosos nem desabilitar gates existentes.

---

## 3. Reconciliação de Ownership Vigente (`.agents/MATRIZ_PROPRIEDADE.md`)

A autoridade vigente é `.agents/MATRIZ_PROPRIEDADE.md` (revisão 2026-11-24); menções a "Agente 03 = estilos/UI" no texto introdutório do pacote são registradas como referência histórica v1.

### Alocação Exclusiva de Arquivos — Onda AU-O03 (Fase 1A)

| Slot | Agente Real (Roster 100) | Worker Swarm | Worktree Mode | Arquivos Exclusivos de Escrita (Disjuntos) |
|---|---|---|---|---|
| **Git/CI** | **94 — Tess** | `tess-94` | `inherit` (coordena worktree integração) | Operações Git, junction `node_modules`, `.github/workflows/**` (após handoff S04), commits atômicos locais |
| **AU-O03-S01** | **34 — Ari** (Acessibilidade WCAG) | `ari-34-s01` | `share` | `src/lib/color-utils.ts`, `tests/unit/lib/color-utils.test.ts`, `src/features/voice-hub/components/design-system/tokens.ts`, `src/features/voice-hub/components/tokens.ts` (sem excluir), `src/features/voice-hub/components/tokens.test.ts`, `src/features/voice-hub/components/design-system/tokens.test.ts` |
| **AU-O03-S02** | **65 — Lena** (Voice Hub UI) | `lena-65-s02` | `share` | `src/features/voice-hub/{ui,components,pages}/**` **EXCETO** `tokens.ts`, `tokens.test.ts`, `design-system/tokens.ts` e `design-system/tokens.test.ts` (reservados ao S01). Inclui migração de imports `./tokens.js` → `./design-system/tokens.js` nos componentes tocados, hex→CSS vars, fontes/radius e easing/duração |
| **AU-O03-S03** | **33 — Célia** (Design System & Tokens) | `celia-33-s03` | `share` | Varredura/classificação de `[]` Tailwind sob `src/components/ui/**` e `src/styles/**` (exceto `semanticTokensValidator.ts` reservado ao S04) + artefato/mapa de migração por módulo em `.agents/runs/aurora-unity/AU-O03/S03-mapa-classes-arbitrarias.md` e validações de `@theme` |
| **AU-O03-S04** | **03 — Nina** (Testes Unitários & Arquitetura) | `nina-03-s04` | `share` | `src/components/ui/semanticTokensValidator.ts` (co-autorizado com 33), `scripts/ci/check-semantic-tokens.ts` (ou equivalente em `tests/architecture/`), `tests/unit/components/ui/semanticTokensValidator.test.ts`, baseline datado e proposta de job CI fail-closed para `tess-94` aplicar em `.github/workflows/` |
| **Auditoria** | **09 — Silas** (Auditor Independente) | `silas-09` | `inherit` (somente leitura + parecer) | `D:\Github\Birthub-360\.agents\reviews\09-AURORA-UNITY-AU-O03-2026-12-04.md` |

---

## 4. Checkpoints de Qualidade e Segurança Obrigatórios por Onda EXEC

1. `tsc --noEmit` (Typecheck)
2. `biome lint` / `biome check` nos arquivos alterados e escopo
3. `vitest run` (Testes unitários específicos + regressão)
4. `gitleaks` (Secret scan sobre commits/diffs)
5. `SonarQube` / `Trivy` / `CodeQL`: verificação real de disponibilidade no ambiente; registro honesto `PASS` / `FAIL` / `BLOQUEADO` (jamais inventar verde para binários ausentes: `trivy` e `sonar-scanner` verificados como `NOT_IN_PATH` no host Windows em 2026-12-04T17:48-03:00).
6. Parecer independente do **Agente 09 — Silas** vinculado ao SHA exato integrado por **Agente 94 — Tess**.
