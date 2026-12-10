# MISSAO_ATIVA — AGENTE 95 (Íon) · Métricas/Alertas de Aplicação em Produção (PEND-184) (01/12/2026)

- MISSÃO_ID: B360-AGENTE95-PEND184-METRICAS-20261201
- PAPEL: Agente 95 — Íon (Observabilidade, Métricas e Alertas) — EXECUÇÃO (rascunho permitido; sem credenciais cloud, sem push/deploy)
- INÍCIO: 2026-12-01 (-03:00) · EXPIRAÇÃO: +8h
- ORIGEM: handoff do PEND-184 ("observabilidade zero em prod"). O Terraform rascunho da branch `onda-032/pend184-iac-audit` (Agente 91, commits até `91881064a0`) cobre apenas infra AWS (EC2, CloudWatch StatusCheck/CPU, AWS Backup) e delega explicitamente "métricas de aplicação (/metrics do app, filas, sync)" ao Agente 95 — ver `infrastructure/terraform/observability.tf` (comentário de cabeçalho) e `.agents/reviews/20261201-agente09-reauditoria-pend184-iac.md` (R3).
- ESCOPO: o que falta para observabilidade de APLICAÇÃO em produção sobre a fundação AWS do PEND-184: ponte `/metrics` (Prometheus) → CloudWatch + alarmes de aplicação. Instrumentação da aplicação já existe e está validada em código (`/metrics` com prom-client, `src/lib/queue/metrics.ts`, `httpMetrics`, `alert.rules.yml`, OTel em `src/lib/tracing.ts`) — NÃO re-arquitetar; apenas ligar essa instrumentação ao caminho de produção AWS.
- BASE: `91881064a0` (tip de `onda-032/pend184-iac-audit`) — continuação direta da linha PEND-184.
- WORKTREE/BRANCH: `D:\Github\Birthub-360-worktrees\onda-032-pend184\wt-95-metrics` → `onda-032/pend184-app-metrics` (sparse-checkout: `/infrastructure/`, `/docs/`, `/.agents/runs/`).
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`; commit só por lista explícita; não tocar checkout principal nem outras worktrees; sem `terraform plan/apply` contra infra real; sem segredos reais em commits.
- RELATÓRIO: `.agents/runs/20261201-agente95-metricas-prod.md`.
- ENCERRAMENTO: status ENCERRADA (data, SHA). NUNCA apagar o lock.
- STATUS: EM_EXECUÇÃO
