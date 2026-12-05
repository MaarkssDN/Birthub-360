# HANDOFF — Agente 00 → EXECUTOR · Commit do fix PEND-171 (drift monitor)

- Data: 2026-11-30 · Origem: missão AGENTE-00-P2, tarefa T02
- Dono original do trabalho: handoff-59 (59-Ruy / Bitrix drift); risco de perda apontado pela ONDA-024 (achado D-06/E-06)
- Prioridade: ALTA — o fix existe apenas como arquivos não versionados em working tree

## Situação

Worktree `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor`, branch `handoff/59-drift-monitor-bitrix` @ `ae395c348e` (= candidata consolidada, zero commits à frente). Os arquivos do fix existem no disco mas **não estão commitados**:

- `src/features/integrations/bitrix/service/driftScan.ts`
- `src/features/integrations/bitrix/jobs/bitrixDriftScan.worker.ts`
- `src/features/integrations/bitrix/service/__tests__/driftScan.test.ts`

Confirmado por leitura em 30/11 (listagem dos diretórios). `detectBitrixLocalDrift` segue sem caller de produção na candidata — o fix fecha PEND-171 parcialmente (restam gov.br/M365/Zoom/Calendly/IMAP = decisão de produto, fora deste handoff).

## Procedimento (mesmo método da transplantação 021 — RUNBOOK §4)

1. **Lock próprio**: `.agents/MISSAO_ATIVA-PEND171-DRIFT-MONITOR.md` (EXECUÇÃO, escopo = somente este commit, +4h).
2. **Health gate** na worktree `handoff-59-drift-monitor` (`D:\44 ONDAS BIRTHUB 360\APOIO\worktree-health.sh`). Se falhar, reporte — não repare sem aprovação.
3. **Verificar estado real** (só leitura): `git status --porcelain --untracked-files=all` na worktree. Se os 3 arquivos acima forem os únicos do entregável, prossiga; se houver mais, liste e reporte antes de incluir.
4. **Manifesto SHA-256** dos arquivos do entregável.
5. **Decisão de branch** (escolher UMA e registrar):
   - Opção A (preferida): commitar DIRETO na branch `handoff/59-drift-monitor-bitrix` se a worktree estiver íntegra (populada, HEAD = ae395c348e, sem index-lock) — `git add` por lista explícita dos 3 caminhos, commit citando PEND-171.
   - Opção B (se a worktree estiver frágil/index-only): worktree NOVA normal com branch `handoff/59-drift-monitor-bitrix-v2` a partir de `ae395c348e`, copiar os 3 arquivos, conferir hashes, add por lista, commit.
6. **Testes**: rodar `driftScan.test.ts` + suites bitrix relacionadas; `tsc --noEmit`.
7. **Fechamento**: relatório `.agents/runs/20261130-pend171-drift-monitor-relatorio.md`; lock ENCERRADA. Parecer do Agente 09 sobre o SHA final (ver handoff 00-para-09-pareceres-p2.md).

## Proibições

Sem merge/push/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`; não tocar outras worktrees; não incluir arquivos fora do entregável; sem segredos/PII.

## Evidência de origem

- `.agents/runs/20261130-onda-024-p2-relatorio.md` §5 E-05/E-06 e §9 (risco de perda)
- `.agents/runs/20261130-fase-p2-relatorio-consolidado.md` bloqueio #5
