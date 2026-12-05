# RELATÓRIO — ANÁLISE LOTE 6 · INFRA E CI

- **Agente executor:** 94 — Tess (CI/CD e Operações Git/Deploy, Squad 90)
- **Data:** 2026-12-02
- **Base de todos os lotes:** `integracao/onda-025-main` @ `ca8662b68a`
- **Regime:** SOMENTE-LEITURA (refs via `git -C D:\Github\Birthub-360`; worktrees apenas para `status --porcelain`; nenhum commit/branch/edit em código)
- **Lock de missão:** `.agents/MISSAO_ATIVA-LOTE-6-ANALISE.md` (encerrado com adendo neste relatório)

---

## 0. Verificação de HEADs (mapa do coordenador)

| Branch | HEAD esperado | HEAD real (`rev-parse --short=10`) | Divergência |
|---|---|---|---|
| `onda-032/pend184-iac-audit` | `595bbe4355` | `595bbe4355` | nenhuma |
| `onda-032/pend184-app-metrics` | `a85ba003df` | `a85ba003df` | nenhuma |
| `onda-033-docker-hardening` | `3bd7e39fc2` | `3bd7e39fc2` | nenhuma |
| `onda-016/pend134-105-175` | `1222c571e5` | `1222c571e5` | nenhuma |
| `agente/94-ci-eol-allowghsas` | `38b3244511` | `38b3244511` | nenhuma |

Todos os HEADs conferem com o mapa — ninguém mexeu nas branches após a emissão do lote.

## 0.1 Estado das worktrees (somente leitura)

| Worktree | Status |
|---|---|
| `D:/Github/Birthub-360-worktrees/onda-032-pend184/wt-91-iac` | limpa (0 alterações) |
| `D:/Github/Birthub-360-worktrees/onda-032-pend184/wt-95-metrics` | **1 modificado + 1 untracked NÃO commitados** — `.agents/skills/seed-data-curator/references/seed-scripts.md` (M) e `.agents/MISSAO_ATIVA-AGENTE-95-20261201-METRICAS-PROD.md` (??). Conteúdo NÃO entra no lote sem decisão humana. |
| `D:/Github/Birthub-360-worktrees/onda-033/wt-hardening` | limpa |
| `D:/Github/Birthub-360-worktrees/onda-016-ci-cluster` | limpa |
| `agente/94-ci-eol-allowghsas` | SEM WORKTREE — analisada 100% por refs, conforme regra |

## 0.2 Varredura de segredos

- **gitleaks 8.30.1** instalado e executado em `ca8662b68a..<branch>` para as 5 branches: **zero leaks em todas**.
- Varredura manual de padrões (senhas/tokens/chaves) nos diffs `merge-base..branch`: sem segredos literais novos. Observações:
  - `docker-compose.*.yml` (onda-033): defaults `prospector_*_pass`/`change-this-*` **removidos** (fail-closed) — melhoria; os literais dev-local `prospector:prospector_pass` pré-existentes na base permanecem apenas onde já existiam (exceção dev documentada no parecer 09 da ONDA-033).
  - `infrastructure/terraform/**`: sem credenciais; `app_metrics_operator_token` é `sensitive`, token em SSM SecureString.
  - `.env.example` (onda-033): apenas placeholders `CHANGE_ME_*` documentados.
- PII em fixtures/seeds: nenhum arquivo de seed/fixture tocado por nenhuma branch do lote.

---

## 1. Tabela-resumo por branch

| Branch | HEAD | Commits novos (+) | Já equivalentes (−) | Arquivos (diff vs merge-base) | Conflitos previstos (`merge-tree` vs `ca8662b68a`) | Parecer 09 no SHA | Categoria | Motivo |
|---|---|---|---|---|---|---|---|---|
| `onda-032/pend184-iac-audit` | `595bbe4355` | 5 | 0 | 16 (+736/−40): `deploy-ec2.sh/.ps1`, `deploy-aws.ps1`, `.gitignore`, `infrastructure/terraform/**` (11 arq.), run doc | `.gitignore` (content) | **APROVADO** — `.agents/reviews/20261201-agente09-reauditoria-leva4-terra-luma.md` (REF 1, exato) | **ENTRA** | Conteúdo novo, auditado no SHA, sem segredos. Ressalvas R2/R3/R4 do parecer são informativas (IP em docs, backup EBS-only, single-AZ). |
| `onda-032/pend184-app-metrics` | `a85ba003df` | 4 (3 são patch-idênticos aos 3 primeiros da iac-audit) | 0 | 18 (+1105/−32 vs merge-base): terraform completo **+ `app-metrics.tf` (+303)**, `variables.tf` estendido, `.gitignore`, scripts deploy, 2 run docs (91 e 95) | `.gitignore` (content) | **NENHUM** para `a85ba003df` | **ENTRA COM PARECER** | Depende da iac-audit (contém base antiga dela, sem os 2 follow-ups R1). Conteúdo único novo = módulo de métricas; contrato `/metrics`+operator token verificado como existente na base. terraform plan/apply = decisão humana. |
| `onda-033-docker-hardening` | `3bd7e39fc2` | 3 | 0 | 9 (+171/−78): `docker-compose{,.services,.opensource,.postgres-local,.qdrant}.yml`, `docker/postgres/{Dockerfile,docker-entrypoint-tls.sh}`, `.env.example`, `.agents/MISSAO_ATIVA-ONDA-033.md` | `docker-compose.yml` (content — divergência semântica de pins) | **Parcial** — `09-parecer-ONDA-033-infra.md` cobre até `257428c5d2` (APROVADO COM RESSALVAS); commits `1163a7941a` e `3bd7e39fc2` **pós-parecer** | **ENTRA COM PARECER** | PEND-185 fail-closed é genuinamente novo (base ainda tem `change-this-*`). Mas pins divergem da base já mergeada (ver §3) e o próprio parecer exigia reauditoria do residual commitado depois. |
| `onda-016/pend134-105-175` | `1222c571e5` | 1 | 0 | 10 (+40/−37): `enforce-governance.yml` + 9 arquivos `src/**`/`tests/**` (apenas reflow de formatação biome, PEND-175) | `enforce-governance.yml` (content, trivial — pin de checkout já está na base) | **APROVADO** — `.agents/reviews/20261201-agente09-reauditoria-leva2-a-seguranca-ci.md` (REF 2, exato) | **ENTRA** | PEND-105 (`ready_for_review` no trigger) + PEND-175 (format drift). Delta líquido vs base é pequeno: só o trigger `ready_for_review` é novo; o pin SHA do checkout já entrou por outro caminho. |
| `agente/94-ci-eol-allowghsas` | `38b3244511` | 1 | 0 | 4 (+15/−5): `.gitattributes`, `ci.yml`, `dependency-review.yml`, `biome.json` | `ci.yml`, `dependency-review.yml` (content) | **NENHUM** | **FORA** | **Superada pela base**: `ca8662b68a` já esvaziou `allow-ghsas` (`''`) nos dois workflows com justificativa registrada (waivers removidos; advisory picomatch retirado upstream). Reintroduzir 2 GHSAs de picomatch reverteria decisão mais nova. A fatia EOL/LF (`* text=auto eol=lf` + `lineEnding: lf`) permanece não mergeada e pode voltar em branch nova se o humano quiser. |

## 2. Detalhamento por branch

### 2.1 `onda-032/pend184-iac-audit` — PEND-184 (IaC AWS, Agente 91 Terra)

- **Merge-base com `ca8662b68a`:** `ae395c348e` (base antiga — pré-ONDA-025).
- **Commits:** `8ec0e693d9` (remove IP `3.143.251.44`/PEM hardcoded dos 3 scripts deploy, fail-closed por env), `90438bf361` (Terraform AWS rascunho: network/compute/storage/backup/observability, +567), `91881064a0` (run doc), `0c22baf349` + `595bbe4355` (follow-ups R1: `StrictHostKeyChecking=accept-new` em `.sh` e `.ps1`).
- **Parecer 09:** APROVADO no SHA exato (leva 4). Verificações independentes do auditor: zero `StrictHostKeyChecking=no`, paridade sh/ps1, SG sem 5432 e SSH só via `allowed_ssh_cidr` (default vazio = SSM), EBS encrypted, IMDSv2 required, S3 com public-access-block + lifecycle, AWS Backup diário 30d, alarmes SNS.
- **Conflito:** `.gitignore` — a base adicionou regras próprias desde `ae395c348e`; resolução = união das regras Terraform.
- **Ressalvas carregadas (não bloqueantes):** IP permanece em docs (documentação, não segredo); backup EBS crash-consistent apenas — `pg_dump`/RDS depende de handoffs (19-Bruno, 95-Íon); topologia single-node pública (EIP + SG como única barreira; app hoje em HTTP:80 — achado pré-existente fora do escopo).
- **Proprietário:** `infrastructure/terraform/**` → **91 Terra** (matriz linha 133). Scripts `deploy-*.sh/.ps1` na raiz → fora de `scripts/deploy/**` (94); tratar como compartilhado/squad-90 — sem conflito de propriedade formal.
- **Dependências humanas:** credenciais AWS ausentes; `terraform plan`/`apply` é decisão humana (sem credenciais locais — confirmado).

### 2.2 `onda-032/pend184-app-metrics` — PEND-184 métricas de app (Agente 95 Íon)

- **Merge-base:** `ae395c348e` (mesma base antiga da iac-audit).
- **Commits:** `8ec0e693d9`, `90438bf361`, `91881064a0` (**patch-idênticos** aos 3 primeiros da iac-audit — duplicata intra-lote) + `a85ba003df` (único novo: `app-metrics.tf` +303 linhas, `variables.tf` +33 linhas de vars de métricas, run docs `20261201-agente91-pend184.md` e `20261201-agente95-metricas-prod.md`).
- **Conteúdo único:** módulo Terraform de métricas — CloudWatch agent/dashboard/alarmes de app, `aws_ssm_parameter` SecureString para `PLATFORM_OPERATOR_TOKEN`, tudo atrás de `app_metrics_enabled` (default `false`) + token sensitive. **Zero mudança em código de aplicação** — o contrato `/metrics` protegido por `requirePlatformOperator` já existe na base (verificado: `src/bootstrap/observability.ts`, `src/bootstrap/workerServer.ts`, `src/lib/queue/metrics.ts`, `src/shared/middlewares/requirePlatformOperator.ts` todos presentes em `ca8662b68a`).
- **⚠️ Base antiga:** a branch contém os 3 commits antigos da iac-audit mas **não** os follow-ups R1 (`0c22baf349`, `595bbe4355`). Após merge da iac-audit, o merge desta branch deve preservá-los (git trata como mesmo patch), mas convém revalidar `deploy-ec2.sh/.ps1` no resultado — o `merge-tree` contra `ca8662b68a` isoladamente mostrou só `.gitignore`, não o merge sequencial.
- **Parecer 09:** nenhum para `a85ba003df` → **precisa de parecer**.
- **Proprietário:** arquivos em `infrastructure/terraform/**` = **91 Terra**, embora autoria do commit seja 95 Íon — registrar como observação de governança (handoff 95→91 ou co-propriedade); o run doc `agente95-metricas-prod.md` está na branch.
- **Decisão humana obrigatória:** `terraform plan`/`apply`, e ativação exige `EXPOSE_METRICS=true` + `PLATFORM_OPERATOR_TOKEN` nos processos app/worker de produção.

### 2.3 `onda-033-docker-hardening` — PEND-185/ONDA-033 (Squad 90, executor da onda)

- **Merge-base:** `2f7feeaa2c` (a mais antiga do lote).
- **Commits:** `257428c5d2` (PEND-185: defaults `change-this-*` → `${VAR:?}` fail-closed nos composes; `livekit --dev` removido; entrypoint TLS runtime), `1163a7941a` (pins/digests de imagens + flags Trivy alinhadas ao gate de PR — **é o residual que o parecer marcou como "em validação"**), `3bd7e39fc2` (recria lock `MISSAO_ATIVA-ONDA-033.md` — lock de missão **commitado**, higiene a notar).
- **Novidade real vs base:** a base `ca8662b68a` **ainda contém** `change-this-*` e fallbacks `prospector_*_pass` em `docker-compose.services.yml`, `docker-compose.opensource.yml`, `docker-compose.postgres-local.yml` e `.env.example` → o fail-closed PEND-185 é genuinamente novo. `docker/postgres/docker-entrypoint-tls.sh` é arquivo novo; `docker/postgres/Dockerfile` já existia na base e é modificado.
- **⚠️ Divergência de pins em `docker-compose.yml` (conflito semântico):** a base já mergeou hardening do Squad 90 (agente/93) com pins próprios — `redis:7-alpine@sha256:…`, `meilisearch:v1.6@sha256:…`, `litellm:main-stable@sha256:…`, `alpine:3.21`, `ollama:0.40.18`, binds `127.0.0.1`. A branch propõe versões diferentes — `redis:7.4.12-alpine`, `meilisearch:v1.57.0` (**salto de major**), `litellm:v1.109.1`, `alpine:3.24`, `ollama:0.40.17`, `qdrant:v1.20.2`. Apenas o digest do `elestio/minio` é idêntico ao da base. **Escolher uma política de pins é decisão do dono (93 Max / 90 Hélio) + humano** — não é merge mecânico.
- **Parecer 09:** `09-parecer-ONDA-033-infra.md` = APROVADO COM RESSALVAS para a onda, auditando explicitamente até `257428c5d2`; o próprio parecer diz "decidir commit do residual (novo SHA → reauditoria) ou descartar". Logo `1163a7941a`+`3bd7e39fc2` carecem de parecer → **ENTRA COM PARECER**.
- **Proprietário:** `docker-compose.yml`/`Dockerfile` → 93 Max; demais `docker-compose.*.yml`, `docker/postgres/**`, `.env.example` → squad 90/92 (compose files não listados nominalmente na matriz — validar com 90 Hélio).

### 2.4 `onda-016/pend134-105-175` — Cluster CI (Agente 94 Tess, autor original)

- **Merge-base:** `ae395c348e`.
- **Commit único** `1222c571e5`: PEND-105 (adiciona `ready_for_review` aos triggers de `pull_request` em `enforce-governance.yml` + pin SHA do `actions/checkout`) e PEND-175 (reflow de formatação biome em 9 arquivos `src/features/**` e `tests/**` — diffs verificados como somente-quebra-de-linha, zero mudança semântica).
- **Sobreposição com a base:** o pin `actions/checkout@3d3c42e…` e `permissions: contents: read` **já estão em `ca8662b68a`** (entrou via `0372d169ba` do próprio Agente 94). Delta líquido real = o trigger `ready_for_review` + a formatação.
- **Conflito:** `enforce-governance.yml` — trivial (mesma região editada dos dois lados); resolução manual de 1 linha.
- **Parecer 09:** APROVADO no SHA exato (leva 2).
- **Proprietário:** `.github/workflows/**` → **94 Tess** (eu); os 9 arquivos `src/**` são de vários domínios mas a alteração é format-only aprovada pelo auditor.

### 2.5 `agente/94-ci-eol-allowghsas` — RES-045-01 + EOL LF (Agente 94 Tess)

- **Merge-base:** `3ac2307523` (commit já equivalente dentro da base; branch = base + 1 commit).
- **Commit único** `38b3244511`: reduz `allow-ghsas` de 9 GHSAs para 2 (picomatch) em `ci.yml` e `dependency-review.yml`; adiciona `* text=auto eol=lf` em `.gitattributes` e `lineEnding: "lf"` em `biome.json`.
- **Motivo FORA:** em `ca8662b68a` ambos os workflows já estão com `allow-ghsas: ''` **vazio**, com comentário registrando que os waivers foram removidos e que o advisory de picomatch foi retirado upstream — ou seja, a base tomou decisão **mais nova e mais restritiva** que a da branch. Haveria conflito semântico real nos dois workflows. A parte EOL/LF é válida e ainda não está na base (base tem regras LF apenas para `*.sh`/`*.mjs` e `lineEnding: "auto"`), mas está acoplada ao mesmo commit — recomendação: **não entra como está**; se o humano quiser a fatia EOL, reabrir como branch nova só com `.gitattributes`+`biome.json` (e aí precisará de parecer 09).

---

## 3. Ordem proposta de integração dentro do lote

Respeitando dependências (iac-audit antes de app-metrics) e "lockfile por último":

1. **`onda-016/pend134-105-175`** — menor, aprovado, conflito trivial; destrava governança de CI cedo.
2. **`onda-032/pend184-iac-audit`** — aprovado; resolve `.gitignore` (união de regras).
3. **`onda-032/pend184-app-metrics`** — somente após (2); revalidar `deploy-*.sh/.ps1` pós-merge; **antes disso, parecer 09 no SHA `a85ba003df`**; terraform `.terraform.lock.hcl` entra junto (é o "lockfile" do lote — não há outro lockfile pendente).
4. **`onda-033-docker-hardening`** — após parecer 09 dos commits `1163a7941a`+`3bd7e39fc2` **e** decisão humana/93-Max sobre divergência de pins vs base; resolver `docker-compose.yml` conscientemente (não aceitar "theirs" cegamente).
5. **`agente/94-ci-eol-allowghsas`** — FORA (superada); fatia EOL/LF opcional em branch nova.

## 4. Riscos

| Risco | Severidade | Detalhe |
|---|---|---|
| Terraform apply em produção | **Alto (humano)** | Nenhuma credencial local; `plan`/`apply` é decisão humana explícita. Módulo de métricas expõe `/metrics` — protegido por operator token, mas ativação exige envs em produção. |
| Divergência de pins Docker | **Médio** | `meilisearch v1.6→v1.57.0` é salto de major; base já fixou pins diferentes. Merge cego pode rebaixar/alterar imagens em produção local. |
| PEND-185 fail-closed | **Médio** | Após merge, `docker compose up` dos overlays afetados **exige** `.env` populado — `.env.example` documenta, mas devs sem `.env` quebram. Intencional, mas comunicar. |
| Lock de missão commitado | Baixo | `.agents/MISSAO_ATIVA-ONDA-033.md` versionado na branch docker — artefato operacional, não código. |
| Conflitos `.gitignore`/`enforce-governance.yml` | Baixo | Resolução mecânica/união; `enforce-governance` = 1 linha (`ready_for_review`). |
| Tenancy/LGPD | Nenhum | Nenhuma branch toca dados de tenant, PII ou contratos de API. |
| Contratos | Baixo | app-metrics não altera código app; docker altera só infra local/dev. |

## 5. Consulta aos especialistas (90 Hélio / 91 Terra) — registro

Sem sessões interativas, a consulta foi cumprida pela leitura dos mandatos (`.agents/prompts/90-infra-secops/{90,91,94}-papel-especifico.md`), da `MATRIZ_PROPRIEDADE.md` e dos pareceres/run docs existentes. Pontos de vista registrados:

- **91 Terra (IaC/AWS):** dono de `infrastructure/terraform/**`. O rascunho PEND-184 é coerente (SG sem SSH público, IMDSv2, EBS encrypted, S3 bloqueado, backup diário), mas é **rascunho não aplicado** — critério de aceite dele ("revise plano de IaC, drift, privilégios, rede e recuperação antes de solicitar aplicação") só será exercido no `terraform plan` humano. O módulo `app-metrics.tf` está em caminho seu mas foi escrito pelo 95 Íon → recomendo handoff formal 95→91 ou confirmação de co-propriedade antes do parecer. Pendência a registrar: validar `aws_backup_selection` ARN manual vs `aws_instance.app.arn`.
- **90 Hélio (SRE/SegOps):** coordenador do squad; dono das mudanças em produção passam por decisão humana. Pontos que ele deve arbitrar: (a) divergência de pins `docker-compose.yml` (branch vs base já mergeada — qual política de versão prevalece); (b) se o residual commitado pós-parecer ONDA-033 (`1163a7941a`) fecha o M07 "compromissos de entrega" ou exige reabertura; (c) `.agents/MISSAO_ATIVA-ONDA-033.md` commitado — higiene de artefatos.
- **93 Max:** dono de `Dockerfile`/`docker-compose.yml`; a parte de pins da branch docker é território dele — consulta indireta via 90.
- **Handoffs formais pendentes (registrar, não presumir):** 95 Íon → 91 Terra (métricas Terraform); executor ONDA-033/90 → 09 (reauditoria dos 2 commits pós-parecer).

## 6. Pareceres 09 — cobertura

| SHA | Parecer | Arquivo |
|---|---|---|
| `595bbe4355` (iac-audit) | APROVADO | `.agents/reviews/20261201-agente09-reauditoria-leva4-terra-luma.md` |
| `a85ba003df` (app-metrics) | **nenhum** | — |
| `3bd7e39fc2` (docker-hardening HEAD) | parcial — onda aprovada até `257428c5d2`; HEAD sem parecer | `.agents/reviews/09-parecer-ONDA-033-infra.md` |
| `1222c571e5` (onda-016) | APROVADO | `.agents/reviews/20261201-agente09-reauditoria-leva2-a-seguranca-ci.md` |
| `38b3244511` (agente/94) | nenhum (FORA por supersessão) | — |

## 7. Duplicatas intra-lote

- `pend184-app-metrics` carrega 3 commits patch-idênticos aos primeiros da `pend184-iac-audit` (mesmo conteúdo Terraform base + saneamento deploy). **Decisão: manter `pend184-iac-audit` como portadora** (é a versão mais recente/auditada, inclui os 2 follow-ups R1 que a outra não tem). A `app-metrics` entra depois apenas pelo delta `a85ba003df`.

## 8. Tabela final de categorias

| Branch | Categoria | Motivo (1 linha) |
|---|---|---|
| `onda-032/pend184-iac-audit` | **ENTRA** | Aprovado no SHA; PEND-184 saneado + Terraform rascunho; conflito `.gitignore` trivial |
| `onda-032/pend184-app-metrics` | **ENTRA COM PARECER** | Conteúdo novo (métricas app) mas sem parecer 09; depende da iac-audit |
| `onda-033-docker-hardening` | **ENTRA COM PARECER** | PEND-185 novo e correto, mas HEAD tem 2 commits pós-parecer e pins divergem da base (decisão 93/90/hoje) |
| `onda-016/pend134-105-175` | **ENTRA** | Aprovado no SHA; PEND-105/175; delta líquido pequeno e cirúrgico |
| `agente/94-ci-eol-allowghsas` | **FORA** | Superada: base já esvaziou `allow-ghsas`; fatia EOL/LF pode voltar em branch nova |

---

*Relatório gerado 100% por leitura de refs (`git log/cherry/diff/merge-tree/show`) e `status --porcelain` das 4 worktrees autorizadas. Nenhum commit, branch, checkout ou escrita em worktree foi realizado. gitleaks 8.30.1 executado nos 5 ranges — zero leaks.*
