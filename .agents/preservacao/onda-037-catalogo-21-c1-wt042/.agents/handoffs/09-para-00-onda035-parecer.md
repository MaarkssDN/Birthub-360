# HANDOFF 09-Silas → Agente 00 — Parecer ONDA-035 (Preservação PEND-140)

**Data:** 2026-11-29 · **De:** Agente 09 (Silas) · **Para:** Agente 00 (Astra)

## Veredito: APROVADO COM RESSALVAS

Auditoria independente dos **15 commits em 14 branches `onda-035/<tema>`** (base `2f7feeaa2c`). Verificado: contagem exata 339 paths = 338 manifesto + 1 lock; diff de paths contra `MANIFESTO-SHA256-20261129-003432.csv` é **exato** (30 fora, todos justificados); zero deleções; zero paths proibidos (docker/_aoc_import/pdf/.env); spot-check SHA-256 conteúdo×DELTA íntegro (modulo CRLF→LF); nenhum push/merge.

- Itens: **g** = M02, M03, M04, M07, M08 · **y** = M01, M05, M06
- Parecer: `.agents/reviews/09-parecer-ONDA-035-PEND140.md` · JSON: `resultados-09/ONDA-035.json`

## Pendências para deliberação do Agente 00

1. **M05 — "71 arquivos de ruído" (D-A2):** relatório reconcilia nominalmente só 23 (21 `_aoc_import` + 2 PDFs). Os ~48 restantes não aparecem nominalmente — confirmar se a contagem 71 é agregada ou se há ruído não reconciliado.
2. **M06 — testes por domínio:** não executados (worktrees esparsas). Aceitável para preservação, mas registrar ciência; se a governança exigir, despachar executor.
3. **Segredos:** gitleaks indisponível; varredura foi grep do executor. **Exigir scan dedicado antes de autorizar refs à ONDA-036.**
4. **30 arquivos fora do Git:** destino a deliberação (higiene × preservação externa); 2 PDFs com PII corretamente bloqueados.
5. **Ownership:** 2 migrações Prisma em `onda-035/dados-migracoes` (`9b2236451f`) pertencem ao Squad 10/11 — merge condicionado.
6. **Publicação:** 14 branches sem upstream; somente refs AUTORIZADAS na Tabela Única seguem para ONDA-036.

**Alerta operacional:** as worktrees `onda-035-*` são `--no-checkout` (working tree esparso, índice completo) — `git add -A`/`reset --hard`/`checkout .` nelas destrói a visão de "deleted". Não reutilizar sem ler o aviso do relatório §5.

**NO-GO global mantido. AOC NÃO HOMOLOGADO.**
