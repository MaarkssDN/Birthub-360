# HANDOFF 00 → SESSÕES ATIVAS — REGRAS OPERACIONAIS V5 (30/11/2026)

De: Agente 00 (Astra) · Para: todas as sessões secundárias de onda e paralelas · Data: 2026-11-30

A partir de agora, TODA sessão que for escrever em `D:\Github\Birthub-360` deve:

1. **LOCK ANTES DE ESCREVER** — criar/renovar `.agents/MISSAO_ATIVA-ONDA-NNN.md` (ou equivalente para sessão paralela) com missão, papel, escopo, regime, worktree/branch e expiração. Lock nunca se apaga; encerramento é por adendo formal.
2. **UM PAPEL POR SESSÃO** — uma sessão = uma onda = um papel. Sem sessão acumulando ondas.
3. **CHECKPOINT A CADA MARCO E NO MÁXIMO A CADA 2H** — `.agents/runs/AAAAMMDD-<onda>-<executor>-<n>.md`. Checkpoint retroativo não substitui checkpoint durante a execução.
4. **PREFLIGHT OBRIGATÓRIO** — antes de qualquer escrita: `git status`, verificar shallow (`git rev-parse --is-shallow-repository`), locks existentes em `.agents/` do checkout E das worktrees, e `git worktree list`.
5. **TIMEBOX** — 1h por tarefa; estouro gera checkpoint + handoff, não silêncio.
6. **WORKTREES INDEX-ONLY INTENCÁVEIS** — ~50 worktrees `--no-checkout`: NUNCA `git add -A`, NUNCA `reset --hard`, NUNCA `clean`/`gc`/`prune` em nenhuma worktree alheia.
7. **FREEZE DO CHECKOUT PRINCIPAL** — nenhuma sessão commita em `D:\Github\Birthub-360`. Todo trabalho novo vai para worktree isolada + branch nova. Exceções: somente artefatos de coordenação (`.agents/` locks/checkpoints/handoffs) e artefatos centrais em `D:\PRESERVACAO\...`.
8. **ALERTA DE PRAZOS** — 30/11 é vencimento de: ONDA-004 (PEND-016..019), ONDA-009/029 (PEND-178/179/180). Estão BLOQUEADO — VENCIDO, DECISÃO HUMANA PENDENTE. Não executar, não prorrogar.
9. **SESSÕES PARALELAS (swarm)** — trabalho fora do esquema ONDA-NNN exige lock `MISSAO_ATIVA-SWARM-*` prévio e registro no inventário global. Swarm-60/70 de 30/11 01:10 estão registradas e com parada recomendada até deliberação.
10. **DÚVIDA ENVOLVENDO CONTRATO, TENANCY, LGPD, SEGURANÇA OU AÇÃO IRREVERSÍVEL → ESCALAR AO AGENTE 00/ORQUESTRADOR.**

Incumprimento gera registro de desvio no inventário mestre e, persistindo, encerramento da sessão pelo orquestrador.
