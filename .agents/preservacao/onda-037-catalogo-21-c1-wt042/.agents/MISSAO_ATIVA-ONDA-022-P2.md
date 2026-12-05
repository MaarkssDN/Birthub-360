# MISSAO_ATIVA — ONDA-022-P2 · Privacidade / WhatsApp

- MISSÃO_ID: ONDA-022-P2 (retomada autorizada pela missão FASE P2 do usuário, 30/11/2026)
- Sessão/ferramenta: devin-desktop-p2-onda-022 (Devin Desktop, subagente executor)
- Regime: EXECUÇÃO
- Agente(s): executor ONDA-022 (wave session); auditoria final pelo Agente 09 em sessão separada
- Início: 2026-11-30 13:33 · Expira: 2026-11-30 18:33 (renovado no checkpoint final)
- status: ENCERRADA (2026-11-30 ~14:55 — relatório: .agents/runs/20261130-onda-022-p2-relatorio.md; SHA final 4cd9304c04; parecer Agente 09 pendente em sessão separada)
- Escopo autorizado: Revalidar o wiring de throttler/presença, criptografia de EmailMessage, opt-out, consentimento e tratamento de PII. Confrontar os achados e requisitos com a ONDA-027 e a ONDA-029. Corrigir controles legítimos de limite, autorização, proteção de dados, logs e tratamento de falhas. Testar com mocks explicitamente identificados e ambiente sandbox quando necessário, sem enviar mensagens reais. Preservar integralmente migrações existentes e o plano de rotação de chaves. Travas: proibido simular entrega, contornar limites do provedor ou enviar mensagens reais. Partição: 022 NÃO toca bitrix consumer nem bitrixSyncStatus (ownership da 021); itens 2–6 das Missões P1-01/02/03.
- Worktree exclusiva: D:\Github\Birthub-360-worktrees\onda-022-p2\wt-privacidade · Branch: onda-022/p2-privacidade · SHA base: 0ad803184c
- Proibições: sem merge na main, push, deploy, force-push, reset, clean, prune, gc; nunca git add -A nem reset --hard em worktree index-only; sem mensagens reais; sem contornar limites do provedor; preservar migrações e rotação de chaves.
- Checkpoints: .agents/runs/20261130-onda-022-p2-<executor>-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar o lock.
- Nota: lock retroativo anterior (MISSAO_ATIVA-ONDA-022.md, ENCERRADA_COM_PENDENCIAS) preservado; este lock o sucede por ordem expressa da missão FASE P2.
