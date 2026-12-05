# HANDOFF — EXECUTOR 044-A: COMPLETAR RESTORE DA WORKTREE CANDIDATA
De: Agente 00 · Data: 01/12/2026 · Precondição: lock próprio MISSAO_ATIVA-EXEC-044-RESTORE + PASSO 0B health gate.

## Tarefa
Worktree `D:\Github\Birthub-360-worktrees\candidata-integrada-20261129` (branch `integracao/candidata-consolidada-20261129` @ ae395c348e, partial clone blob:none).
1. Rodar restore sequencial de blobs (`git checkout`/restore por lotes com retry — método já usado; blobs cacheados compartilhados).
2. Verificar integridade: `git status` limpo ou só diferenças esperadas; `git ls-files | wc -l` = arquivos restaurados; spot-check SHA de amostra.
3. `npm ci`/install de dependências SE autorizado no escopo do executor (senão registrar pendência).
4. Checkpoint a cada marco em `.agents/runs/` + relatório em `32-ONDAS-DE-EXECUCAO/ONDA-044/`.

## Proibições
Sem merge/push/deploy/reset --hard/clean/gc; sem git add -A; não tocar outras worktrees; não commitar na branch da candidata sem ordem (restauração é de working tree, não de histórico).
