# SQUAD 100 — Backlog de Estabilização

Criado pela OPERAÇÃO PHOENIX — MISSÃO 000 (2026-11-25).
Plataforma em estado **NO-GO**. Este backlog será alimentado por
Catarina (100) a partir dos diagnósticos das células na MISSÃO 001.

## Como usar

- Cada linha: ID, prioridade, célula, falha, evidência, estado.
- Prioridades: P0 (bloqueia produção/segurança/dados) > P1 (jornada
  crítica/gate) > P2 (cobertura/débito) > P3 (não bloqueante).
- Estados: aberto → diagnosticado → em-correção → em-validação →
  auditado (09) → resolvido | bloqueado.

## Backlog inicial

| ID | Pri | Célula | Falha | Evidência | Estado |
|:---|:---:|:---:|:---|:---|:---:|
| SQ100-01 | P2 | 01 | `handleFunnelChange` apagava query params (owner/q/enrichment/temp) ao alternar funil no board CRM | `src/hooks/useCrmBoardUrlParams.ts:32` (antes da correção); diagnóstico `.agents/runs/squad-100/celula-01/101-rafael-*.md` | auditado (09) — commit `fb6d5f201e`; vitest 3/3 PASS + tsc limpo nos arquivos (`gate-execucao-fb6d5f2.md`); pendente merge + handoff Agente 04 |
| SQ100-02 | P2 | 07 | Deep links mobile `/app/crm/deals` e `/app/crm/leads` apontam para rotas inexistentes (código morto hoje — handler não importado; contrato novo `birthhub360://<tab>` em andamento pelo Agente 84) | `.agents/runs/squad-100/celula-07/119-reteste-operacional-20261125.md` | diagnosticado — handoff provável Squad 80/84 |
| SQ100-03 | P2 | 07 | Cliente mobile usa prefixo `/api/crm360/*` mas o router monta em `/api/crm` — 7 endpoints 404 (dead code) | idem | diagnosticado — confirmar dono de `src/features/crm360/**` |
| SQ100-04 | P2 | 07 | `PrismaCrm360Repository.getBoardLeads` exclui deals com `pipelineId=null` (board `/api/crm/board` sem consumidor frontend — defeito latente) | idem | diagnosticado — confirmar dono |
| SQ100-05 | P3 | — | Divergência legada do roster do bus: 57 entradas (26 legadas pré-131 + 31 Squad 100); Squads 10–90 nunca registrados | `.agents/runs/squad-100/diagnostico-ressalva-05-roster-divergencia.md` | diagnosticado — decisão do Agente 00 |
