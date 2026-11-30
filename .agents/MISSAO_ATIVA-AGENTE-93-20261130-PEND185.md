# MISSAO_ATIVA — AGENTE 93 · MAX · PEND-185 (30/11/2026)

- MISSÃO_ID: B360-AGENTE93-PEND185-20261130
- PAPEL: Agente 93 — Max (Squad 90 · Infra/Containers e Builds Docker)
- DATA/INÍCIO: 2026-11-30
- ESCOPO: PEND-185 — segredos default em docker-compose (INFISICAL_ENCRYPTION_KEY=0000..., LiveKit --dev/devkey) + TLS private key em build time (docker/postgres) + docker-publish sem Trivy/environment — alinhar docker-publish a production.yaml. Base: candidata consolidada `ae395c348e`. Worktree exclusiva: `D:\Github\Birthub-360-worktrees\onda-016-pend185`, branch `onda-016/pend185-compose-secrets`.
- REFERÊNCIAS: inventário `10-INVENTARIO-MESTRE-DE-PENDENCIAS.csv` linha PEND-185; relatório ONDA-016-T08 (release gate); relatório ONDA-033-T05 (`RELATORIO-ONDA033-T05-pend185-fix.md`, commit `257428c5d2` — cherry-pick candidato, ainda não ancestral de ae395c348e).
- REGIME: sem push/merge/deploy/force-push/reset/clean/prune/gc; não tocar checkout principal nem outras worktrees; sem git add -A; não remover segredos reais de .env (só defaults inseguros commitados); não commitar segredos novos. Propriedade .github/workflows: Agente 08/94 — alteração autorizada pela missão PEND-185 (responsáveis 93-Max/94-Tess); registrar no relatório.
- STATUS: ENCERRADA (2026-11-30) — relatório em `.agents/runs/20261130-agente93-pend185.md`; commits `38bbc8719f` (cherry-pick ONDA-033-T05) + `0328dc4c4d` (docker-publish Trivy/environment).
- Encerramento: trocar para ENCERRADA com data e relatório em `.agents/runs/20261130-agente93-pend185.md`. NUNCA apagar o lock.
