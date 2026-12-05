# Fila de validação NVMe — lotes de integração (máx. 3 simultâneos)

Formato: `| lote | worktree | início | fim | status |`

| lote | worktree | início | fim | status |
|---|---|---|---|---|
| lote-7 | C:\Users\Marcelo\birthub-wt\valida-lote-7 | 2026-12-02 ~12:20 | 2026-12-02 15:28 | LIBERADO (pausado p/ final; `git worktree remove` sem --force retornou `.git` ausente — pasta preservada sem --force/prune) |

| lote-1 | C:\Users\Marcelo\birthub-wt\valida-lote-1 | 2026-12-02 15:29 | 2026-12-02 16:19 | CONCLUIDA (SHA final `c1520351f9`) |
| lote-2 | C:\Users\Marcelo\birthub-wt\valida-lote-2 | 2026-12-02 15:29 | 2026-12-02 16:07 | CONCLUIDA (SHA final `4dffe261a0`) |
| lote-4 | C:\Users\Marcelo\birthub-wt\valida-lote-4 | 2026-12-02 23:54 | 2026-12-03 00:35 | CONCLUIDA (SHA final `19e5008311`; worktree preservada) |
| lote-6 | C:\Users\Marcelo\birthub-wt\valida-lote-6 | 2026-12-03 00:38 | BLOQUEADO (worktree add falhou: pasta nao criada; .git/worktrees/valida-lote-6 ficou com index.lock+locked — nao removidos) |

| lote-5 | C:\Users\Marcelo\birthub-wt\valida-lote-5 | 2026-12-03 08:42 | 2026-12-03 09:09 | CONCLUIDA (SHA final `b3a3fc1370`) |
