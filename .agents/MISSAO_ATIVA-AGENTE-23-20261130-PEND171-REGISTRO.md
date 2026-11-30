# MISSAO_ATIVA — AGENTE 23 (PINA) · PEND-171 REGISTRO do worker bitrixDriftScan

- MISSÃO_ID: B360-AGENTE23-PEND171-REGISTRO-20261130
- Regime: EXECUÇÃO
- Agente: 23-Pina (Squad 20 · Runtime, Filas e Workers — propriedade de `src/lib/queue/**` e workers BullMQ)
- Autorização: missão direta do orquestrador (PEND-171 residual — registrar `bitrixDriftScan` no entrypoint de workers)
- Início: 2026-11-30
- Expira: 2026-12-01
- Status: EM_EXECUCAO (reaberta 2026-11-30 — follow-up autorizado pelo orquestrador: registrar `createBitrixDriftScanWorker` também em `worker.ts`, entrypoint de produção, para fechar o gate `worker-registry-parity.test.ts` e fazer o scan executar em produção)
- Escopo autorizado (adendo follow-up): editar SOMENTE `worker.ts` (raiz do repo) replicando o padrão `bitrixExtractionPurge` para `bitrixDriftScan` — import, instanciação, entrada em `workers[]` e `await scheduleBitrixDriftScanJob()` no callback de schedules — mais lock/relatório em `.agents/`.
- Escopo autorizado: UM commit na branch `handoff/59-drift-monitor-bitrix-v2` (worktree `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor-v2`, HEAD `054003993ac1d48df4046dbda82d4acece213b80`) adicionando import + create + schedule de `createBitrixDriftScanWorker`/`scheduleBitrixDriftScanJob` em `src/bootstrap/workers.ts`, seguindo o padrão `bitrixExtractionPurge`. Lock e relatório em `.agents/`.
- Fora do escopo: qualquer outro arquivo de código (inclui `worker.ts` — ver pendência no relatório); push, merge, deploy, force-push, reset, clean, prune, gc; checkout principal `D:\Github\Birthub-360`; worktrees/locks de outros agentes; `git add -A`/`.` (somente add por lista explícita).
- Entrega: `.agents/runs/20261130-agente23-pend171-registro.md` com SHA completo e evidências de verificação.
- Encerramento: Status ENCERRADA com resultado e SHA. NUNCA apagar.
