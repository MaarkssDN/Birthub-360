# HANDOFF 94-TESS — Onda 03 · Governança de branches, PR #567 e reconciliação de PRs

- **Agente:** 94 — Tess (CI/CD e Operações Git) · Missão B360-MISSAO-NEXUS-PRIME-001
- **Modo:** ANÁLISE (sem mutação git/gh de escrita). Repo: `D:\Github\Birthub-360` → `MaarkssDN/Birthub-360`
- **Data:** 2026-12-04

---

## A) `enforce-governance.yml` — regra de nomenclatura e por que os gates falham

### A.1 A regra

`.github/workflows/enforce-governance.yml`, job `validate-agent-rules`, step "Validar Nome da Branch" (linhas 15–21):

```bash
BRANCH_NAME="${{ github.head_ref }}"
if [[ ! "$BRANCH_NAME" =~ ^agente/[0-9]{2}-.+$ ]] && [[ ! "$BRANCH_NAME" =~ ^integracao/onda-[0-9]+$ ]]; then
  echo "Erro: A branch '$BRANCH_NAME' não segue o padrão 'agente/NN-slug' ou 'integracao/onda-N'."
  exit 1
fi
```

Whitelist fechada de **dois** padrões:
1. `agente/NN-<slug>` — NN = dois dígitos do agente dono (matriz de propriedade);
2. `integracao/onda-N` —branches de integração de onda (ex.: `integracao/onda-036`).

Os steps seguintes (matriz de propriedade e parecer do Agente 09) são **placeholders/stubs** — hoje o único gate real é o regex do nome. Para eventos `pull_request`, o GitHub executa a versão do workflow **presente no head da PR** (merge ref), não a da `main`.

### A.2 Quem falha e por quê

| PR / branch | head_ref | casa no regex? | veredito |
|---|---|---|---|
| #567 | `integracao/consolidacao-final` | ❌ (`integracao/` ≠ `integracao/onda-N`) | falha |
| #557 | `onda-036/saneado-leadusecases` | ❌ | falha |
| #558 | `chore/onda-020-security-suite-failopen` | ❌ | falha |
| #561 | `onda-045/pend178-waivers` | ❌ | falha (run real de 25s em 2026-12-01: `runs/46766295103`) |
| #562 | `onda-036/saneado-pend171-drift-monitor` | ❌ | falha |
| #559 | `onda-036/saneado-onda-021` | ❌ | falha |
| #553, #563, #564, #566 | `dependabot/npm_and_yarn/...` | ❌ | falha |
| #568 | `fix/ci-actions-dependabot-artifacts` | ❌ | falha |

A stack `onda-036/*` e `onda-045/*` foi criada fora da convenção `agente/NN-*`/`integracao/onda-N` — provavelmente por automação/Devin — e por isso **todo PR dela é bloqueado no primeiro step**, independentemente do conteúdo. Dependabot e branches `fix/*`, `devin/*`, `chore/*` caem na mesma regra.

### A.3 ⚠️ Achado transversal: falha em massa de CI é INFRAESTRUTURA, não conteúdo

Todos os checks do #567 (e de #568, e de runs agendados na `main`) falham em **1–3s com `steps: []`** — o job morre antes de executar qualquer step. Exemplos verificados via API:

- run `47261591547` (Governance, PR #567): `validate-agent-rules` started 03:45:51 → completed 03:45:52, **0 steps**;
- run `47282967880` (Endpoint Latency, **schedule na main**): criado 06:39, started 14:18 (~8h de fila), failed com **0 steps**.

Ou seja: desde ~2026-12-04 o repo inteiro está com Actions falhando no provisionamento do runner (padrão clássico de **cota/spending limit de minutos do GitHub Actions esgotada** em repo privado, ou Actions desabilitado por billing). **Ação humana necessária**: verificar `Settings → Billing → Actions` e o status do Actions do repo. Enquanto isso persistir, nenhum check — incluindo `validate-agent-rules` — produz sinal real; os "fails" do #567 na UI não são todos por conteúdo.

### A.4 Alternativas formais (sem desabilitar o gate)

#### (a) Convenção de nomenclatura + renomeação

Formalizar que **toda branch de missão deve ser `agente/<dono>-<slug-da-missão>`** — o agente executor é o "dono" e a missão vira o slug. O regex já existente aceita qualquer `agente/NN-*`, então **zero mudança de workflow** é necessária:

| branch atual | branch proposta |
|---|---|
| `devin/20261204-nexus-prime` (e variantes `devin/*`) | `agente/94-tess-nexus-prime-001` (ou do agente dono da fatia) |
| `onda-036/saneado-leadusecases` (#557) | `agente/48-jade-onda036-leadusecases` (dono do conteúdo CRM) |
| `onda-045/pend178-waivers` (#561) | `agente/99-vito-onda045-pend178-waivers` |
| `onda-036/saneado-pend171-drift-monitor` (#562) | `agente/59-ruy-onda036-pend171-drift-monitor` |
| `chore/onda-020-security-suite-failopen` (#558) | `agente/99-vito-onda020-security-failopen` |

Plano de renomeação: `git branch -m` local + `git push origin <novo>` + `git push origin --delete <antigo>`; para PRs abertas, abrir PR da nova branch e fechar a antiga (o GitHub não retargeta head de PR; trocar head exige nova PR). Custo: retrabalho de referências em handoffs/locks `.agents/` que citam nomes de branch.

#### (b) Alteração formal da governança (exceção documentada)

Adicionar padrões whitelist para **branches de missão com lock `MISSAO_ATIVA`** e para a branch de consolidação. **Já existe implementação local não publicada**: commit `7d8db1e370` "ci(governance): aceitar integracao/consolidacao-<slug> no validate-agent-rules" (filho de `929b93d223`, que está na cadeia do #567; está 2 commits à frente do head auditado `04b6bd956b`, sem push — citado no parecer Silas como pendente da Tess). Diff dele:

```diff
-          if [[ ! "$BRANCH_NAME" =~ ^agente/[0-9]{2}-.+$ ]] && [[ ! "$BRANCH_NAME" =~ ^integracao/onda-[0-9]+$ ]]; then
-            echo "Erro: A branch '$BRANCH_NAME' não segue o padrão 'agente/NN-slug' ou 'integracao/onda-N'."
+          if [[ ! "$BRANCH_NAME" =~ ^agente/[0-9]{2}-.+$ ]] && [[ ! "$BRANCH_NAME" =~ ^integracao/onda-[0-9]+$ ]] && [[ ! "$BRANCH_NAME" =~ ^integracao/consolidacao-[a-z0-9-]+$ ]]; then
+            echo "Erro: A branch '$BRANCH_NAME' não segue o padrão 'agente/NN-slug', 'integracao/onda-N' ou 'integracao/consolidacao-<slug>'."
```

Proposta formal complementar (para PR de governança separada, dona: Tess com aval do 00/Astra):

```diff
-          if [[ ! "$BRANCH_NAME" =~ ^agente/[0-9]{2}-.+$ ]] && [[ ! "$BRANCH_NAME" =~ ^integracao/onda-[0-9]+$ ]]; then
+          if [[ ! "$BRANCH_NAME" =~ ^agente/[0-9]{2}-.+$ ]] \
+             && [[ ! "$BRANCH_NAME" =~ ^integracao/(onda|consolidacao|missao)-[a-z0-9-]+$ ]] \
+             && [[ ! "$BRANCH_NAME" =~ ^(onda|missao)/[0-9]{3}/[a-z0-9-]+$ ]]; then
```

…com step adicional exigindo, para os novos prefixos, a presença de `.agents/MISSAO_ATIVA-*.md` na branch (lock de missão) — converte exceção em convenção auditável em vez de wildcard solto. **Atenção**: exceções para `dependabot/*` devem ser avaliadas caso a caso — a regra atual força revisão humana do diff de deps, o que pode ser intencional; sugiro `dependabot/` só com `dependency-review` verde.

#### Recomendação: **(b)**

Motivos: (1) a whitelist já é o mecanismo estabelecido (`integracao/onda-N` é precedente); (2) renomear a branch do #567 (209 commits, head auditado por 5 pareceres Silas) invalida cadeia de evidência e todos os SHAs citados; (3) a convenção `agente/NN-*` continua valendo para trabalho novo — (b) só formaliza o que a operação real já faz (missões, ondas, consolidações). O commit `7d8db1e370` deve ser publicado como parte de uma PR de governança dedicada, **não** pendurado no #567 (push mudaria o SHA e invalidaria o parecer `04b6bd956b`). Para as PRs #557/#561/#562 (base `onda-036/saneado-candidata-20261129`, conteúdo já absorvido — ver §C), o caminho correto é **fechamento**, não renomeação.

---

## B) PR #567 — `integracao/consolidacao-final` → `main`

### B.1 Fatos confirmados (API)

- Título: "consolidacao: lotes L1-L7 + ONDA-025 + e-mail (480ff8eb43)"; autor MaarkssDN; criado 2026-12-04T00:44Z.
- **591 arquivos, +56.604 / −12.092**; `mergeable: MERGEABLE`, `mergeStateStatus: UNSTABLE`.
- **Ancestralidade vs `origin/main`: `ahead_by=209, behind_by=0` — CONFIRMADO** (`compare/main...integracao/consolidacao-final`). Zero conflitos textuais com a main atual.
- Composição dos 591 arquivos: `.agents/**` 268 (handoffs 75, skills 46, runs 36, reviews 34, prompts 31, squads 23…), `src/**` 178, `tests/**` 70, `docs/**` 13, `infrastructure/terraform` 12, `scripts/**` 9, `.github/workflows` 5, mobile/docker raiz ~15.
- `gh pr diff` falha (limite 300 arquivos); amostragem feita via `pulls/567/files` paginado.

### B.2 Conteúdo vs branches absorvidas (verificação por blob SHA)

| Origem | Arquivos no #567? | Veredito de conteúdo |
|---|---|---|
| #561 (`onda-045/pend178-waivers`, 6 arq.) | Sim, todos | **Absorvido** — exceto matiz em `ci.yml` (ver §C) |
| #562 (`onda-036/saneado-pend171-drift-monitor`, 20 arq.) | Sim, exceto `LeadUseCases.ts` e `offlineSync.idempotency.test.ts` — ambos **blob-idênticos à main** (sem delta real) | **Absorvido integralmente** |
| #557 (`onda-036/saneado-leadusecases`, 2 arq.) | `.gitleaksignore` sim (blob idêntico); **`LeadUseCases.ts` NÃO** — em 567/main está o blob antigo `b8d356f`; em 557 está `578e049` (formatação biome) | **Parcialmente absorvido; formatação LeadUseCases é conteúdo ÚNICO não migrado** |
| #558 (`chore/onda-020-security-suite-failopen`, 1108 arq.) | `scripts/ci/security-gate.mjs` **blob-idêntico** ao do 558; `whatsapp.service.ts`, `whatsappMessage.service.ts`, `prisma/schema.prisma`, `src/App.tsx`, `components/ui/v2/*`, `docs/api/CHANGELOG.md` — **todos blob-idênticos entre main/567/558** | Fix central (fail-open do security gate) **já está no 567**; o diff gigante do 558 é majoritariamente ruído de base defasada (base `onda-036/saneado-candidata` está **1.196 commits atrás da main**) + merges de `agente/wf6-*`. Ver §C |
| #559 (`onda-036/saneado-onda-021`) | contém o mesmo commit de formatação `d79eaf7b09` do LeadUseCases | mesma ressalva do #557 |

### B.3 Checks do #567 — por que falham

`gh pr checks 567`: **tudo vermelho** — validate-agent-rules, todos os workflows de segurança (Trivy, Semgrep, CodeQL, secret scan, SBOM, dependency review), CI build, SonarQube, visual, k6, Schemathesis, RLS, migration safety. **Porém**: todos os jobs Actions falham com **0 steps em 1–3s** (§A.3 — falha de provisionamento de runner no repo inteiro, não por conteúdo do PR). Exceções com sinal real:

- **SonarCloud**: "last analysis has failed" (2m36s — rodou de verdade; provável `SONAR_TOKEN`/cota, citado como decisão humana C4 no parecer).
- **CodeRabbit**: skip — "587 files, 437 over the limit of 150".
- Quando o Actions voltar, `validate-agent-rules` **continuará falhando** por nome de branch (§A) até a governança ser ajustada ou a branch renomeada.

### B.4 Pareceres anteriores (`.agents/reviews/`) — divergências

| Parecer | SHA | Veredito |
|---|---|---|
| `09-parecer-CONSOLIDACAO-abe2fbf-20261202.md` | `abe2fbfa` | base da cadeia (ONDA-025 + e-mail absorvidos com parecer próprio) |
| `09-parecer-CONSOLIDACAO-929b93d223-20261203.md` | `929b93d2` | **REPROVADO** — 10 testes de integração falhando (regressões F1–F3 de teste) |
| `09-parecer-CONSOLIDACAO-3970593f59-20261203.md` | `3970593f` | gates verdes; unit 8.822/0; **validate-agent-rules OBRIGATÓRIO** (nome de branch); secret scan/Semgrep/SBOM falham por **cota de artefatos do Actions** |
| `09-parecer-CONSOLIDACAO-404667b3c4-20261204.md` | `404667b3` | APROVADO COM RESSALVAS |
| `09-parecer-CONSOLIDACAO-04b6bd956b-20261204.md` | `04b6bd95` (**head atual do PR**) | **APROVADO COM RESSALVAS** — árvore idêntica a `404667b3`; unit 8.822 ok, integração 853 ok, **e2e executado: 137 passam / 27 falham — as MESMAS 27 falham na main** (pré-existentes: seletores legados de landing + 1 contraste a11y + 1 command-palette); ressalvas C2 (nome de branch), C3 (cota Actions + 2 commits Tess sem push: `7d8db1e370`, `33ebc5ab45`), C4 (decisão humana: GHAS/dependency-review, 2 HIGH pré-existentes tar+DOMPurify, SONAR_TOKEN) |

**Divergência relevante**: o REPROVADO de `929b93d2` foi **superado** — as falhas F1–F3 de integração foram corrigidas em `f8bca79294`/`bd07f6c857` (commits só de `tests/integration/*`) e revalidadas (853 ok, 0 falhas) nos pareceres seguintes. Não há contradição pendente; a cadeia de deltas é contínua e verificada por árvore.

**Ressalva não fechada**: LeadUseCases.ts formatado (#557/#559) **não** está no #567 — se `format:check` estiver verde na main sem ele, ok; se a formatação for pré-requisito de algum gate, verificar antes do merge.

---

## C) Reconciliação de PRs

| PR | head → base | Classificação | Justificativa (conteúdo real) |
|---|---|---|---|
| **#567** | `integracao/consolidacao-final` → main | **ÚNICA (mega-PR de consolidação)** | ahead 209/behind 0; absorve L1–L7+ONDA-025+e-mail; conteúdo das stacks onda-036/045 verificado por blob. Não é duplicada de nenhuma PR aberta — é o destino da consolidação. |
| **#561** | `onda-045/pend178-waivers` → `onda-036/saneado-candidata` | **PARCIAL/SUPERADA por #567** | 5 dos 6 arquivos absorvidos (trivyignore, AUDIT_WAIVERS, trivy-pr-gate.test.ts blob-idêntico `88ea2c4`, dependency-review.yml idêntico `92c1696`, relatório). **Matiz real**: `.github/workflows/ci.yml` diverge — 561 **remove** `continue-on-error`/`!cancelled()` do step de governança (versão mais estrita, "Agente 24"); 567 **manteve** os guards (versão "Agente 09 — Silas") e adiciona step de resumo de evidência. Decisão de governança pendente: o endurecimento do #561 **não** está no #567. |
| **#562** | `onda-036/saneado-pend171-drift-monitor` → `onda-036/saneado-candidata` | **SUPERADA por #567** | Todos os arquivos de conteúdo (driftScan v2, worker, whatsapp, enrichment, cadence, gitleaksignore, MISSAO_ATIVA-AGENTE-23/59, runs) presentes no 567; os 2 arquivos "ausentes" são blob-idênticos à main (delta era só vs base velha). |
| **#557** | `onda-036/saneado-leadusecases` → `onda-036/saneado-candidata` | **ÚNICA residual (mínima)** | `.gitleaksignore` já no 567; o commit `90eec7a5a7` (formatação biome de `LeadUseCases.ts`, "destrava format:check") **não** está — blob `578e049` só existe em 557/559. Conteúdo trivial: resgatar o arquivo formatado ou confirmar que main/567 passam `format:check` sem ele. |
| **#558** | `chore/onda-020-security-suite-failopen` → `onda-036/saneado-candidata` | **SUPERADA/PARCIAL + CONFLITANTE** | `mergeable: CONFLICTING/DIRTY`. Fix central (security-gate fail-open) blob-idêntico ao do 567; whatsapp/schema/App.tsx idênticos à main → diff de 1108 arq. é majoritariamente ruído de base 1.196 commits atrás + merge-train `agente/wf6-*`. Único resíduo a verificar: commits `8804c/016cfd` "break circular dependency in WhatsApp send path" — `whatsapp.service.ts`/`whatsappMessage.service.ts` do 558 são idênticos à main, logo provavelmente já integrados ou moot. Recomendado: **fechar após confirmar** que nenhum commit único restou (auditoria de `git log main..head` não-merge). |
| **#559** | `onda-036/saneado-onda-021` → ? | **PARCIAL** (menção) | 5 commits: preservação fixes integrações + transplante ONDA-021-P2 + **mesma formatação LeadUseCases do #557** + formatação herdada + gitleaksignore. Sobrepõe #557/#562; confirmar destino da pilha saneado antes de fechar. |
| **#568** | `fix/ci-actions-dependabot-artifacts` → main | **ÚNICA (infra CI)** | 1 commit, 5 arquivos (remove `pnpm-lock.yaml`/`pnpm-workspace.yaml` do escopo do Dependabot + overrides de segurança). Não confundir com correção do Actions — os fails de 0-steps são billing/cota, não arquivos. |
| **#549** | `agente/00-recuperacao-onda-consolidacao-20261124` → main | **CONFLITANTE/BLOQUEADA** | CONFLICTING; vs #567: ahead 28 / behind 232 — tem 28 commits não absorvidos, mas `consolidacao-20261124` já aparece em `.agents/handoffs` do 567. Provável PARCIAL; exige diff semântico antes de qualquer merge. |
| **#547** | `agente/00-audit-errors-birthub-360` → main | **CONFLITANTE/BLOQUEADA** | CONFLICTING; ahead 2 / behind 1154 vs 567 — 2 commits únicos (tipagem/testes ondas 1-3), 74 arquivos. Muito defasada; provável SUPERADA semanticamente, mas commits não estão no 567 → decisão humana. |
| **#505** | `agente/97-b02-testes-servico` → main | **CONFLITANTE/BLOQUEADA** | CONFLICTING; ahead 6 / behind 1155. Testes B-02 (disconnect google + destrave format/LGPD). Pequena e antiga; verificar se os 6 commits já foram cobertos por ondas posteriores. |
| **#403** | `agente/14-onda6-testes-flaky-e2e` → main | **CONFLITANTE/BLOQUEADA** | CONFLICTING; ahead 11 / behind 1634 — a mais defasada. Testes flaky e2e MEL-44/45; overlap provável com os 27 e2e pré-existentes citados no parecer (specs desatualizados). |
| **#399** | `agente/18-onda5-api` → main | **CONFLITANTE/BLOQUEADA** | CONFLICTING; ahead 8 / behind 1634. Envelope de erro/Zod/Schemathesis MEL-39/40. |

**Resumo executivo**: #567 é a única PR que deve seguir; #561 tem 1 decisão de governança não absorvida (endurecimento do ci.yml); #557/#559 têm 1 arquivo (LeadUseCases formatado) não migrado; #562 e #558 são superadas em conteúdo (fechar após sanity check de commits não-merge); #553/#563/#564/#566 (Dependabot) e #568 são independentes e bloqueadas só pelo regex de nome + infra de Actions.

---

## Ações recomendadas (para o orquestrador/humano — nenhuma executada)

1. **Billing/Actions**: verificar cota de minutos do GitHub Actions — todos os jobs falham com 0 steps desde ~2026-12-04 03:45Z, inclusive schedules na main. Sem isso, nenhum sinal de CI é confiável.
2. **Governança**: abrir PR de governança (Tess) com o diff de `enforce-governance.yml` (§A.4-b) + step de lock `MISSAO_ATIVA`; publicar também `33ebc5ab45` (schemathesis pin) que já está na cadeia do #567. **Não** empurrar `7d8db1e370` para a branch do #567 (invalidaria parecer `04b6bd956b`).
3. **#567**: após Actions normalizado e ajuste de governança, merge é decisão do humano — parecer Silas APROVADO COM RESSALVAS no SHA atual; e2e vermelho é pré-existente na main (não regressão).
4. **Fechar** #562 e #558 (conteúdo absorvido); **#561** após decidir o matiz do ci.yml; **#557/#559** após resgatar `LeadUseCases.ts` formatado (ou confirmar format:check verde).
5. **Dependabot** (#553/#563/#564/#566): não renomear — avaliar se a regra deve isentar `dependabot/*` ou aceitar o atrito como revisão obrigatória.

## Limitações deste handoff

- Não executei `git log` completo de não-merge dos heads #558/#549/#547/#505/#403/#399 vs #567 (fora do tempo da missão); classificações delas são por commits-ahead + metadados + amostragem de blobs — recomendo verificação de `git cherry`/`git log --no-merges` antes de fechar.
- Não inspecionei semanticamente o diff do `ci.yml` 561-vs-567 além dos hunks mostrados; a decisão "endurecer vs manter guards" é de governança (00/Astra + 09).
