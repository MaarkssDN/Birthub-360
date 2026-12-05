# MISSAO_ATIVA — AGENTE 59 (RUY) · PEND-171 FORMATO

- MISSÃO_ID: B360-AGENTE59-PEND171-FORMATO-20261130
- Regime: EXECUÇÃO
- Agente: 59-Ruy (Squad 50 · Integrações Externas — Observabilidade e Reconciliação de Sync)
- Autorização: missão direta do orquestrador — correção de formato na branch `handoff/59-drift-monitor-bitrix-v2` (reprovação do Agente 09 por `format:check` com 9 arquivos byte-idênticos à base `ae395c348e`)
- Início: 2026-11-30
- Expira: 2026-12-01
- Status: ENCERRADA (2026-11-30 — commit `2d3d3e5651b97eae4dd8a9b2d9ea90d1b1516cc2` em `handoff/59-drift-monitor-bitrix-v2`; format:check verde em 2432 arquivos, 254 testes unitários bitrix verdes, tsc só com erro pré-existente não relacionado em `PrismaCalendarSchedulerPort.ts`; ver `.agents/runs/20261130-agente59-pend171-formato.md`; sem push/merge)
- Escopo autorizado: worktree `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2`, branch `handoff/59-drift-monitor-bitrix-v2` (HEAD `215bb0e559`, descendente direto de `dc2fc24b2f`). Aplicar `npx biome format --write` SOMENTE nos 9 arquivos reportados pelo `biome format src`:
  - `src/features/bug-reports/bugReport.api.ts`
  - `src/features/crm/application/LeadUseCases.ts`
  - `src/features/integrations/bitrix/bitrix.webhook.ts`
  - `src/features/integrations/whatsapp/__tests__/whatsapp.service.send.test.ts`
  - `src/features/integrations/whatsapp/whatsapp.service.ts`
  - `src/features/mobile/__tests__/offlineSync.idempotency.test.ts`
  - `src/features/prospecting/services/enrichment.service.ts`
  - `src/features/prospecting/services/enrichment/__tests__/cnpjDiscovery.test.ts`
  - `src/features/prospecting/services/enrichment/cnpjDiscovery.ts`
  Um commit por lista explícita: `style(bitrix): formatar arquivos herdados da base ae395c348e (PEND-171)`. Lock e relatório em `.agents/`.
- Fora do escopo: qualquer alteração de lógica; push, merge, deploy, force-push, reset, clean, prune, gc; checkout principal `D:\Github\Birthub-360`; worktrees/locks de outros agentes; `git add -A`/`.` (somente add por lista explícita); Postgres/banco (só testes unitários).
- Entrega: `.agents/runs/20261130-agente59-pend171-formato.md` com SHA completo e evidências de verificação.
- Encerramento: Status ENCERRADA com resultado e SHA. NUNCA apagar.
