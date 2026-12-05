# MISSAO_ATIVA — ONDA-018-P2 · PR #549 / Flake e Formato

- MISSÃO_ID: ONDA-018-P2 (retomada autorizada pela missão FASE P2 do usuário, 30/11/2026)
- Sessão/ferramenta: devin-desktop-p2-onda-018 (Devin Desktop, subagente executor)
- Regime: EXECUÇÃO
- Agente(s): executor ONDA-018 (wave session); auditoria final pelo Agente 09 em sessão separada
- Início: 2026-11-30 13:33 · Expira: 2026-11-30 17:33 (renovar a cada checkpoint)
- status: ENCERRADA (2026-11-30 ~14:10 — relatório: .agents/runs/20261130-onda-018-p2-relatorio.md; checkpoint: 20261130-onda-018-p2-1.md; sessão de reconciliação/verificação — nenhuma escrita em código; delta 0856385a34 verificado tree-idêntico à candidata 32a3b99ff7 da ONDA-003)
- Escopo autorizado: Reconciliar a worktree detached wt-onda-018-pr549, o fix de CI reportado (step sem if: e format:check), o flake de evaluate-redteam e a candidata atual, confirmando o SHA e a causa raiz de cada falha. Corrigir efetivamente os gates previstos, testar repetibilidade e preservar o delta. Coordenar com ONDAS 003, 020 e 035; a ONDA-036 publica apenas refs autorizadas após validação de segurança. Trava: proibido considerar rerun aleatório como prova de correção. Partição: 018 NÃO edita arquivos de .github/workflows pertencentes à partição da 020.
- Worktree exclusiva: D:\Github\Birthub-360-worktrees\wt-onda-018-pr549 · Branch: onda-018/p2-pr549 · SHA base: 0856385a34
- Proibições: sem merge na main, push, deploy, force-push, reset, clean, prune, gc; nunca git add -A nem reset --hard em worktree index-only; não publicar refs (só ONDA-036); não desativar gates; não simular resultados.
- Checkpoints: .agents/runs/20261130-onda-018-p2-<executor>-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar o lock.
- Nota: lock retroativo anterior (MISSAO_ATIVA-ONDA-018.md, ENCERRADA_COM_PENDENCIAS) preservado; este lock o sucede por ordem expressa da missão FASE P2.
