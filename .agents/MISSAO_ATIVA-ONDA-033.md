# MISSAO_ATIVA — ONDA-033
- MISSÃO_ID: BIRTHUB360-ONDA033-DOCKER-INFRA-P0-20261129
- status: em_execucao — CICLO 2 (2026-11-29 ~02:00 — reaberta por despacho do orquestrador: correção dos itens abertos dentro do escopo autorizado — CVEs de imagem, casdoor/:latest, trivy flags, desalinhamento prospectordb, parecer independente; ciclo 1 encerrado às ~01:45 com EXECUTADA_COM_RESSALVAS)
- agente/sessão: sessão secundária Devin (Devin Desktop), subordinada ao Agente 00 (Astra)
- data: 2026-11-29
- escopo: 8 tarefas — health check da stack Docker, reexecução RLS dinâmica, smoke de ambiente (:3024), trivy (imagens + .trivyignore.yaml × PEND-178), correção PEND-185 em branch `onda-033-docker-hardening` (sem merge/push), backup/restore drill real, verificação OmniRoute `ollama-local`, relatório consolidado GO/NO-GO
- worktree exclusiva: T05 usará worktree dedicada `C:/Github/Birthub-360-worktrees/onda-033/wt-hardening` (branch `onda-033-docker-hardening`); demais tarefas em modo verificação no checkout principal (read-only em código)
- proibições: sem push/merge/commit em main; commits só em `onda-033-docker-hardening`; sem contextos docker `birthhub-remote`/`samsung` (2375 exposto — PEND-027); sem rotação de segredos; sem tocar produção; sem alterar docs normativos; não fechar containers não subidos pela sessão sem registrar
- entregável: `D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\32-ONDAS-DE-EXECUCAO\ONDA-033\RELATORIO-CONSOLIDADO-ONDA-033.md` + RELATORIO-ONDA033-T01..T08.md
