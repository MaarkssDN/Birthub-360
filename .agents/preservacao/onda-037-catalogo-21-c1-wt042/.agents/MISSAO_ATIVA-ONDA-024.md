# MISSAO_ATIVA — ONDA-024 · Código Órfão / Inventário (AUDITORIA)

- MISSÃO_ID: ONDA-024-P2 (retomada autorizada pela missão FASE P2 do usuário, 30/11/2026)
- Sessão/ferramenta: devin-desktop-p2-onda-024 (Devin Desktop, subagente auditor somente-leitura)
- Regime: AUDITORIA (somente leitura — não implementar correções no objeto auditado)
- Agente(s): auditor ONDA-024 (wave session)
- Início: 2026-11-30 13:33 · Expira: 2026-11-30 17:33 (renovar a cada checkpoint)
- status: ENCERRADA (2026-11-30 ~14:2x — parecer APROVADO COM RESSALVAS no SHA ae395c348e; relatório .agents/runs/20261130-onda-024-p2-relatorio.md; relatórios gravados pelo coordenador pois o auditor não dispunha de ferramentas de escrita)
- Escopo autorizado: Preservar integralmente a autorização histórica da onda anterior de mapeamento somente leitura (63 componentes reportados). Revalidar PEND-171/PEND-172, drift monitor, candidatos a arquivamento, consumidores e ownership. Encaminhar correções funcionais à ONDA-034 — executar correção nesta onda apenas se a matriz vigente autorizar explicitamente a ONDA-024 sem qualquer sobreposição de ownership. Travas: proibido remover código, reabrir trabalhos comprovados ou ampliar o escopo por conta própria. SHA auditado a fixar no início (registrar no relatório): recomendado origin/main @ 9dbb4445c9 ou a candidata integracao/candidata-consolidada-20261129 @ ae395c348e — o auditor deve declarar o SHA exato usado.
- Worktree exclusiva: N/A (auditoria somente leitura; usar git read-only/show/diff sobre os SHAs; não criar worktree de escrita)
- Proibições: sem merge na main, push, deploy, force-push, reset, close, prune, gc; nunca git add -A nem reset --hard em worktree index-only; proibido remover código ou alterar o objeto auditado; proibido declarar GO-LIVE.
- Checkpoints: .agents/runs/20261130-onda-024-p2-<auditor>-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar o lock.
