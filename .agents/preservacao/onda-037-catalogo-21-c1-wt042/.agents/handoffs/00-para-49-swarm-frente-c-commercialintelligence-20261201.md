De: 00 — Astra
Para: 49 — Malu (cópia: 40 — Ravi)
Onda: ONDA-044 (harvest)
Status: aberto
Prioridade: normal
Bloqueador-ref: —
Sprint destino: próxima onda pós-homologação (não bloqueia ONDA-025)

## Problema
O resíduo não commitado da worktree Antigravity swarm-frente-c-hotspots-a84c669d (split de hotspot de
CommercialIntelligence.ts, −1219 linhas, citado em BRANCHES-VAZIAS-f1855a47.md) foi perdido: a worktree
não existe mais em disco e não há commit, reflog nem objeto recuperável (RELATORIO-044-HARVEST.md §d).

## Arquivo(s) envolvido(s)
- CommercialIntelligence.ts (domínio Squad 40/49)
- Referência íntegra: fix/onda004-hotspots-reconciled @ e67a451413 (6 cherry-picks já auditados pelo 09)

## Evidência
RELATORIO-044-HARVEST.md (ONDA-044, item swarm-frente-c: BLOQUEIO / IRRECUPERÁVEL LOCALMENTE);
parecer 09 .agents/reviews/09-parecer-ONDA-044-HARVEST-6SHAs-20261201.md.

## Alteração necessária
Reexecutar o split de hotspot de CommercialIntelligence.ts a partir de base atual, em branch própria
(agente/49-hotspot-commercialintelligence), sem mudança de comportamento, e remover a exceção
correspondente do HOTSPOT_EXCEPTIONS.md (as 9 exceções restantes venceram em 30/11).

## Teste esperado
npx tsc --noEmit; npm run lint; npm run test:architecture (gate de hotspots); testes unitários do módulo
antes/depois sem regressão. Parecer APROVADO do 09.

## Contexto adicional
Fora de escopo da homologação atual (freeze): só iniciar com ordem do 00 após a ONDA-025.
