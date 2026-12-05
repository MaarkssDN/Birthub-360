# Run 20261201 — Agente 02 (Bento) — npm ci na candidata-integrada-20261129

Agente / Onda / Branch: 02 Bento / homologação (ONDA-025/036) / worktree candidata-integrada-20261129 @ ae395c348e (sem branch própria; nenhum commit)
Lock: .agents/MISSAO_ATIVA-AGENTE-02-20261201-NPMCI-CANDIDATA.md

## Status: BLOQUEADO (requer 00 + humano: lockfile) — critério de sucesso NÃO atingido

## Ambiente (VALIDADO)
- node v22.23.5 / npm 10.9.9; engines node >=20 → OK.
- package-lock.json lockfileVersion 3; dependências da raiz idênticas às do package.json; ambos sem alteração local (último commit no lock: 4ecbfe0fb4).

## Execuções
1. 18:23 `npm ci --no-audit --no-fund --loglevel=verbose --logs-max=50 --logs-dir=<scratch>` (PowerShell, background) → EXIT -1/255 após ~46 s, sem linha de erro. Debug log para na linha 18 (`idealTree buildDeps`, `fetch manifest esbuild@^0.28.2`, `placeDep ROOT esbuild@0.28.2 KEEP for tsx`). Sem EBUSY/EPERM/rede; nenhum evento de crash no Windows → término abrupto externo (provável kill por outra sessão/harness; NÃO comprovado).
2. 18:24 mesmo comando via Start-Process (PID 20512) → às 19:25 ainda vivo, 60 min em idealTree, 1 GB RAM, ~15 conexões ao registry (Cloudflare 104.16.x), CPU baixa; node_modules intocado (1256 pastas, sem .package-lock.json, sem .bin/tsc). Deixado rodando.

## Causa raiz (evidência)
`npm ci` não deveria precisar resolver a árvore pela rede. O lockfile está incompleto:
- 392 de 2550 entradas de `packages` sem `resolved` (ex.: node_modules/@babel/*);
- `node_modules/tsx/node_modules/esbuild` 0.28.1 sem `resolved`, enquanto a raiz tem esbuild 0.28.2 e tsx pede ~0.28.0 → o npm refaz a árvore (placeDep) buscando packuments no registry.
Com 392 manifests a buscar numa máquina/disco lentos e rede lenta, a fase idealTree leva > 1 h; qualquer kill externo nessa janela produz exit sem mensagem (tentativas anteriores de 00 e tentativa 1 aqui).
Causa está no package-lock.json (dono: 00 + humano) → fora do domínio do 02; não alterado.

## Critério de sucesso
- node_modules/.package-lock.json: NÃO EXISTE
- npx tsc -v: NÃO EXECUTADO (tsc ausente)
- worktree-health.sh: NÃO EXECUTADO

## Recomendação (decisão do 00/humano)
A) Aguardar PID 20512 terminar (pode concluir; lento). B) Regenerar lockfile íntegro (`npm install --package-lock-only` numa branch própria, revisado pelo 09) e então `npm ci`. C) Como contingência só para gates locais: `npm install --no-audit --no-fund` na worktree (altera o lock localmente — exige autorização explícita).
Handoff: .agents/handoffs/onda-25/02-para-00-lockfile-incompleto-candidata.md

## Proibições respeitadas
Sem commit/push/merge/reset/clean/prune/gc; nenhum lock removido; nenhuma outra worktree tocada; node_modules não apagado.

## Adendo 2026-12-01T19:33:28 — decisão do 00 (cópia de node_modules)
- Verificado: ae395c348e e a3c425a5a5 têm o mesmo package-lock.json (d96cd071c2) e o mesmo package.json (62f388a0e5); a origem handoff-59-drift-monitor-v2 @ a3c425a5a5 tem node_modules\.package-lock.json.
- Encerrar o PID 20512 e apagar o node_modules parcial: NEGADO pelo classificador de permissões da sessão (Destructive Actions). Não contornado. robocopy NÃO EXECUTADO.
- Estado: BLOQUEADO — precisa de aprovação do usuário nesta sessão ou de execução manual pelo humano.
- O defeito do lockfile (392 entradas sem resolved + esbuild aninhado 0.28.1) continua aberto via handoff 02→00.

## Adendo 2026-12-01T22:00:12 — execução autorizada pelo humano
- Humano autorizou nesta sessão: npm ci PID 20512 encerrado; node_modules parcial removido. Na primeira remoção ficaram 154 pastas com arquivos "em uso por outro processo" (nenhum processo com a candidata na linha de comando; provável AV/indexador/delete-pending; não comprovado). Na segunda remoção restaram 22 arquivos.
- robocopy handoff-59 → candidata (/E /MT:8 /R:2 /W:5): EXIT 9. Arquivos: 194957 no total, 194796 copiados, 161 ignorados (já idênticos), 0 FALHA. Diretórios: 1239 FALHA (0 falhas de arquivo; por isso considerado funcional — falha de diretório não investigada a fundo). 1,93 GB em 1h39.
- node_modules\.package-lock.json: EXISTE (copiado da origem, mtime 30/11 17:45).
- npx --no-install tsc -v → Version 6.0.3 (TESTADO).
- worktree-health.sh candidata ae395c348e → REPROVADO apenas por: FAIL lock git presente .git/worktrees/candidata-integrada-20261129/locked ("locked initializing"). Demais PASS (HEAD==ae395c348e, node_modules, tsc, vitest presentes).
- O lock git NÃO foi removido (proibido; requer humano/00).
- Defeito do lockfile (392 sem resolved + esbuild aninhado) segue aberto via handoff 02→00.
