# MISSAO_ATIVA — ONDA-020-P2 · Suítes de Segurança e CI

- MISSÃO_ID: ONDA-020-P2 (retomada autorizada pela missão FASE P2 do usuário, 30/11/2026)
- Sessão/ferramenta: devin-desktop-p2-onda-020 (Devin Desktop, subagente executor)
- Regime: EXECUÇÃO
- Agente(s): executor ONDA-020 (wave session); auditoria final pelo Agente 09 em sessão separada
- Início: 2026-11-30 13:33 · Expira: 2026-11-30 17:33 (renovar a cada checkpoint)
- status: ENCERRADA (2026-11-30 ~13:50 — relatório .agents/runs/20261130-onda-020-p2-relatorio.md; checkpoint .agents/runs/20261130-onda-020-p2-1.md)
- Escopo autorizado: Confrontar chore/onda-020-security-suite@213562c95b com a candidata atual. Confirmar descoberta real de tests/security/**, execução efetiva de testes cross-tenant e gates de CI — falhar de forma explícita se qualquer suíte esperada estiver ausente. Corrigir falhas reais de RLS/RBAC, isolamento, assertions e configuração. Coordenar com ONDAS 029, 033 e 036. Travas: proibido publicar conteúdo sensível ou desativar scanners. Partição: 020 e 018 particionam .github/workflows — nenhuma edita arquivo da outra; publicação só pela ONDA-036.
- Worktree exclusiva: D:\Github\Birthub-360-worktrees\onda-020-p2\wt-security · Branch: onda-020/p2-security-suite · SHA base: 213562c95b (espelho: D:\Github\Birthub-360-worktrees\wt-onda-020-seguranca [chore/onda-020-security-suite] @ mesmo SHA; ambas git-locked — NÃO destravar sem necessidade e NÃO usar git add -A/reset --hard)
- Proibições: sem merge na main, push, deploy, force-push, reset, clean, prune, gc; nunca git add -A nem reset --hard em worktree index-only; não desativar scanners; não mascarar ausência de suíte.
- Checkpoints: .agents/runs/20261130-onda-020-p2-<executor>-<n>.md (a cada marco, máx. 2h)
- Encerramento: ao terminar, status: ENCERRADA (data, relatório). NUNCA apagar o lock.
- Nota: lock retroativo anterior (MISSAO_ATIVA-ONDA-020.md, ENCERRADA_COM_PENDENCIAS) preservado; este lock o sucede por ordem expressa da missão FASE P2.
