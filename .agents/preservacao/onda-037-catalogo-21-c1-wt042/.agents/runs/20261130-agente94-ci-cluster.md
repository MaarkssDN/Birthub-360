# RELATÓRIO — AGENTE 94 (Tess) · CI CLUSTER PEND-134 / PEND-105 / PEND-175 · 2026-11-30

- MISSÃO_ID: B360-AGENTE94-CI-CLUSTER-20261130
- Worktree: `D:\Github\Birthub-360-worktrees\onda-016-ci-cluster` · branch `onda-016/pend134-105-175` · base `ae395c348e`
- Commit: **`1222c571e588667d4eda4419bfbb203ed00ab2d4`** — `fix(ci): governanca pinada + format drift (PEND-105, PEND-175)` · 10 arquivos, +40/−37
- Sem push/merge/deploy; sem `git add -A`; nenhum workflow disparado; checkout principal e demais worktrees intocados.

## PEND-134 — steps que escrevem env vars sem `if:` (causa raiz do flake ONDA-018)

**Auditoria dos 25 workflows** (`.github/workflows/*.{yml,yaml}` + `production.yaml`):

Varredura de todos os pontos de escrita de estado entre steps (`>> $GITHUB_ENV`, `>> $GITHUB_OUTPUT`, `cat > .env.test`, `tee <arquivo>`) e de todos os `if:` em nível de step/job.

**Achados:**

| # | Workflow / step | Avaliação |
|---|---|---|
| 1 | `ci.yml` → "Ligar stub determinístico do LLM" (escreve `COMMERCIAL_V3_LLM_STUB` em `.env.test`, consumido por "Run E2E Tests") | **JÁ CORRIGIDO na base** `ae395c348e` — step tem `if: ${{ !cancelled() }}` (linhas 361–367) e "Run E2E Tests" usa o default `success()`. Par produtor/consumidor coerente. |
| 2 | `api-schema-fuzz.yml` → "Provisionar sessão" grava `SESSION_COOKIE` em `$GITHUB_ENV`; consumido por "Rodar Schemathesis" | Coerente — ambos os steps sem `if:` (default `success()`); steps `if: always()` posteriores são apenas upload de relatório/diagnóstico, não consomem a env. |
| 3 | `endpoint-latency-budget.yml`, `sonarqube.yml`, `onda-2.5-validation.yml`, `visual-baseline-update.yml`, `visual-regression.yml`, `playwright-ci.yml` → criação de `.env.test` | Coerente — produtor e consumidores todos no default `success()`; passos condicionais são `if: failure()`/`always()` de artefatos/diagnóstico. |
| 4 | `docker-publish.yml`, `production.yaml` → steps com `id:`/`outputs` (`resolve`, `meta`, `sbom_name`, `primary_tag`) | Coerente — consumidores no mesmo job, default `success()`; agregadores são `if: always()` mas consolidam `needs.*.result`, não outputs de steps puláveis. |
| 5 | `visual-regression.yml` → job `changes` emite output `relevant` consumido por `if:` no nível do job `visual-regression` | Coerente — guard em nível de job, não de step. |
| 6 | `postman-sync.yml` → retry com `if: steps.push_attempt_1.outcome == 'failure'` | Correto por design (retry explícito). |
| 7 | `ci.yml` → "Golden Dataset live regression gate" com `if: env.GROQ_API_KEY != '' \|\| env.OPENAI_API_KEY != ''` | Consumidor condicional de env de job (secrets), não produtor de estado para steps posteriores. |

**Conclusão PEND-134:** nenhum outro caso do padrão ONDA-018 encontrado. Nenhuma alteração de código necessária nesta PEND — a correção já estava na base candidata. Achado sistêmico permanece documentado para referência futura.

## PEND-105 — enforce-governance.yml (PR #548 fechada por violação)

**Auditoria do gate** (`.github/workflows/enforce-governance.yml`):

- Gatilho: `pull_request` types `[opened, synchronize, reopened]` — **sem filtro de branch base**, cobre PRs para qualquer destino. Correto.
- **Gap corrigido 1:** `actions/checkout@v4` era o único workflow do repo sem pin por SHA (tag mutável, fora da política de supply-chain). Trocado para `actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, mesmo SHA usado em todos os demais workflows.
- **Gap corrigido 2:** `ready_for_review` ausente dos types — um draft marcado como "ready" sem novo push não revalidava o gate. Adicionado.
- **Gaps documentados (NÃO corrigidos — exigem decisão/implementação além de config de workflow):**
  1. Step "Validar Ficheiros Modificados vs. Matriz de Propriedade" é **stub** (só echo; o cruzamento com `MATRIZ_PROPRIEDADE.md` nunca foi implementado).
  2. Step "Verificar Parecer do Agente 09" é **stub** (`echo "Implementação futura"`).
  3. O gate só é enforce se for **required check** na branch protection — não verificável a partir do repo (ação humana no GitHub).
  4. `push` direto em `main`/`master` não dispara o workflow (por design — `github.head_ref` é vazio em push; a proteção real é a branch protection).
  5. O padrão de nome `agente/NN-slug`/`integracao/onda-N` rejeita branches `chore/`, `fix/`, `onda-XXX/` — PRs dessas branches falham o gate (foi o que derrubou a #548). Decisão de política, não bug.

## PEND-175 — format drift (PR #549: format:check 2→4 arquivos)

- Medido na base `ae395c348e` com **biome 2.5.14** (versão fixada no `package-lock.json`; binário reaproveitado da worktree `fix-format-leadusecases`, que tem a mesma versão): `biome format src` → **9 arquivos fora do padrão, 2429 verificados**.
- Os 9 arquivos são a **dívida herdada já registrada** no parecer `.agents/reviews` do Agente 09 (item PEND-171: "9 arquivos byte-idênticos à base `ae395c348e`") e com correção idêntica já existente na ref irmã ONDA-021 (`99b28068eb`):
  - `src/features/bug-reports/bugReport.api.ts`
  - `src/features/crm/application/LeadUseCases.ts`
  - `src/features/integrations/bitrix/bitrix.webhook.ts`
  - `src/features/integrations/whatsapp/__tests__/whatsapp.service.send.test.ts`
  - `src/features/integrations/whatsapp/whatsapp.service.ts`
  - `src/features/mobile/__tests__/offlineSync.idempotency.test.ts`
  - `src/features/prospecting/services/enrichment.service.ts`
  - `src/features/prospecting/services/enrichment/__tests__/cnpjDiscovery.test.ts`
  - `src/features/prospecting/services/enrichment/cnpjDiscovery.ts`
- Correção aplicada: `biome format --write` nos 9 arquivos — **diff 100% de formatação** (reflow de linhas, sem mudança de lógica; verificado via `git diff`).
- **Pós-correção:** `biome format src` → `Checked 2429 files. No fixes applied.` — **0 erros**.
- Observação: o CSV cita "2→4 arquivos (incl. CSS landing)" no contexto do PR #549; na base consolidada `ae395c348e` o drift real medido é de 9 arquivos TS (o CSS landing não aparece — provavelmente já corrigido pelo commit `ae395c348e` "corrigir format:check (4 arquivos)"). Drift residual era só formatação → corrigido conforme missãO.

## Validação

- YAML lint: `enforce-governance.yml` parseado com PyYAML → OK.
- `biome format src` (check) → 0 erros após correção.
- `git diff` revisado: enforce-governance (+tipos, pin SHA) e 9 arquivos format-only.
- Não executado: `tsc`/`lint`/testes — mudança é format-only + config de workflow; format:check é o gate diretamente afetado e está verde. Recomenda-se ao integrador rodar o gate padrão antes do merge.

## Pendências / handoffs

1. **Handoff para Agente 00/Catarina:** os dois steps stub de `enforce-governance.yml` (matriz de propriedade e parecer do 09) são débito de implementação — sugerir PEND própria se a governança real for exigida.
2. **Decisão humana pendente:** confirmar `Governance Enforcement` como required check na branch protection (não verificável pelo repo).
3. PEND-134: sem ação pendente — auditoria concluída limpa.
