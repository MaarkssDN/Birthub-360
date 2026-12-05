# PARECER 09-SILAS — CONSOLIDAÇÃO / PR #567 · `integracao/consolidacao-final` @ `04b6bd956b`

Auditor: Agente 09 — Silas. **Runtime da Auditoria: Claude (mesma família do executor; DEC-H06 não atendida; exceção autorizada pelo humano em 2026-12-03).** Critérios não afrouxados.
SHA auditado: `04b6bd956b05131af00de6986568ff40cf273118` (head do PR #567; merge de `origin/main` `1aaebb82bc`). **Verificação de árvore: `git rev-parse 04b6bd956b^{tree}` = `404667b3c4^{tree}` = `81b682cf228d5ca92992d866ee853ec77b2a58db` — conteúdo idêntico ao de `404667b3c4`** (o bump cross-spawn 7.1.2 da main já estava no lockfile; `git diff --shortstat` vazio). Logo, tudo o que foi medido em `404667b3c4` vale integralmente. Este parecer **substitui** `09-parecer-CONSOLIDACAO-404667b3c4-20261204.md` para o SHA final e fecha a ressalva P1 (e2e).
Pendente fora do PR: a Tess tem 2 commits de workflow locais sem push (`7d8db1e370` nome de branch, `33ebc5ab45` schemathesis); push muda o SHA ⇒ nova declaração de delta/parecer.

## Cadeia e evidências
Cadeia de deltas (todos verificados por `git diff`): `3970593f59` → `929b93d223` (só `sonar-project.properties`) → `bd07f6c857`/`f8bca79294` (só `tests/integration/*`) → `ac980eea17` (config/testes de CI Sonar; 42/42) → `404667b3c4` (1 teste) → `04b6bd956b` (mesma árvore).
| Gate | SHA medido | Resultado |
|---|---|---|
| tsc 0 · lint 0 · hotspots 0 · lint:architecture 0 violações · coverage/baseline · security 40/40 · security:gate · build · gitleaks (2 FP no `.gitleaksignore`) | `3970593f59` | verde; aplicável (deltas sem código de produto) |
| Unit completa (4 fatias, 1 worker) | `3970593f59` | **8.822 ok, 0 falhas, 1 pulado** |
| `test:integration` completo (Postgres 17 real, banco isolado, migrate+bootstrap, 1 worker) | `f8bca79294` (+ arquivo corrigido em `404667b3c4`) | 853 ok; a única falha (bitrix inbound) corrigida: **5/5** em `404667b3c4` |
| **`test:e2e` (Playwright/Chromium, `npm run test:e2e`)** — banco isolado `audit09_e2e_test`, Redis db 8, PORT 3000, `COMMERCIAL_V3_LLM_STUB=true`, build `exit 0`, 1 worker | `404667b3c4` (= `04b6bd956b`) | **165 testes: 137 passaram, 27 falharam, 1 pulado** (25,4 min). Evidência: `.agents/runs/20261204-evidencia-09-claude-e2e-404667b3c4.md` |
| Baseline e2e dos arquivos falhos na `origin/main` `057b25f44a` (build próprio, mesmo ambiente) | main | **os MESMOS 27 testes falham** (35 passaram nos 5 arquivos); lista por `spec:linha` idêntica à do alvo |
| `npm audit` | `3970593f59` | 2 HIGH (tar, DOMPurify) pré-existentes (versões idênticas à main) |

## e2e — as 27 falhas são PRÉ-EXISTENTES (não regressão da consolidação)
| Spec | Falhas | Causa raiz (evidência) | Natureza |
|---|---|---|---|
| `landing-modular` | 3 | `locator('.b360-hero-title')`, `.b360-topnav a`, `.b360-bento-grid .b360-feature-card` → "element(s) not found"/count 0 | spec desatualizado frente à landing atual (markup `.b360-*` legado não é renderizado) — teste |
| `landing-regeneration-v4` | 2 | `.b360-hero-title` não encontrado | idem |
| `phase05-homologation` | 19 | `.b360-feature-card`/`.b360-pillar-badge`, `button[aria-label*="modo"]` não encontrados; timeouts em `scrollIntoViewIfNeeded` | idem (mesma família de seletores legados) |
| `accessibility` (boas-vindas) | 1 | axe `color-contrast` serious, 13 ocorrências | PRODUTO (a11y) — pré-existente na main |
| `command-palette` (linha 10) | 1 | `getByRole('button',{name:'Salvar Atividade'})` não visível após a ação | a investigar (teste vs produto); pré-existente |
Demais 20+ specs (CRM, auth, kanban, commercial-v3, Mesa de Tratamento, RBAC, integrações etc.): passam.

## Achados
| # | Classe | Item |
|---|---|---|
| E1 | **OBRIGATÓRIO (pré-existente)** | `test:e2e` fica **vermelho (27/165)** tanto na `origin/main` quanto no PR: não é regressão da consolidação, mas o gate não está verde e **não pode ser anunciado como gate verde**. Dono: specs de landing (36 Léo / 05 Luma) e a11y de contraste (34 Ari/33 Célia); command-palette (a triar) |
| C2 | OBRIGATÓRIO (CI) | `validate-agent-rules`: branch fora do padrão; correção da Tess sem push (depende do humano) |
| C3 | OBRIGATÓRIO (CI) | jobs vermelhos por cota de artefatos; `33ebc5ab45` sem push |
| C4 | DECISÃO HUMANA | dependency review sem GHAS; 2 HIGH pré-existentes; `SONAR_TOKEN` novo |
| O1 | OPCIONAL | `verify:ownership` (`pnpm-workspace.yaml` sem handoff); L5/ONDA-046 fora do PR |

## Decisão
**APROVADO COM RESSALVAS** — válido exclusivamente para `04b6bd956b` (árvore `81b682cf22…`, idêntica a `404667b3c4`). Código estático, unit (8.822/0 falhas), integração real (0 falhas após correções de teste), build e segredos verdes; e2e **executado** (P1 fechada): 137 verdes e **27 falhas idênticas às da main**, logo pré-existentes e sem regressão introduzida pelo PR. Ressalvas: E1 (e2e permanece vermelho por dívida anterior), C2/C3 (CI, ação humana/Tess) e C4 (decisão humana).

Este parecer não autoriza merge, push nem deploy.
