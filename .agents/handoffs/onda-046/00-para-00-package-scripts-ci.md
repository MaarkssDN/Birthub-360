De: 00 — Astra (executor ONDA-046)
Para: 00 — Astra / orquestrador humano (aprovação de package.json, AGENTS.md §15) e 94 — Tess (CI)
Onda: 046
Status: aberto
Prioridade: normal
Bloqueador-ref: —
Sprint destino: pós-ONDA-046 (somente com autorização humana)

## Problema
Os validadores novos rodam via `node scripts/ci/<script>.mjs`. Não existem entradas em `package.json` nem job no CI; isso é intencional (guardrails em modo advisory, DEL-V3-02) e porque `package.json` exige aprovação explícita.

## Arquivo(s) envolvido(s)
`package.json` (scripts), `.github/workflows/**` (94 — Tess)

## Evidência
`.agents/runs/onda-046-relatorio.md` (comandos e saídas medidas).

## Alteração necessária
Se o humano autorizar: adicionar `check:skill-budget`, `check:unicode`, `check:personal-paths`, `check:catalog` ao `package.json` e um job advisory (continue-on-error) no CI. Nenhuma passagem para `blocking` sem autorização humana.

## Teste esperado
`node scripts/ci/check-skill-budget.mjs --strict` e demais validadores retornam 0 na árvore atual.

## Contexto adicional
`js-tiktoken` é transitivo (sem entrada em package.json): o medidor degrada para a estimativa chars/4 quando ausente.
