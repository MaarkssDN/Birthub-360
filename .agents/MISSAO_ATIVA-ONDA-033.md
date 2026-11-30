# MISSAO ATIVA — ONDA-033 (Infraestrutura, Saúde de Serviços e Testes Isolados)

- **Onda:** ONDA-033
- **Sessão:** vintage-aurora (Devin — continuidade despachada 29/11/2026)
- **Lock ID:** BIRTHUB360-ONDA033-DOCKER-INFRA-P0-20261129
- **Status:** em_execucao (continuidade — residual T04 image pins em validação)
- **Branch exclusiva:** `onda-033-docker-hardening`
- **Worktree exclusiva:** `D:\Github\Birthub-360-worktrees\onda-033\wt-hardening`
- **SHA base:** `2f7feeaa2c` · **SHA commit T05:** `257428c5d21345403884f0843e1652ab76542ce5`
- **Escopo:** saúde Docker dev, RLS dinâmico, smoke :3024, Trivy, PEND-185, backup/restore drill, OmniRoute `ollama-local`.
- **Proibições vigentes:** sem push/merge em main; sem `down -v`/prune; sem contextos `birthhub-remote`/`samsung` (2375, PEND-027); sem interromper containers de terceiros; sem rotacionar segredos.
- **Recursos exclusivos desta onda:** compose project `birthhub` (stack dev partilhada — somente observação; nenhum recreate sem deliberação), volume docker `trivy-db-cache`, banco efêmero `birthhub_drill_*` (já dropado).
- **Dependências humanas abertas:** D-R (API keys OmniRoute/LiteLLM), D-Q (exclusões Defender), merge da branch, renovação waivers trivy (PEND-178, dono Agente 00/15).
- **Nota:** lock recriado nesta sessão de continuidade — o arquivo referenciado no RELATORIO-CONSOLIDADO-ONDA-033.md não foi localizado no checkout principal nem nesta worktree (possível limpeza por sessão concorrente). Este arquivo é a fonte vigente.
