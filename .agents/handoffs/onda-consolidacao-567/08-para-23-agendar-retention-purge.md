De: 08 (Dora)
Para: 23 (Pina) — com ciência do 00 (`worker.ts` exige aprovação do 00 e do orquestrador humano)
Onda: consolidacao-567 (DEM-20261211-008)
Status: aberto
Prioridade: alto
Bloqueador-ref: B-13
Sprint destino: a definir pelo 00

## Problema
`executeRetentionPurge` (`src/shared/services/retentionPurge.service.ts`) nunca é chamada por worker
ou scheduler: só o próprio arquivo e testes a referenciam. Os logs técnicos `AILog` (90 d),
`BitrixSyncLog` (60 d) e `ExternalCrmSyncLog` (60 d) acumulam sem expurgo. O agendamento fica em
`src/lib/queue/**` e `worker.ts`, que não são meus (AGENTS.md §15).

## Arquivo(s) envolvido(s)
- `src/shared/services/retentionPurge.service.ts` (corrigido pelo PR da DEM-20261211-008: roda por
  organização sob `requestContext.run({ tenantId })`; devolve `failures`).
- Novo worker em `src/lib/queue/` (dono: 23) e registro/agendamento em `worker.ts` (aprovação do 00).
- Modelo a copiar: `src/features/integrations/bitrix/jobs/bitrixExtractionPurge.worker.ts`.

## Evidência
- `grep -rn executeRetentionPurge src worker.ts` → só o próprio arquivo.
- `AILog` e `ExternalCrmSyncLog` têm `FORCE ROW LEVEL SECURITY`; sem contexto de tenant o purge
  antigo não enxergava linha alguma (DEBT-0021, `.agents/handoffs/release-readiness-audit-2026-11-18/handoffs/00-para-01A-retencao.md`).
- Matriz completa: `docs/lgpd/MATRIZ_RETENCAO.md`.

## Alteração necessária
1. Criar um worker BullMQ diário (janela noturna, fora do horário comercial) que chame
   `executeRetentionPurge()` sem `organizationId`.
2. Tratar `result.failures.length > 0` como falha do job (log de erro + métrica/retry), não como sucesso.
3. Agendar de forma idempotente (id fixo do repeatable job), como `bitrixExtractionPurge`.
4. Registrar o worker em `worker.ts` (aprovação do 00).
5. **Não** passar `policy` com prazos novos. Só os defaults (90/60/60) já presentes no código.
   Qualquer outra tabela depende da validação do controlador (ver matriz, seção 4).

## Teste esperado
- Teste do worker: ciclo sem falha conclui o job; `failures` não vazio faz o job falhar.
- Com Redis desabilitado (`queuesEnabled=false`) o worker não é criado e o processo sobe normalmente.
- `npx tsc --noEmit` e `npm run lint` verdes.

## Contexto adicional
- `AILog` com `organizationId` nulo fica fora do ciclo (não pertence a tenant). Decisão do controlador.
- `DomainEventOutbox` já tem purge diário no `OutboxRelay`; NÃO VERIFICADO se roda sob contexto de
  tenant (mesmo risco do DEBT-0021). Vale conferir ao mexer em `src/lib/queue/outbox/**`.
