# MISSAO_ATIVA — ONDA-021-P2 · Integrações P0

- MISSÃO_ID: ONDA-021-P2 (retomada autorizada pela missão FASE P2 do usuário, 30/11/2026)
- Sessão/ferramenta: devin-desktop-p2-onda-021 (Devin Desktop, subagente executor)
- Regime: EXECUÇÃO
- Agente(s): executor ONDA-021 (wave session); auditoria final pelo Agente 09 em sessão separada
- Início: 2026-11-30 13:33 · Expira: 2026-11-30 17:33 (renovar a cada checkpoint)
- status: ENCERRADA (2026-11-30 ~15:05 -03:00 — relatório: .agents/runs/20261130-onda-021-p2-relatorio.md; checkpoints 1-3)
- Escopo autorizado: Revalidar as correções reportadas para consumer Bitrix webhook, CNPJ e calendário (o histórico de 94/94 testes não equivale a aprovação atual). Corrigir efetivamente worker registration, idempotência, retry/DLQ, connectionId, proveniência e verificação de CNPJ, além de IDs/links de agenda reais com comportamento fail-closed. Coordenar com ONDAS 012, 027 e 034. Travas: proibido aceitar o primeiro resultado de busca como identidade confirmada, inventar eventos ou executar replay/live writes. Ownership: 021 é dona de bitrix consumer, CNPJ e calendar — 022 não toca esses arquivos.
- Worktree exclusiva: D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes · Branch: onda-021/p2-integracoes · SHA base: ecacbde607
- Proibições: sem merge na main, push, deploy, force-push, reset, clean, prune, gc; nunca git add -A nem reset --hard em worktree index-only; sem replay/live writes; sem aceitar primeiro resultado de busca como identidade confirmada.
- Checkpoints: .agents/runs/20261130-onda-021-p2-<executor>-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar o lock.
- Nota: lock retroativo anterior (MISSAO_ATIVA-ONDA-021.md, ENCERRADA_COM_PENDENCIAS) preservado; este lock o sucede por ordem expressa da missão FASE P2.
- ADENDO Agente 00 (2026-11-30, missão AGENTE-00-P2 T01/T08): o encerramento acima ocorreu SEM commit do entregável — as correções existem apenas como working tree na worktree index-only frágil `onda-021-p2/wt-integracoes` (~12.832 deleções staged pré-existentes). A onda NÃO está materialmente encerrada: a transplantação está despachada em `.agents/handoffs/00-para-executor-021-transplantacao.md` sob lock NOVO `MISSAO_ATIVA-ONDA-021-TRANSPLANTE.md`, e o parecer do Agente 09 sobre o SHA final é pré-requisito de publicação (ONDA-036). Worktree original preservada intacta — proibido qualquer comando que mexa no índice dela. Registrado para deliberação humana.
