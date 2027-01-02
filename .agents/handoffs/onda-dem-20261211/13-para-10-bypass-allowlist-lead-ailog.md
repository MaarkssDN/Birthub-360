> **Atualização 2027-01-01 (sucessor do PR #780):** `autoAnonymizeDisqualified` (#783), `landingLeadRetention` (#781) e `followUp` já migraram para leitura de Lead por tenant. Restam sob bypass apenas `weeklyPdfReport` (40) e `forecastSnapshotWeekly` (49); os handoffs dos já migrados foram omitidos deste sucessor. O texto abaixo é o original de 2026-12-11.

De: 13 — Nilo
Para: 10 — Mara (dona de src/lib/prisma-interceptors.ts); cc 40 Ravi (crm/jobs), 49 Malu (commercial-intelligence), 08 Dora/15 Olavo (lgpd jobs)
Onda: DEM-20261211
Status: aberto
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: próxima

## Problema
`BYPASS_RLS_ALLOWED_MODELS` (produção) mantém `Lead` e `AILog`. Revisão com evidência:
- **AILog** — `src/lib/ai/budget.ts:57` e `src/lib/ai/turboSearch.ts:169`: `aggregate(_sum.cost)` da plataforma inteira (orçamento global de IA). Devolve um número, nunca linha/organizationId; a pergunta é cross-tenant por definição → NÃO substituível por escopo de tenant. **Mantido**, agora travado por teste (só `aggregate`).
- **Lead** — 5 jobs agendados usam bypass só para DESCOBRIR organizações/leads cross-tenant e depois já escopam por tenant: `crm/jobs/followUp.worker.ts`, `crm/jobs/autoAnonymizeDisqualified.worker.ts`, `crm/jobs/weeklyPdfReport.worker.ts`, `commercial-intelligence/jobs/forecastSnapshotWeekly.worker.ts`, `lgpd/jobs/landingLeadRetention.worker.ts`. É SUBSTITUÍVEL: listar `Organization` (já na allowlist, `requestContext.run({ bypassRls: true }, () => prisma.organization.findMany({ select: { id: true } }))`) e rodar a query de `Lead` dentro de `requestContext.run({ tenantId: org.id })` (mesmo padrão de `dailyExecutiveSummary.worker.ts`/`stagnation-scanner.service.ts`).

## Arquivo(s) envolvido(s)
Workers acima (donos 40/49/08-15) e `src/lib/prisma-interceptors.ts` (dona 10). Eu (13) NÃO editei nenhum (§15/§16).

## Evidência
`tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts` congela os chamadores (5 de Lead, 2 de AILog; mutação — remover um do esperado — faz o teste falhar). Remover `Lead` da allowlist ANTES de migrar os 5 jobs reproduziria o bug já documentado em prisma-interceptors.ts (varredura devolve 0 linhas em silêncio) — por isso a ordem abaixo.

## Alteração necessária
1. Donos migram cada job para "Organization via bypass → Lead por tenant" (+ teste A/B por job).
2. Quando `EXPECTED_LEAD_BYPASS_CALLERS` ficar vazio, 10 remove `'Lead'` de `BYPASS_RLS_ALLOWED_MODELS` e 13 esvazia a lista do teste (o teste exige consistência).
3. (Opcional, 12) policy de `Lead` hoje aceita `app.bypass_rls`; restringir depois do passo 2.

## Teste esperado
Teste de inventário verde com lista vazia + `rls-bypass-allowlist.test.ts` provando Lead sem bypass em produção; teste de acesso cruzado A/B por job.
