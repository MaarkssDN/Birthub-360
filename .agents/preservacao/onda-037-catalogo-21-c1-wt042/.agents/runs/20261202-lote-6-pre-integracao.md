# LOTE 6 (Infra e CI) — pré-integração (SOMENTE LEITURA) — Agente 94 Tess — 2026-12-02
Status: análise com git merge-tree (nenhum merge real, commit, branch ou worktree criado; terraform NÃO executado).
Base simulada: abe2fbfafb (integracao/consolidacao-final, contém lotes 1 e 2) + branches do lote 3 (t03-contratos, t04-consolidar, harvest/044-b t02-schedulers, pend135-whatsapp-consent).

## Resultado por branch (merge-tree --write-tree)
| Branch (HEAD) | vs abe2fbfafb | vs lote 3 | Regra de resolução |
|---|---|---|---|
| onda-032/pend184-iac-audit (595bbe4355) | `.gitignore` | t04: cnpj.util.ts/enrichment.service.ts; pend135: whatsapp.service(.send.test).ts, whatsappMessage.service.ts (*) | .gitignore: UNIÃO dos dois blocos (schemathesis da base + bloco Terraform/IaC do 91). |
| onda-032/pend184-app-metrics (a85ba003df) | `.gitignore` (mesmo hunk) | idem (*) | Já resolvido no merge anterior se iac-audit entrar antes (app-metrics contém iac-audit). |
| onda-016/pend134-105-175 (1222c571e5) | enforce-governance.yml, bugReport.api.ts, whatsapp.service.send.test.ts | t03: offlineSync.idempotency.test.ts; t04: cnpj.util/enrichment.service; pend135: whatsapp.service(.send.test), whatsappMessage.service | workflow: manter pin SHA checkout v7.0.1 + comentário PEND-105 (lado branch só acrescenta comentário). bugReport.api.ts: lado BASE (regex de redação mais amplo: auth_token, bearer, credential, signature, sig) — nunca reduzir redação de segredo. enrichment/cnpj/whatsapp/offlineSync (X1b): integrar sobre ponta APROVADA do lote 3 e resolver hunk a hunk, preservando consentimento WhatsApp/opt-out (lote 3) e somando só o delta PEND-134/175; comparar listas it()/describe(). Reflow biome por último. |
| onda-033-docker-hardening (3bd7e39fc2) | docker-compose.yml, docker-compose.postgres-local.yml | nenhum | Pins: lado BASE (digests sha256 de redis/meilisearch/minio + alpine:3.21), conforme aceite; descartar tags redis:7.4.12/meili v1.57.0/alpine:3.24 da branch. Fail-closed de segredos: manter (já na base). |

(*) Os conflitos das branches pend184 contra o lote 3 são artefato de base antiga (merge-base ae395c348e): pend184 não toca esses arquivos (diff só .gitignore, deploy-*, infrastructure/terraform/**, .agents/runs). Sobre integracao/lote-3 (que contém abe2fbfafb) não devem reaparecer — confirmar ao montar.

## Arquivos compartilhados
- docker/postgres/Dockerfile e docker-entrypoint-tls.sh: blob idêntico em abe2fbfafb e onda-033 (65a0e055…, 8a97d210…) — OK.
- LeadUseCases.ts: pend134 == pend135-whatsapp-consent (578e0499…) — OK (≠ abe2fbfafb, esperado: entra pelo lote 3).
- businessWindow.ts: nenhuma branch do lote 6 toca src/shared/domain/businessWindow.ts — regra: manter versão do lote 3/base.
- Workflows: único workflow tocado é enforce-governance.yml (pin de action); nenhuma branch reintroduz allow-ghsas/waiver. agente/94-ci-eol-allowghsas permanece FORA.

## onda-033 = PEND-185 do lote 1?
`git cherry -v abe2fbfafb onda-033-docker-hardening`:
- `-` 257428c5d2 fix(docker): segredos fail-closed… (PEND-185) — patch-id 1cbdddc6ac80 == base 38bbc8719f → JÁ DENTRO.
- `+` 1163a7941a chore(docker): fixar tags/digests de imagens e alinhar flags do Trivy (ONDA-033/T04) — NOVO (origem dos conflitos de pin; Dockerfile/composes/Trivy).
- `+` 3bd7e39fc2 chore(agents): recriar lock MISSAO_ATIVA-ONDA-033 — NÃO integrar (lock operacional).
Conclusão: o patch PEND-185 é o mesmo; a branch traz ADICIONALMENTE o T04 de pins. Recomendo cherry-pick -x só de 1163a7941a, resolvendo pins pelo lado da base, e conferir se as flags do Trivy mantêm severidade HIGH/CRITICAL fail-on (parecer 09 deve cobrir).

## Ordem proposta (sobre ponta aprovada de integracao/lote-3)
1. onda-032/pend184-iac-audit (merge --no-ff; .gitignore união)
2. onda-032/pend184-app-metrics (merge --no-ff)
3. onda-033-docker-hardening (cherry-pick -x 1163a7941a; pins da base; sem commit de lock)
4. onda-016/pend134-105-175 (merge --no-ff; X1b hunk a hunk; depois `biome format` do reflow como último commit)

## Não executado
merge real, tsc/lint/vitest, gitleaks, terraform plan/apply (não autorizado).
