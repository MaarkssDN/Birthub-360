# DLQ de scan global sem organização — desenho (B2-15, Ivo 24)

## Problema

Scans globais (scheduler) rodam sem organização. Quando esgotam as tentativas,
`recordDeadLetter` não tem `organizationId` resolvível e, por desenho do item 27,
não grava `tenantId=''` (linha órfã sob RLS, invisível na listagem escopada).
Resultado anterior: log mínimo `missing_organization` — a falha real ficava
subdescrita e não havia DLQ listável para o scan.

## Decisão desta fatia (sem decisão de produto nova)

Log estruturado completo e sanitizado (`buildGlobalScanFailureLog`,
`src/lib/queue/deadLetter.ts`), evento
`queue_global_scan_dead_letter_unrecorded`:

- **Não esconde a falha:** `queue`, `jobId`, `jobName`, `attempts`,
  `correlationId`, `reprocessKey`, `failedAt` e `lastError` (erro original
  sanitizado: segredos redigidos, PII mascarada, truncado).
- **Não vaza entre tenants:** nenhum valor do payload entra no log — só
  `dataKeys` (nomes de campos, ordenados) e `dataHash` (SHA-256 do payload já
  sanitizado), suficientes para correlação/dedupe sem conteúdo.
- **Fail-closed mantido:** continua sem gravar linha órfã, sem tenant inventado,
  resultado `missing_organization` ao chamador, nunca lança.

## Trava exata (decisão pendente, fora desta fatia)

DLQ **listável/reprocessável** para scan global exige uma destas decisões de
produto/governança, nenhuma tomada aqui:

1. tenant de sistema oficial (organização sintética com dono, RLS e UI próprios); ou
2. tabela de DLQ global separada do `AuditLog` escopado, com acesso só de
   operador da plataforma e política de retenção própria.

Até lá, a observabilidade é o log estruturado acima (alertável por `event`),
e o reprocesso de scan global é manual pelo scheduler (nova execução do scan),
não pela DLQ de tenant.

## Testes

`src/lib/queue/__tests__/deadLetterAdmin.test.ts` (B2-15): log completo com
erro/attempts/correlação, sem valor de tenant/PII/segredo; payload ausente gera
`dataHash: null`.

## B2-16 — smoke Redis/Postgres

`tests/container/dlqSmoke.test.ts`, gated por `RUN_INFRA_TESTS=1`: Redis e
Postgres descartáveis via testcontainers, dados sintéticos, cleanup ao fim.
Cobre enqueue → falha do worker → registro da DLQ → listagem escopada por
tenant → reprocesso escopado. Limitação declarada: o registro no smoke usa a
mesma forma de `details` de `recordDeadLetter` (`buildFailureState` +
`sanitizeDeadLetterData`) sobre tabela mínima, porque o singleton Prisma exige
migrations completas; a prova do singleton é o CI de integração com migrate.
