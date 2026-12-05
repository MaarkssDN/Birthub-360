# MISSAO_ATIVA — ONDA-035 PRESERVAÇÃO FINAL (plano enxuto 30/11, passo 2)

- MISSÃO_ID: HOMOLOGACAO-20261130-PASSO2-ONDA035-PRESERVACAO
- Sessão/ferramenta: Devin Desktop (sessão sequencial do plano enxuto)
- Agente(s): coordenador de execução ONDA-035; commits por dono de domínio (MATRIZ_PROPRIEDADE); auditoria pelo Agente 09 em sessão separada
- Início: 2026-11-30 ~19:40 · Expira: 2026-11-30 ~23:40 (+4h; checkpoints a cada 2h)
- status: ENCERRADA (2026-12-01 ~00:25 — retomada por ordem "PODE CONTINUAR"; relatório .agents/runs/20261130-onda-035-preservacao-final-relatorio.md; 19 branches de preservação; lista D para humano; wt-onda-020-seguranca inconclusiva/timeout)
- RETOMADA 2026-12-01 (ordem humana "retomar a preservação, em série"): pendência wt-onda-020-seguranca RESOLVIDA — worktree LIMPA (0 untracked, 0 diff vs HEAD 213562c95b); lock stale "initializing" permanece para deliberação B2b. Relatório §7. Preservação CONCLUÍDA; restam só itens da classe D para o humano.
- Escopo autorizado: triagem/preservação de trabalho real não commitado em ~45 worktrees (fonte: .agents/runs/20261130-varredura-git/worktrees.csv). Classes A (já preservado) / B (commit temático por dono) / C (lixo regenerável) / D (dúvida/segredo/PII → listar para humano). Health gate por worktree antes de commitar; worktree reprovada → cópia para worktree nova branch "<branch>-preservacao".
- Proibições: push, merge, deploy, force-push, reset, clean, stash, prune, gc, remover worktree/branch/lock, `git add -A`, tocar onda-029-pii-logs, audit-09-*, worktrees das correções de hoje (onda-020-failopen, onda-021-p2/wt-integracoes-v2, onda-022-p2/wt-privacidade, onda-023-formato, handoff-59-drift-monitor-v2, fix-format-leadusecases).
- Entregável: .agents/runs/20261130-onda-035-preservacao-final-relatorio.md (tabela worktree→classe→SHA/branch→hashes; lista D).
- Checkpoints: .agents/runs/20261130-onda-035-preservacao-final-<n>.md
- Encerramento: status: ENCERRADA (data, relatório). NUNCA apagar o lock.
