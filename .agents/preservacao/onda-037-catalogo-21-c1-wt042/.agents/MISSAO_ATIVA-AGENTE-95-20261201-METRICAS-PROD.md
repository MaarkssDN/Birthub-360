# MISSAO_ATIVA — AGENTE 95 (Íon) · Métricas/Alertas de Aplicação em Produção (01/12/2026)

- MISSÃO_ID: B360-AGENTE95-METRICAS-PROD-20261201
- PAPEL: Agente 95 — Íon (Observabilidade, Métricas e Alertas) — EXECUÇÃO
- INÍCIO: 2026-12-01 (-03:00) · EXPIRAÇÃO: +6h
- ORIGEM: PEND-184 (ONDA-032, handoff do Terra/91) — a branch `onda-032/pend184-iac-audit` cobre apenas infraestrutura AWS (Terraform rascunho, NÃO mergeada). Falta observabilidade de APLICAÇÃO em produção: endpoint `/metrics` Prometheus, wiring OTel, filas BullMQ, alertas. Base canônica de produção: single-node EC2 (`docker exec birthhub-app`, containers `birthhub_minio`, `birthhub_qdrant`, Postgres via compose local — ver `docs/operations/PRODUCTION_ARCHITECTURE.md`).
- ESCOPO: investigar prometheus.yml, charts/, dependências @opentelemetry no package.json, endpoint /metrics em src/, dashboards Grafana, docs de observabilidade e scripts de deploy; documentar a lacuna real com evidência; implementar o MÍNIMO VIÁVEL coerente com o existente (endpoint /metrics Prometheus, wiring OTel ou alertas — sem re-arquitetura); referenciar a branch `onda-032/pend184-iac-audit` onde fizer sentido.
- BASE: `ae395c348e` (`integracao/candidata-consolidada-20261129`) — mesma base das missões 20261201.
- WORKTREE/BRANCH: `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-95-metrics` → `onda-032/pend184-app-metrics`.
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`; commit só por lista explícita; não tocar checkout principal nem outras worktrees; sem `terraform apply`; sem credenciais hardcoded.
- RELATÓRIO: `.agents/runs/20261201-agente95-metricas-prod.md`.
- ENCERRAMENTO: status ENCERRADA (data, SHA). NUNCA apagar o lock.
- STATUS: ENCERRADA (2026-12-01, commit `a85ba003df` em `onda-032/pend184-app-metrics`)
