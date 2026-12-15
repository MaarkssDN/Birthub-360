# 99 Vito — Exceção Semgrep PR #825 (MSG-20261213-0636)

**Veredito: APROVADA** — exceção pontual nomeada, sem supressão genérica.
Dependência: aprovação do Nilo (13) na mesma exceção.

- **Achado:** `birthub.no-bypass-rls-outside-allowlist`,
  `src/features/crm/jobs/followUp.worker.ts:66`, head `05a1d3c9` do PR #825.
- **Categoria/model/dono:** B — worker cross-tenant governado / model `Lead` /
  Cora (16, jobs). Prazo do plano PR-C: categoria B em 90 dias (helper governado
  com revisão do Nilo ou supressão pontual aprovada — esta é a supressão).
- **Evidência (diff do PR lido ao vivo):** bypass pré-existente na main
  (`requestContext.run({ bypassRls: true })` sobre `prisma.lead.findMany`),
  fingerprint mudou pela reestruturação em lotes keyset, não por bypass novo.
  A descoberta lê só campos mínimos (id, organizationId, contactId,
  lastInteraction) com teto de lote 200; nenhum write sob bypass; o
  processamento segue por tenant com opt-out oficial fail-closed. É exatamente
  o padrão legítimo majoritário da categoria B do inventário (43 bypass).
- **Forma aprovada:** `// nosemgrep: birthub.no-bypass-rls-outside-allowlist`
  somente na linha do achado, com categoria+model+motivo+dono no comentário
  (ex.: `categoria B worker cross-tenant, model Lead, descoberta p/ follow-up,
  dono Cora 16, plano PR-C 90d`). Nenhuma exclusão de arquivo/pasta na regra.
- **Limites:** vale só para este site/head; write sob bypass, ampliação do
  select ou novo site no arquivo exigem exceção nova 13+99. Gates NÃO
  EXECUTADO por mim (leitura do diff); prova é o CI do #825 após a supressão.
