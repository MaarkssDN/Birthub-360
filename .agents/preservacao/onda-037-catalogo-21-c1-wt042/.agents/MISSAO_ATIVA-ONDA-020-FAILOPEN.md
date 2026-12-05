# MISSAO_ATIVA — ONDA-020-FAILOPEN · Correção do fail-open do Security Gate

- MISSÃO_ID: ONDA-020-FAILOPEN (rodada de correção autorizada pelo orquestrador humano, 30/11/2026, após parecer REPROVADO `.agents/reviews/09-parecer-ONDA-020-P2-213562c-20261130.md`, achados A1/A2)
- Sessão/ferramenta: Claude Code desktop (sessão lateral iniciada pelo Agente 00)
- Regime: EXECUÇÃO
- Agente(s): 94 — Tess (executor); reauditoria pelo Agente 09 — Silas em sessão separada
- Início: 2026-11-30 17:34 · Expira: 2026-11-30 21:34
- status: ENCERRADA (2026-11-30 ~17:55 — commit local 523799c55dde7a3aa4559b44a184c32b6b8f4341; relatório .agents/runs/20261130-onda-020-failopen-relatorio.md; aguarda reauditoria do 09)
- Escopo autorizado: SOMENTE `scripts/ci/security-gate.mjs` — tratar `run.status !== 0` do Vitest como falha (exit ≠ 0, mensagem clara) e apagar o relatório antigo antes da execução. Prova antes/depois com a sonda do parecer. Nada mais.
- Worktree exclusiva: D:\Github\Birthub-360-worktrees\onda-020-failopen · Branch: chore/onda-020-security-suite-failopen · SHA base: 213562c95b454a6ec550b4c6c2715990cfb87735
- Worktrees da 020 existentes (`wt-onda-020-seguranca`, `onda-020-p2/wt-security`) estão git-locked: NÃO usar, NÃO reparar, NÃO destravar.
- Proibições: sem push, merge, deploy, force-push, reset, clean, prune, gc; nunca `git add -A`; commit por lista explícita de caminhos.
- Encerramento: ao terminar, status: ENCERRADA (data, relatório `.agents/runs/20261130-onda-020-failopen-relatorio.md`). NUNCA apagar o lock.
