De: 02 — Bento
Para: 00 — Astra
Onda: 25 (homologação) / 36 (publicação)
Status: aberto
Prioridade: bloqueador
Bloqueador-ref: gates da candidata-integrada-20261129
Sprint destino: atual

## Problema
`npm ci` na candidata-integrada-20261129 @ ae395c348e não conclui: fica > 1 h em idealTree buscando packuments no registry (ou é morto sem mensagem).

## Arquivo(s) envolvido(s)
package-lock.json (dono 00 + humano)

## Evidência
392/2550 entradas sem `resolved`; `node_modules/tsx/node_modules/esbuild` 0.28.1 sem `resolved` em conflito com esbuild raiz 0.28.2. Detalhes: .agents/runs/20261201-02-npmci-candidata.md

## Alteração necessária
Decidir: aguardar PID 20512, regenerar lockfile íntegro (com revisão do 09) ou autorizar `npm install` local como contingência.

## Teste esperado
node_modules/.package-lock.json existe; `npx tsc -v` responde; worktree-health.sh ... ae395c348e → APROVADO.

## Contexto adicional
Ambiente node/npm OK. Nada commitado.
