# AVALIAÇÃO DE RETOMADA — ONDA-044 (01/12/2026 · Agente 00, coordenação)

## Estado verificado (somente leitura)
- Branch candidata: `integracao/candidata-consolidada-20261129` @ `ae395c348e` — worktree `candidata-integrada-20261129` presente, repo NÃO shallow.
- Restore do partial clone (blob:none): **INCOMPLETO** — diretórios presentes (src/api, bootstrap, components...), mas `git ls-files`/`find` não retornaram em tempo hábil (filesystem lento + blobs lazy-fetch pendentes); última escrita conhecida ~30/11 01:18. `node_modules` vazio/ausente.
- Worktree `onda-044-candidata` @ `9dbb4445c9` (26/11) — sem commits novos.
- Backlog conhecido (v2.17/v3.x): ~73 branches fora de main com patches exclusivos (~55-65 work units); harvest de trabalho NÃO commitado em swarm-60 (voiceSessions.routes), swarm-70 (~15 arq), onda-034-t02 (schedulers), onda-034-t06 (1 teste), swarm-frente-c; stash a6cbe11 (ONDA-028 residual) preservado; PR#549 fix canônico 32a3b99ff7 (≡0856385a34 da 018); waivers ONDA-029@04a6b5d2a3 canônicos + cherry-pick hunk 746f15a354; audit_independent_works@2f4313f7cb → cherry-pick; SessionService = código morto (decisão humana vs integrar canônico).

## O que falta (ordem)
1. **Executor A — completar restore** da worktree candidata (blobs lazy-fetch; sem git add -A; verificar integridade vs índice).
2. **Executor B — harvest** do não-commitado (swarm-60/70, 034-t02/t06, swarm-frente-c) → commits temáticos em branches novas a partir da base correta (método PEND-140), SEM tocar worktrees originais.
3. **Executor C — incorporação** dos 73 patches exclusivos por tema (depende de 1 e 2; deliberação por tema onde houver conflito).
4. **Gates + parecer 09** no SHA final da candidata; só depois deliberação de publicação/merge (Tabela Única de Refs, auth por ref).

## Bloqueios humanos conhecidos (não executáveis por agentes)
- OPENROUTER_API_KEY (PEND-190) para smoke LLM; exclusões Defender (D-LOTE-03) para app :3024; contenção Docker 2375 (D-LOTE-04); revogação/rotação dos 10 secrets; decisões da Tabela de Refs por ref.

## Locks
- `MISSAO_ATIVA-ONDA-044-RETOMADA.md` EM_EXECUCAO (coordenação). Locks de executores a criar por cada sessão.
