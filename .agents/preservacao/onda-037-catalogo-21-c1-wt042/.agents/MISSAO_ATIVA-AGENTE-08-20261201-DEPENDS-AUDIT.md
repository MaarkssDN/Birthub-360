# MISSAO_ATIVA — AGENTE-08 (DORA) · DEPENDS AUDIT (01/12/2026)

- MISSÃO_ID: B360-AGENTE08-DEPS-AUDIT-20261201 (follow-up do PEND-185 — `npm audit` encontrou vulnerabilidades COM FIX DISPONÍVEL: cross-spawn CRITICAL; engine.io e react-router HIGH)
- Sessão/ferramenta: Devin subagent
- Regime: EXECUÇÃO CIRÚRGICA — escrita apenas na worktree exclusiva `D:\Github\Birthub-360-worktrees\agente08-deps-audit-20261201`, branch `agente/08-deps-audit-20261201` (base `origin/main` = `9dbb4445c96c4f2a338180ac75942f8e2f0c5e58`), e neste lock + `.agents/runs/` no checkout principal. Sem push/merge/deploy/force-push/reset/clean/prune/gc; sem tocar checkout principal além deste lock/runs; sem `git add -A`.
- Agente(s): 08-Dora (Direitos do Titular/Anonimização — missão de saneamento de dependências autorizada pelo follow-up PEND-185)
- Início: 2026-12-01
- Expira: +6h
- Status: EM ANDAMENTO
- Escopo autorizado:
  1. `npm audit --audit-level=high --json` na worktree para o quadro atual
  2. Correção cirúrgica de `cross-spawn`, `engine.io`, `react-router` (diretas ou transitivas) via `npm audit fix` ou overrides mínimos — sem upgrades majors que quebrem (verificar engines/peer deps)
  3. Determinar package manager canônico (npm vs pnpm-lock.yaml) e manter consistência — CI usa `npm ci` (package-lock.json é canônico; pnpm-workspace.yaml declara espelho de overrides)
  4. Testes do escopo afetado + build/typecheck se viável; biome format nos arquivos tocados
  5. Atualizar `docs/security/AUDIT_WAIVERS.md` se necessário
- Fora: upgrades majors, refatoração de código, push/merge.
- Encerramento: Status ENCERRADA + relatório `.agents/runs/20261201-agente08-deps-audit.md`. NUNCA apagar.
