# Handoff 00 → 94 (Tess) — NEXUS O03-S03: PRs e CI (inventário, somente leitura)

- **Missão:** B360-MISSAO-NEXUS-PRIME-001 · executor NP-O03-S03 · modo LEITURA (zero mutação).
- **Data:** 2026-12-04 · **Repo:** D:\Github\Birthub-360 · **Autor do inventário:** Agente 00 (levantamento via `gh` autenticado como MaarkssDN + refs locais).
- **Escopo:** PRs abertas/recém-mergeadas, checks, classificação superada/parcial/única, mapa de workflows/gates/estado. Nenhuma PR, workflow ou branch foi alterada.

---

## 1. Sumário executivo

- **15 PRs abertas.** Nenhuma tem review de aprovação humana; todas as reviews registradas são de bots (CodeRabbit, github-advanced-security).
- **Candidata-mestra identificada: PR #567 `integracao/consolidacao-final` → main** — `MERGEABLE/UNSTABLE`, 591 arquivos (+56.604/−12.092), `ahead=209 / behind=0` em relação a main (contém 100% da main atual). Contém já o conteúdo das branches `onda-036/saneado-*` (ex.: `driftScan.ts` + `bitrixDriftScan.worker.ts` de PEND-171 existem na árvore dela; `.gitleaksignore` idêntico ao das branches ONDA-036 com os fingerprints de saneamento).
- **Stack ONDA-036 (#557, #559, #561, #562) + #558** têm base `onda-036/saneado-candidata-20261129` (branch sem PR própria). A `saneado-candidata` está a **1 commit** de `integracao/consolidacao-final`, que está **1.379 commits à frente** dela → a candidata é essencialmente absorvida pela #567.
- **Bloqueio sistêmico de governança:** `enforce-governance.yml` (`validate-agent-rules`) exige padrão de branch `agente/NN-slug`. Todas as PRs fora desse padrão (#567 `integracao/`, #557–#562 `onda-036/`/`onda-045/`, #558 `chore/`, e **todas as Dependabot**) falham esse check — inclusive as que estão verdes no resto. É o único check que falha em #562/#561/#557 (onde os demais checks nem rodaram por a base não ser main).
- **Branches NEXUS locais sem PR e sem push:** `devin/20261204-{bitrix-sync-ttl,featureflag-p2021,sanitizer-pii,stop-whatsapp,voz-b07}` (0 commits à frente de origin/main — worktrees vazias) e `agente/{08,95,99}-res045-*` (22–24 commits à frente do merge-base, 1.196 atrás de main; **não existem no origin** — 404 na API).
- **Dependabot:** 72 alertas abertos (1 crítico `websocket-driver` #131, 58 high — maioria `tar` ×40, `react-router` ×8, `websocket-driver` ×6, `minimatch` ×6, `dompurify` ×4, `ws` ×3; `effect` #118 high e `react-router` #119 medium seguem abertos; #111/#112 já fixed). PRs Dependabot abertas: #566 (ws), #564 (terser), #563 (engine.io), #553 (@hookform/resolvers) — todas com checks amplamente FAILURE.
- **Estado dos gates (FINAL_RELEASE_GATE.md):** BLOCKED global — typecheck OOM no sandbox, unit timeout 400s, integration/E2E bloqueados por Docker overlayfs (`failed to convert whiteout file`), build/lint PASS.

---

## 2. Inventário de PRs abertas

Legenda checks: ✔ sucesso · ✖ falha · — skip/não rodou. Reviews: nenhuma humana; bots apenas.

| PR | Branch → base | Título (resumo) | Checks | Reviews | Classificação NEXUS | Recomendação |
|----|---------------|-----------------|--------|---------|--------------------|--------------|
| **#567** | `integracao/consolidacao-final` → main | consolidacao: lotes L1-L7 + ONDA-025 + e-mail | ✖ quase todos (Schemathesis, secret scan, dep-review, trivy×2, sonar, semgrep, codeql×2, RLS, latency k6, bundle, migration-safety, validate-agent-rules, build, visual) · Android/build APK skip | nenhuma | **ÚNICA — candidata-mestra** | Não mergear às cegas: rerun de checks necessário (falhas podem ser de estado antigo/base); deliberar se absorve a stack ONDA-036; resolver `validate-agent-rules` (nome de branch fora do padrão) ou exceção de governança |
| **#562** | `onda-036/saneado-pend171-drift-monitor` → `saneado-candidata-20261129` | PEND-171 drift monitor Bitrix24 v2 + saneamento Gitleaks | só `validate-agent-rules` ✖ e `SonarQube` ✖; CodeRabbit skip (demais checks não disparam pois base ≠ main) | nenhuma | **SUPERADA por #567** (driftScan.ts/worker já existem em `integracao/consolidacao-final`; .gitleaksignore idêntico) | Fechar após confirmação de que #567 é o veículo; se #567 cair, reabrir fluxo |
| **#561** | `onda-045/pend178-waivers` → `saneado-candidata-20261129` | PEND-178 revisão waivers Trivy + reconciliação workflows | `validate-agent-rules` ✖, `SonarQube` ✖ | nenhuma; **parecer Silas APROVADO** (consta no corpo da PR; gitleaks PASS, PII limpo) | **PARCIAL/ÚNICA**: `.trivyignore.yaml` (sha 9e8eefde) e `AUDIT_WAIVERS.md` (7c5e41aa) **diferem de main e de #567** → revisão de waivers é conteúdo único; workflows security-trivy.yml idênticos em main/#561/#567 | Candidata a resgate: extrair só o delta de waivers para branch `agente/NN-*` limpa sobre main |
| **#559** | `onda-036/saneado-onda-021` → `saneado-candidata-20261129` | ONDA-021 integrações Bitrix24, CNPJ fail-closed, Gitleaks | só CodeRabbit skip (checks não rodaram) | nenhuma | **PARCIAL**: 44 arquivos (bitrix extraction/pagination/checkpoint, cnpjDiscovery, hubTasks, ExternalCrmService); sobrepõe #562 e provavelmente já dentro de #567 (candidata ⊂ #567; 5 commits únicos vs candidata) | Verificar commit-a-commit contra #567 antes de fechar; provável superada |
| **#558** | `chore/onda-020-security-suite-failopen` → `saneado-candidata-20261129` | correção fail-open do security gate + biome | só CodeRabbit skip; **CONFLICTING/DIRTY**; diff de **1.108 arquivos** (maioria docs/handoffs .agents) | nenhuma | **PARCIAL/ÚNICA (risco)**: ahead=1176 vs candidata — carrega linhagem divergente enorme; correção fail-open do security gate pode ser única, mas o diff está contaminado | Não mergear como está; extrair o fix fail-open (provável em workflow/script de security gate) para branch limpa |
| **#557** | `onda-036/saneado-leadusecases` → `saneado-candidata-20261129` | CRM LeadUseCases — biome + Gitleaks | `validate-agent-rules` ✖, `SonarQube` ✖ | nenhuma | **SUPERADA**: só 2 arquivos (`.gitleaksignore` + `LeadUseCases.ts`); .gitleaksignore idêntico ao de #567/candidata | Fechar quando stack for deliberada |
| **#549** (draft) | `agente/00-recuperacao-onda-consolidacao-20261124` → main | recuperação onda consolidacao-20261124 (8 commits: hotspots, timeouts, exceções) | Maioria ✔ (Schemathesis, secret scan, k6, bundle, validate-agent-rules, codeql, SBOM, semgrep, trivy, RLS, visual) — ✖ Dependency Review, SonarQube, Central dep-review, application gate, build | github-advanced-security ×2 (comments) | **PARCIAL/CONFLITANTE**: `CONFLICTING/DIRTY`; 137 arquivos; checks verdes na época mas conflita com main atual | Deliberação pendente (contexto já previa); rebase obrigatório antes de qualquer decisão |
| **#547** | `agente/00-audit-errors-birthub-360` → main | saneamento tipagem TS, testes, CI (Ondas 1-3) | só CodeRabbit skip visível no rollup; 74 arquivos | nenhuma | **PARCIAL**: behind=945; toca ci.yml + enforce-governance.yml + ~70 arquivos de teste/código | Rebase + revisão de overlap com #567 |
| **#505** (draft) | `agente/97-b02-testes-servico` → main | testes /api/google/disconnect, relatório B-02 | ✖ SonarQube, Visual Regression, Visual Gate, application gate, build; demais ✔ | github-advanced-security comment | **PARCIAL**: behind=946; 31 arquivos (voice-hub, ai tools, auth session, opt-out) | Baixa prioridade; provável superada em partes por #567 |
| **#403** | `agente/14-onda6-testes-flaky-e2e` → main | Onda 6 — correções flaky e2e/integração | ✖ SonarQube, application gate, build; demais ✔ | coderabbit comment | **PARCIAL**: behind=1425; 8 arquivos (playwright/vitest config + testes integração) | Obsoleta frente a #567; avaliar se flaky fixes já foram portados |
| **#399** | `agente/18-onda5-api` → main | MEL-39/40 envelope erro unificado, Zod, Schemathesis runner | ✖ SonarQube, application gate, build; demais ✔ | coderabbit comment | **PARCIAL**: behind=1425; 17 arquivos (errorHandler, contracts, middlewares auth) | Conteúdo de contrato pode ser único — diff contra #567 antes de fechar |
| **#566/#564/#563/#553** | `dependabot/*` → main | bumps ws 8.23, terser 5.51.4, engine.io 6.6.13, @hookform/resolvers 7.0.9 | ✖ amplos (secret scan, validate-agent-rules, codeql×2, dep-review×2, SBOM, semgrep, trivy×2, sonar, bundle, visual, build); RLS/Detectar escopo ✔ | nenhuma | **N/A NEXUS** (dependências) | Tratar em lote separado; investigar por que secret scan/build falham em PRs Dependabot (provável ausência de secrets em runs de bot) |

### PRs mergeadas recentes (contexto)
- **#565** cross-spawn 7.1.2 e **#560** `[ONDA-036] ONDA-023` — mergeadas 2026-12-04 ~03:44 UTC.
- **#554** arquivamento documental Fase 01 (1.518 docs) e **#546–#556** leva Dependabot/biome — mergeadas 2026-12-02.
- Histórico citado (#311–#321/#327) não re-verificado individualmente; série de preservação #531–#541 mergeada 2026-11-24/26.

### Branches NEXUS sem PR (locais)
| Branch | vs origin/main | vs origin | Conteúdo | Classificação |
|--------|---------------|-----------|----------|---------------|
| `devin/20261204-bitrix-sync-ttl` | 0/0 | não existe | nenhuma (worktree vazia na ponta de main) | sem conteúdo |
| `devin/20261204-featureflag-p2021` | 0/0 | não existe | nenhuma | sem conteúdo |
| `devin/20261204-sanitizer-pii` | 0/0 | não existe | nenhuma | sem conteúdo |
| `devin/20261204-stop-whatsapp` | 0/0 | não existe | nenhuma | sem conteúdo |
| `devin/20261204-voz-b07` | 0/0 | não existe | nenhuma | sem conteúdo |
| `agente/08-res045-waivers-doc-e-auditlog` | ahead 24 / behind 1196 | **não existe no origin** | RES-045-01 AUDIT_WAIVERS parity + sanitização PII AuditLog.details/DLQ (PEND-180, ONDA-029-T03) + merges ONDA-012/13/14/15 | **PARCIAL**: waivers Trivy já saneados em main (ver §4); sanitização AuditLog precisa de verificação de overlap |
| `agente/95-res045-dependabot-remediation` | ahead 22 / behind 1196 | **não existe no origin** | RES-045-02 remedia alertas #111/#112/#118/#119/#120/#121 + supressão 2 FPs Gitleaks ONDA-036 | **PARCIAL**: #111/#112 já fixed; **#118 (effect, high) e #119 (react-router, medium) seguem abertos** → remediação ainda necessária, mas branch stale e não publicada |
| `agente/99-res045-waivers-trivy` | ahead 22 / behind 1196 | **não existe no origin** | RES-045-01 remover 37 waivers Trivy expirados | **SUPERADA**: `.trivyignore.yaml` de main já tem só 2 `expired_at` (picomatch 2026-12-17); zero `2026-11-30` |

---

## 3. Mapa de CI preexistente (`.github/workflows/`, 25 arquivos)

| Workflow | Trigger | Jobs/gates | Bloqueante? |
|----------|---------|-----------|-------------|
| `ci.yml` — **Central Birth Hub 360 Release** | push main/master/develop, PR→main/master, dispatch | `secret-scan` (Gitleaks, .gitleaks.toml) → `dependency-review` (PR only, fail-on high, allowlist GHSA) + `trivy-scan` (fs HIGH/CRITICAL, .trivyignore.yaml, exit 1) → `build-and-test` (lint:ci, prettier, typecheck, verify:governance-reviews, test:architecture, openapi-drift, **RLS coverage gate**, unit+coverage, AI resilience, migrate deploy + re-bootstrap, verify:integrations, verify:ai, build, smoke /health/*, Playwright E2E; services postgres pgvector/pg16:5434, redis, meilisearch) → agregador **`build`** (contexto required pela branch protection; `if: always()` fail-closed). Timeout job 120min; E2E ~73min medido | **SIM — gate canônico** |
| `enforce-governance.yml` | PR | `validate-agent-rules`: nome de branch `agente/NN-slug`, arquivos vs MATRIZ_PROPRIEDADE, parecer Agente 09 | SIM (check falha em todo PR fora do padrão) |
| `security-trivy.yml` | PR→main/master, seg 06:00 UTC, dispatch | `trivy-fs-pr-gate` (bloqueante PR) + `trivy-fs-scan` semanal não-bloqueante | SIM (PR) |
| `security-semgrep.yml` | PR/push→main/master, dispatch | `Semgrep SAST` (bloqueante) | SIM |
| `codeql.yml` | PR/push→main/master, qua 06:00 UTC, dispatch | `CodeQL / javascript-typescript` + `CodeQL / python` + gate error-level | SIM |
| `security-sbom.yml` | PR→main/master, qui 06:00 UTC, dispatch | `SBOM — CycloneDX` + `RLS — cobertura de Row Level Security (bloqueante)` | RLS SIM |
| `dependency-review.yml` | PR→main/master | Dependency Review (allowlist espelhada manualmente do ci.yml — risco de divergência) | SIM |
| `sonarqube.yml` | push/PR, dispatch | `SonarQube` (testes+coverage unit/integração, scan) | SIM na prática (falha em quase toda PR) |
| `api-schema-fuzz.yml` | cron 05:37 UTC, dispatch | `Schemathesis — fuzz do OpenAPI contra app de teste` (app real + sessão provisionada) | scheduled; aparece em PRs antigas |
| `endpoint-latency-budget.yml` | PR (paths filtrados), cron 06:00, dispatch | `Critical endpoint latency (k6)` | condicional |
| `frontend-bundle-budget.yml` / `public-assets-budget.yml` | push+PR, dispatch | budgets de bundle/assets | SIM |
| `visual-regression.yml` | PR→main/master, dispatch | `Detectar escopo visual` → `Visual Regression` → `Visual Regression Gate` | condicional |
| `migration-safety.yml` | PR (paths prisma/**), dispatch | `Migration safety (non-destructive gate)` | condicional |
| `playwright-ci.yml` | dispatch only | `E2E Playwright Tests` | manual |
| `android-build.yml` / `ios-build.yml` | PR gate (typecheck/lint/unit) + dispatch archive | `Android / quality gate`, `iOS / quality gate` | quality gate SIM |
| `branch-hygiene.yml` | seg 06:23 UTC, dispatch | poda de branches mergeadas >14d (contents:write) | automatismo |
| `cd-homolog.yml` / `docker-publish.yml` / `production.yaml` | **workflow_dispatch only** | `NO CI PASS = NO DEPLOY`: resolve-sha exige check `build` SUCCESS no SHA; Trivy imagem bloqueante antes do push; SBOM; validação de ancestralidade+tag | deploy gate |
| `onda-2.5-validation.yml` | PR→`validation/onda-2.5-base` | gate completo (typecheck→E2E) | escopo restrito |
| `postman-sync.yml` | push main | Postman workspace sync | não-gate |
| `qualidade-ci.yml` | dispatch only | lint | manual |

**Observações de configuração:**
- Trivy fs usa `.trivyignore.yaml` como fonte única de waivers (espelho de `docs/security/AUDIT_WAIVERS.md`, `expired_at` fail-closed). Main hoje: só 2 `expired_at` (picomatch → 2026-12-17). O arquivo local lido no worktree `onda-037-catalogo-21-c1` ainda mostra ~30 waivers `2026-11-30` — ou seja, **o worktree local está desatualizado vs origin/main** (main já saneou).
- `dependency-review.yml` mantém allowlist de GHSA **manualmente sincronizada** com `ci.yml` (comentário no arquivo admite isso) — risco de divergência.
- ci.yml tem steps não-bloqueantes documentados: `verify:migration-drift` (continue-on-error, drift estrutural pré-existente) e Golden Dataset live (só com API keys).
- `deploy-aws.yml.disabled` existe desabilitado.

---

## 4. Estado dos gates

**Verde (em PRs saudáveis):** secret scan (Gitleaks), Trivy PR gate, Semgrep, CodeQL js/py, SBOM, RLS coverage, dependency review, bundle/public assets, k6 latency, Schemathesis — todos SUCCESS em #549/#505/#403/#399 (runs antigos).

**Vermelho sistêmico:**
- `SonarQube` — FAILURE em praticamente todas as PRs abertas (#567, #566, #564, #563, #562, #561, #557, #549, #547, #505, #403, #399). Investigar se é quota/token SonarCloud ou análise real.
- `build` (agregador ci.yml) e `application gate` — FAILURE nas PRs antigas (#549, #505, #403, #399) e Dependabot; consistente com gates reais falhando (lint/typecheck/testes) ou runs defasados.
- `validate-agent-rules` — FAILURE em **toda** PR cujo branch não segue `agente/NN-slug`: #567, #566, #564, #563, #562, #561, #559?, #558?, #557 e todas Dependabot. **Bloqueia o pipeline NEXUS inteiro** se o check for required — as branches `onda-036/*`, `onda-045/*`, `integracao/*`, `chore/*` e `dependabot/*` não passam.
- Dependabot PRs: falha adicional em `secret scan` e `build` — provavelmente runs de bot sem secrets (GROQ_API_KEY/OPENAI_API_KEY para verify:ai) ou estado defasado; confirmar logs antes de agir.
- `Schemathesis — fuzz` FAILURE na #567 (e na versão antiga da api-schema-fuzz); #549 tinha SUCCESS — pode ser regressão trazida pela consolidação ou flake do app de teste.
- `Migration safety`, `Android / quality gate`, `Frontend bundle budget`, `Visual Regression Gate` — FAILURE na #567.

**Bloqueado por ambiente (FINAL_RELEASE_GATE.md, sandbox local):**
- Typecheck: **OOM** (V8 heap) dentro do sandbox do agente.
- Unit: timeout 400s. Integration/E2E: **Docker overlayfs** — `failed to convert whiteout file "etc/alternatives/.wh.pager.1.gz"` ao subir Postgres (pgvector/pg16) → pré-teste não roda. Build Vite+esbuild PASS; lint PASS; npm audit 0 critical/0 high.
- No CI hospedado (ubuntu-latest) esses bloqueios **não se aplicam** — os services postgres/redis/meilisearch sobem normalmente; os failures de `build`/`application gate` nas PRs são de conteúdo/estado, não do sandbox.

---

## 5. Riscos e recomendações

1. **#567 é o veículo natural de integração** (contém main + candidata + conteúdo ONDA-036 verificado por amostragem), mas está `UNSTABLE` com dezenas de checks vermelhos e viola o padrão de nome de branch do governance gate. Recomendação: (a) decidir deliberadamente se #567 substitui a pilha #557–#562; (b) rerun de checks no HEAD atual; (c) resolver `validate-agent-rules` via exceção documentada ou renomear para padrão aceito — decisão de governança, não técnica.
2. **Conteúdo realmente único fora de #567:** revisão de waivers Trivy/AUDIT_WAIVERS da #561 (Silas APROVADO) e possível fix fail-open do security gate da #558 (diff contaminado — extrair). Todo o resto da pilha ONDA-036 aparenta estar absorvido por #567.
3. **Branches `agente/*-res045-*` não publicadas:** trabalho RES-045 parcialmente refletido em main (waivers saneados; #111/#112 fixed) mas **#118/#119 Dependabot seguem abertos** — a remediação de deps ainda é necessária; recomendo rebase/push em branch nova `agente/NN-*` antes que se perca (só existem localmente).
4. **`devin/20261204-*` são worktrees vazias** — sem commits; não gerar PRs a partir delas sem trabalho.
5. **72 alertas Dependabot abertos** (1 crítico websocket-driver #131; tar ×40) — dependem em parte da remediação RES-045-02 e de PRs Dependabot que hoje falham CI em massa; priorizar `tar`/`websocket-driver`/`react-router`/`effect`.
6. **Divergência de allowlist GHSA** entre `ci.yml` e `dependency-review.yml` (sync manual) — candidato a handoff para Agente 94.
7. **`git` CLI local muito lento** neste repo (worktree grande/antivírus): comandos `git show`/`diff` frequentemente >30s; use `gh api` para inspeção remota quando possível.

---

## 6. Evidências (comandos executados — todos leitura)

- `gh auth status` → autenticado (MaarkssDN, scopes repo/workflow).
- `gh pr list --state open/merged`, `gh pr view/diff`, `gh api compare/main...<branch>` e `compare/onda-036/saneado-candidata-20261129...<branch>` para todas as PRs/branches citadas.
- `gh api repos/.../contents/<path>?ref=<ref>` para comparar SHAs de `.trivyignore.yaml`, `.gitleaksignore`, `AUDIT_WAIVERS.md`, `security-trivy.yml`, `driftScan.ts` entre main, #561, #567 e candidata.
- `gh api repos/.../dependabot/alerts?state=open` → 72 alertas; consulta individual #111/#112/#118/#119/#131.
- `git ls-remote --heads origin` → 481 branches; nenhum `devin/20261204-*`, `*res045*` ou `*nexus*` no remoto.
- `git worktree list` / `git branch` / `git rev-list --left-right --count` / `git log origin/main..<branch>` locais para branches `devin/*` e `agente/*-res045-*`.
- Leitura: `.github/workflows/*.yml|yaml` (25 arquivos), `FINAL_RELEASE_GATE.md`, `.trivyignore.yaml` (worktree local).

**Não executado (proibido/inócuo ausente):** nenhum `gh pr create/merge/close/edit`, nenhum `git push/fetch/mutation`, nenhuma alteração em workflows.
