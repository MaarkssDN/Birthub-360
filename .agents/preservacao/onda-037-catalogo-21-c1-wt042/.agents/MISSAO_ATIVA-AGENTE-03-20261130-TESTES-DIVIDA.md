# MISSAO_ATIVA — AGENTE 03 · NINA · CLUSTER DÍVIDA DE TESTES (30/11/2026)

- MISSÃO_ID: B360-AGENTE03-TESTES-DIVIDA-20261130
- PAPEL: Agente 03 — Nina (Testes Unitários e Arquitetura) — EXECUÇÃO
- INÍCIO: 2026-11-30 (-03:00) · EXPIRAÇÃO: +6h
- ORIGEM: ordem do orquestrador (missão cluster de dívida de testes) — PEND-101, PEND-139, PEND-169, PEND-174 do inventário mestre.
- ESCOPO:
  - PEND-101 (P0): recuperar ~1.400+ linhas de testes de subagentes Nina/Célia (sessão destiny-ampersand, SonarQube coverage/dedup) em branch `onda-003/pend101-recuperacao-testes`.
  - PEND-139/PEND-174 (P2): investigar `dailyPlanComplete.test.ts` e `nextBestAction.unit.test.ts` ('??' de outras sessões, 12 FAIL reportados na ONDA-027) — reproduzir em worktree própria, reconciliar ou documentar.
  - PEND-169 (P2, D-ONDA025-01): varrer asserts legados de fabricação (fallback-event, 9001, simulated) em escopo de testes.
- WORKTREE/BRANCH: a criar em `D:\Github\Birthub-360-worktrees\` a partir de `465f2af6d6` (base formato ONDA-023).
- PROIBIÇÕES: sem push/merge/deploy/force-push/reset/clean/prune/gc; nunca `git add -A`/`git add .`; commit só por lista explícita citando PENDs; não tocar checkout principal nem outras worktrees; não deletar mudanças '??' de outras sessões; sem git stash pop/drop.
- RELATÓRIOS: `.agents/runs/20261130-agente03-pend<NNN>.md` por PEND + consolidado.
- ENCERRAMENTO: status ENCERRADA (data, SHAs). NUNCA apagar o lock.
- STATUS: ENCERRADA (2026-11-30 — PEND-101 recuperado: commit `aae0c13ac4` em `onda-003/pend101-recuperacao-testes` @ base `465f2af6d6`, 8 arquivos de teste, vitest 168/169 verdes (1 falha = regressão SSRF real documentada); PEND-139/174 documentados como duplicatas de commits não mergeados (`9cca3b0c7e`, `da814442ce`) — bloqueados por decisão PEND-140; PEND-169 varredura concluída — único assert de fabricação real (`fallback-event`) mapeado para flip na integração ONDA-021. Relatórios: `.agents/runs/20261130-agente03-pend101.md`, `-pend139-174.md`, `-pend169.md`, `-testes-divida-consolidado.md`. Lock preservado, não apagado.)
