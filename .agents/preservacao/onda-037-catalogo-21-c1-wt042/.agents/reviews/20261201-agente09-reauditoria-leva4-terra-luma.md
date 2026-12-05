# PARECER — AGENTE 09 (SILAS) · REAUDITORIA INDEPENDENTE · LEVA 4 · 01/12/2026

- MISSÃO: reauditória de 2 refs entregues após a leva 3 (1× Agente 91/Terra IaC+deploy, 1× Agente 05/Luma triagem E2E).
- REGIME: SOMENTE-LEITURA em código; evidências via `git show`/`git diff`/`git ls-tree` nos worktrees sparse-checkout (nenhum arquivo de produto lido da working tree).
- Critério aplicado: `format:check` (biome), diff cirúrgico vs base `ae395c348e`, secrets, testes quando viável.

---

## REF 1 — `595bbe4355` · branch `onda-032/pend184-iac-audit` · worktree `onda-032-pend184/wt-91-iac`

### Escopo auditado
Commits desde `ae395c348e` (5 commits):
- `8ec0e693d9` — remove IP/PEM hardcoded dos scripts deploy EC2 (`deploy-ec2.sh`, `deploy-ec2.ps1`, `deploy-aws.ps1`, `.gitignore`)
- `90438bf361` — Terraform AWS rascunho (`infrastructure/terraform/**`, 11 arquivos, +567)
- `91881064a0` — relatório `.agents/runs/20261201-agente91-pend184.md` (auditado antes: APROVADO_COM_RESSALVAS, R1 hostkey)
- `0c22baf349` — follow-up R1: `StrictHostKeyChecking=accept-new` em `deploy-ec2.sh` (5× scp + 1× ssh) + nota no relatório
- `595bbe4355` — follow-up R1: idem em `deploy-ec2.ps1` (1× scp + 1× ssh) + nota no relatório

### Verificações
1. **R1 (hostkey) — RESOLVIDO**: `git grep "StrictHostKeyChecking=no" 595bbe4355` → zero ocorrências em scripts. Todos os invocations ssh/scp agora usam `-o StrictHostKeyChecking=accept-new` (registra host key na 1ª conexão — anti-MITM parcial, sem prompt interativo que travava deploy não-interativo). `deploy-aws.ps1` já estava saneado (9× accept-new).
2. **Paridade ps1 × sh — OK**: `deploy-ec2.sh` tem 6 chamadas (5 scp + 1 ssh), todas com accept-new (`bash -n` OK); `deploy-ec2.ps1` tem 2 chamadas (1 scp + 1 ssh), ambas com accept-new. ps1 usa `param()` + env vars com guards fail-closed (`BIRTHHUB_EC2_HOST`/`BIRTHHUB_SSH_KEY`/`BIRTHHUB_EC2_USER`).
3. **Secrets — LIMPO nos scripts**: IP `3.143.251.44` e caminho `C:\Users\marce\...pem` removidos de `deploy-ec2.sh`, `deploy-ec2.ps1`, `deploy-aws.ps1` (grep na ref: zero matches). Host/chave agora fail-closed via env/args.
4. **Terraform — LIMPO**: `variables.tf` sem defaults sensíveis (region `sa-east-1`, instance `t3.small`, `allowed_ssh_cidr` default `""` = sem SSH direto, `key_name` default `""` = SSM preferido); `compute.tf` com EBS `encrypted=true`, IMDSv2 `required`, `ignore_changes=[ami]`; AMI via `data.aws_ami` (sem ID fixo); sem chaves/tokens/senhas em nenhum `.tf`. `.gitignore` ganhou regras corretas de Terraform (state/tfvars nunca versionados, lock file versionado).
5. **Diff cirúrgico**: `git diff --stat ae395c348e..595bbe4355` → 16 arquivos, todos dentro do escopo PEND-184 (scripts deploy, `.gitignore`, `infrastructure/terraform/**`, relatório `.agents/runs/`). Nenhum arquivo de produto/`src/`/`tests/` tocado.
6. **format:check (biome)**: NÃO APLICÁVEL — diff contém apenas `.sh`, `.ps1`, `.tf`, `.md`, `.gitignore`, `.hcl`; biome não formata esses tipos. `bash -n deploy-ec2.sh` → OK. `terraform validate` não executado (terraform CLI indisponível neste host / sparse checkout sem `.terraform`); o relatório do autor declara validate Success — aceito como evidência do executor, não re-verificado.
7. **Testes**: não aplicável (infra/scripts/docs).

### Ressalva registrada (não bloqueante)
- O IP `3.143.251.44` permanece citado em `docs/operations/DEPLOY_EC2.md`, `docs/deploy/producao.md` e no próprio relatório `.agents/runs/` — documentação, não segredo; o relatório do autor já registra handoff para atualizar quando o EIP do Terraform existir. Fora do escopo desta branch.

### VEREDITO: **APROVADO**
Os 2 follow-ups sanearam integralmente R1 com paridade entre `.sh` e `.ps1`; nada mais mudou desde a auditoria anterior além das notas no relatório.

---

## REF 2 — `0519995286` · branch `onda-pend145/e2e-27-falhas` · worktree `onda-pend145-e2e`

### Escopo auditado
Commit único `0519995286` (docs-only, Agente 05/Luma): triagem das 27 falhas E2E do run CI 46196444714 (ONDA-010 T07).

### Verificações
1. **Docs-only — CONFIRMADO**: `git show --stat 0519995286` → 1 arquivo, `.agents/runs/20261201-agente05-pend145.md` (+125 linhas). `git diff ae395c348e..0519995286 --stat` → idêntico. Zero código alterado.
2. **Classificação consistente com a base — CONFIRMADO**: `git ls-tree ae395c348e` prova que em `ae395c348e`:
   - `src/config/feature-flags.ts` — **ausente**;
   - `src/features/landing/v2`, `src/components/layout/v2`, `src/components/ui/v2`, `src/components/states/v2` — **ausentes**;
   - único "v2" residual é `src/features/intelligence/commercial-v3/assets/08_METADATA/ORIGEM_V2_HABILIDADES.json` (asset de metadados, não relacionado) e o módulo de produto `src/features/feature-flags/**` (o próprio relatório o desambigua como não-relacionado);
   - `src/features/landing/pages/Landing360.tsx` existe e contém os seletores citados (`.b360-feature-card` confirmado via `git grep` na base).
   → A tese "25 falhas = design-v2 removido na base" é consistente com o estado real da árvore em `ae395c348e`.
3. **Honestidade metodológica — OK**: o relatório declara explicitamente a limitação ambiental (sem Docker/Postgres → suíte E2E não re-executada; classificação por evidência estática + diff `9dbb4445→ae395c348e`), classifica `command-palette` como PROVÁVEL (não confirmado) e as 3 ocorrências a11y como DEPENDE-OUTRO-PEND com handoff ao Squad 30 — sem inflar certeza.
4. **Secrets**: nenhum (relatório contém IDs de run/paths de evidência locais `D:\PRESERVACAO\...`, aceitável como metadado operacional).
5. **format:check (biome)**: NÃO APLICÁVEL — `.md` fora do escopo do biome; relatório declara o mesmo.
6. **Testes**: não aplicável (docs-only).

### Ressalva registrada (não bloqueante)
- A confirmação final das 25 falhas depende de re-execução do `playwright-ci.yml` na candidata — pendência já declarada pelo próprio relatório (§5/§6) e fora do escopo deste commit docs-only.

### VEREDITO: **APROVADO**
Commit cirúrgico (docs-only em `.agents/runs/`), classificação verificável e consistente com a árvore real da base; limitações e pendências declaradas com honestidade.

---

## RESUMO EXECUTIVO

| Ref | Escopo | Veredito |
|---|---|---|
| `595bbe4355` (Terra, PEND-184) | 5 commits: saneamento deploy scripts + Terraform AWS rascunho + 2 follow-ups R1 | **APROVADO** |
| `0519995286` (Luma, PEND-145) | 1 commit docs-only: triagem 27 falhas E2E | **APROVADO** |

- Leva 4: **2/2 APROVADOS**, zero reprovados, zero ressalvas bloqueantes.
- Pendências carregadas (não bloqueiam): re-execução CI Playwright para confirmar as 25 falhas; correções a11y (Squad 30, pacote aprovação visual); atualização dos docs de deploy quando o EIP Terraform existir.
- Auditoria realizada 100% via `git show`/`git diff`/`git ls-tree` (worktrees sparse) — regime somente-leitura respeitado; este parecer é o único arquivo escrito.
