# MISSÃO ATIVA — ONDA-035 (Commits Temáticos de Preservação PEND-140)

- **Status**: EM EXECUÇÃO (sessão secundária, subordinada ao Agente 00/Astra)
- **Início**: 2026-11-29
- **Escopo**: converter os 368 arquivos residuais do checkout principal
  (`D:\Github\Birthub-360`, HEAD `2f7feeaa2c`) em commits temáticos de
  preservação, um tema = uma branch `onda-035/<tema>` = um commit.
- **Método**: `git worktree` em `D:\Github\Birthub-360-worktrees\onda-035-<tema>`;
  arquivos copiados de `D:\PRESERVACAO\PEND140-DELTA-20261129\files\`
  (verificados contra `MANIFESTO-SHA256-20261129-003432.csv`, 0 divergências).
- **Restrições**: SEM push/merge/force; checkout principal intocado;
  `docker-compose*.yml`/`Dockerfile*` reservados à ONDA-033 (não commitados);
  arquivos com CONFLITO-ATIVO (sha divergente do manifesto) pulados;
  segredos/PII nunca commitados (lista em `SEGREDOS-BLOQUEADOS.csv` do relatório).
- **Temas**: governanca-agents, integracoes-p0, prospeccao-outbound,
  integracoes-email, privacidade-whatsapp, saneamento-homologacao,
  security-suite, ia-voice-hub, identidade-visual, crm-cadencias, mobile-pwa,
  ux-produto, dados-migracoes, misc-triagem.
- **Entregáveis**: `RELATORIO-CONSOLIDADO-ONDA-035.md` + `MAPA-COMMITS.csv`
  em `32-ONDAS-DE-EXECUCAO/ONDA-035/`.
- **Observação**: worktrees criadas com `--no-checkout` + `read-tree HEAD`
  (índice completo, working tree esparsa com apenas os arquivos do tema) para
  evitar 14 checkouts completos do monorepo; os commits resultantes são
  idênticos ao método integral.
