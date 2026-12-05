# MISSAO_ATIVA — AGENTE-00 · PENDÊNCIAS DA FASE P2

- MISSÃO_ID: AGENTE-00-20261130-P2
- Sessão/ferramenta: devin-desktop (coordenação)
- Regime: COORDENAÇÃO — escreve apenas artefatos centrais, locks, checkpoints e handoffs. Zero código de produto, zero auditoria, sem merge, push, deploy, force-push, reset, clean, prune ou gc.
- Agente(s): 00-Astra
- Início: 2026-11-30 (horário local)
- Expira: +4h — renova a cada marco
- Status: ENCERRADA (2026-11-30 — T01–T08 entregues; relatório ao usuário emitido; nada mergeado/publicado/excluído)
- Escopo autorizado: T01–T08 das pendências da Fase P2 (relatório consolidado `.agents/runs/20261130-fase-p2-relatorio-consolidado.md`). Inclui: handoffs de transplantação 021 e PEND-171, handoff de pareceres ao 09, atualização da Tabela Única de Refs, diagnóstico (sem executar) de saúde do .git, registro de exceções/pré-requisitos da ONDA-025, atualização do estado central e trace dos locks P2.
- Fora de escopo: parte da ONDA-019 referente ao projeto AOC (projeto separado); locks da fase P1 (003, 005, 007, 033) — com o humano.
- Worktree exclusiva: N/A (regime coordenação — sem escrita em código)
- Proibições: sem merge na main, push, deploy, force-push, reset, clean, prune, gc; nunca git add -A nem reset --hard em worktree index-only; sem exclusão de branches/worktrees/locks; sem segredos nem PII; não executar o transplante da 021 nem o reparo do .git (T05 = só propor).
- Checkpoints: .agents/runs/20261130-agente00-p2-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar.
