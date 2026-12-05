# CHECKPOINT 1 — ONDA-021 TRANSPLANTE (executor: Agente 50 — Atlas, Claude Code)

- Data: 2026-11-30 ~16:15 -03:00
- Lock: `.agents/MISSAO_ATIVA-ONDA-021-TRANSPLANTE.md` (EM_EXECUCAO)

## PASSO 0B — situação verificada
- Locks `packed-refs.lock`, `AUTO_MERGE.lock`, `index.lock`, `HEAD.lock` ausentes em `D:\Github\Birthub-360\.git`.
- Presentes e PRÉ-EXISTENTES (não reapareceram; nenhum removido por este executor):
  `.git/gk/applied.lock` (27/11 16:25, estado do GitKraken), `.git/gk/config.lock` (27/11 12:56, GitKraken),
  `.git/objects/maintenance.lock` (25/11 12:58, 0 bytes, `git maintenance`). Não são checados pelo
  health gate e não bloqueiam `worktree add`/commit. Registrado para o 00/humano.
- Worktree frágil `wt-integracoes` (SOMENTE LEITURA): HEAD `ecacbde607223f1515f7c5fc61343617b40e3b92`,
  branch `onda-021/p2-integracoes`. `git status --porcelain --untracked-files=all` = 25.658 linhas:
  12.832 `D ` (deleções staged do formato index-only) + 12.826 `??` (toda a working tree aparece como
  untracked, porque o índice está vazio). Por isso o status sozinho não distingue o entregável.

## Método de extração do entregável (somente leitura)
1. `git ls-tree -r HEAD` (blob por caminho) × `git hash-object --stdin-paths` dos 12.826 untracked.
2. Resultado: 116 MOD, 9 MISSING, 3 NEW. Os 3 NEW/3 MISSING de `public/tools/social-selling/*.html` são
   artefato de aspas no porcelain (blobs idênticos a HEAD, conferido). 6 MISSING reais
   (`.vscode/*`, `assets/.aistudio/.gitignore`, `v2.0-entregue.tar.gz`, `scripts/test-swarm.ts`,
   `skills-lock.json`) = ausentes da working tree frágil, NÃO reivindicados pelo relatório 021 → fora do entregável.
3. Para cada MOD: `git show HEAD:<p>` × arquivo com `git diff --no-index --ignore-cr-at-eol --numstat`.
   99 são só CRLF/LF (checkout Windows, autocrlf=true) → fora do entregável.
   **17 com mudança real de conteúdo = exatamente a lista do handoff/relatório 021.** Sem divergência.

## Próximo marco
- `git worktree add ... wt-integracoes-v2 -b onda-021/p2-integracoes-transplante ecacbde607` → FEITO (16:10).
- `npm ci --ignore-scripts` na v2 → em execução. Depois: health gate, cópia, hashes, add por lista, tsc, vitest, commit.
