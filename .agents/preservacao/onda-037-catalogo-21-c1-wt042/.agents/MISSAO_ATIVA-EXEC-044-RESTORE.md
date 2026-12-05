# MISSAO_ATIVA · EXEC-044-RESTORE

- **MISSÃO**: EXECUTOR 044-A — RESTORE DA WORKTREE CANDIDATA (BIRTHUB 360), ONDA-044 retomada (passo 1: completar restore de blobs do partial clone).
- **PAPEL**: executor
- **SESSÃO**: Devin Desktop (Devin CLI)
- **ABERTURA**: 2026-12-01 ~12:11 (hora local)
- **EXPIRAÇÃO**: 2026-12-01 16:11 (lock +4h). Encerramento por ADENDO — nunca apagar.
- **STATUS**: CONCLUIDA (adendo 2026-12-01 ~13:25 — restore verificado, relatório emitido; lock mantido, não apagado)

## Worktree / Branch exclusivos

- Worktree alvo (única escrita de restore): `D:\Github\Birthub-360-worktrees\candidata-integrada-20261129`
- Branch: `integracao/candidata-consolidada-20261129` @ `ae395c348e` (partial clone `blob:none`)
- Artefatos de coordenação: `D:\Github\Birthub-360\.agents\` (locks, `.agents/runs/`)
- Relatório final: `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\32-ONDAS-DE-EXECUCAO\ONDA-044\RELATORIO-044-RESTORE.md`

## Regime

Execução em worktree isolada. Zero merge, push, deploy, force-push, `reset --hard`, `clean`, `prune` ou `gc`. Somente leitura fora da worktree candidata + escrita de artefatos de coordenação.

## Escopo autorizado

1. Completar restore sequencial de blobs faltantes (checkout/restore por lotes com retry).
2. Verificação de integridade: `git status`, `git ls-files` vs arquivos restaurados, spot-check SHA-256 em amostra.
3. `npm install/ci`: NÃO autorizado → registrar como pendência.
4. Checkpoints: `.agents/runs/AAAAMMDD-044-restore-<n>.md`.

## Proibições

- Nenhuma escrita fora da worktree candidata e de artefatos `.agents/`/relatórios.
- Não reparar a worktree original em caso de falha no health gate — PARE e reporte.
- Não executar `git worktree remove`, `git gc`, `git prune`, `git fetch` destrutivo.

## Dependências

- Coordenação: lock `MISSAO_ATIVA-ONDA-044-RETOMADA.md` (Agente 00).
- Paralelo: `MISSAO_ATIVA-EXEC-044-HARVEST.md` (Executor 044-B — harvest de trabalho não commitado, escopo disjunto).
