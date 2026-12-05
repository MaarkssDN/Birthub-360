# RELATÓRIO CONSOLIDADO — ONDA-021-P2 · Integrações P0 (retomada)

- Sessão: devin-desktop-p2-onda-021 (Devin Desktop, subagente executor, regime EXECUÇÃO)
- Data: 2026-11-30 (~15:00 -03:00)
- Worktree exclusiva: `D:\Github\Birthub-360-worktrees\onda-021-p2\wt-integracoes`
- Branch: `onda-021/p2-integracoes` · SHA base: `ecacbde607` (= HEAD; alterações na working tree, sem commit — worktree index-only)
- Lock: `.agents/MISSAO_ATIVA-ONDA-021-P2.md` → ENCERRADA ao final
- Checkpoints: `.agents/runs/20261130-onda-021-p2-{1,2,3}.md`

## Achado central da revalidação

O commit de preservação `ecacbde607` (onda-035/integracoes-p0) capturou a MAIORIA dos fixes da
ONDA-021, mas **perdeu cirurgicamente as partes que moravam como alterações não commitadas no
checkout principal**: registro do consumer nos entrypoints, o glob do parity test, o rewiring de
`enrichment.service.ts`, a fabricação residual em `autonomousSdr.service.ts`, a validação de
dígito verificador em `erp/cnpj.service.ts` e a implementação de `hubTasks.service.ts` (cujo teste
preservado já exigia o comportamento novo). O "94/94 testes" histórico não detectava isso porque
os testes preservados eram verdes apenas onde a implementação também foi preservada — e o parity
test não descobria o arquivo do consumer.

## Matriz Tarefa / Estado Anterior → Posterior

| Item | Estado anterior (ecacbde607) | Estado posterior | Evidência |
|---|---|---|---|
| PEND-115 consumer bitrix-webhook-inbound | EM EXECUÇÃO PARCIAL (fila+rota ok, consumer sem entrypoint) | **CONCLUÍDO** (registrado nos 3 entrypoints + gate de paridade recursivo) | worker.ts:89,155,209; worker-extracoes.ts:22,30,38; bootstrap/workers.ts:45,142,202; parity test 4/4 |
| Idempotência/retry/DLQ/connectionId | APROVADO (já presente e revalidado) | APROVADO | bitrixWebhook.queue.ts (jobId=fingerprint, attempts 5, DLQ); bitrix.webhook.ts (claimWebhookDelivery, reload tenant-scoped); bitrixWebhook.queue.test 5/5, e2e 7/7, webhook 13/13 |
| bitrixSyncStatus TTL | APROVADO | APROVADO | outboundSync.ts:82-102; outboundSync.test 11/11 |
| PEND-117 discoverCnpjByName | EM EXECUÇÃO PARCIAL (módulo novo órfão + import quebrado em enrichment.service.ts) | **CONCLUÍDO** (wiring fail-closed) | enrichment.service.ts:48-49,421-449; cnpjDiscovery.test 11/11; enrichment.service.test 9/9 + 14/14 |
| Verificação CNPJ (erp) | NÃO EXECUTADO (teste preservado falhava) | **CONCLUÍDO** | erp/cnpj.service.ts isValidCnpj; cnpj.service.test 13/13 |
| PEND-118 IDs/links calendário/Meet | EM EXECUÇÃO PARCIAL (port ok; autonomousSdr ainda fabricava) | **CONCLUÍDO** (fail-closed) | autonomousSdr.service.ts:141-195; contract doc; 3 arquivos de teste atualizados |
| hubTasks (bitrix, mesmo lote) | NÃO EXECUÇÃO PARCIAL (teste novo vs serviço velho — 5 falhas) | **CONCLUÍDO** | hubTasks.service.ts (list CREATED_BY+RESPONSIBLE_ID dedupe/sort; toggle authz 403/404); routes passam role; 20/20 |
| Event mesh filtro simulated | APROVADO | APROVADO | bitrixEventMeshBridge.service.ts:295-299; 15/15 |

## Correções reais aplicadas (arquivos)

1. `worker.ts` — import + `createBitrixWebhookWorker()` + entrada `bitrix-webhook-inbound`.
2. `worker-extracoes.ts` — idem.
3. `src/bootstrap/workers.ts` — import + `bitrixWebhookInboundWorker` no handle embutido.
4. `tests/unit/architecture/worker-registry-parity.test.ts` — glob recursivo `src/features/**`
   para `*.worker.ts`/`*.queue.ts` (fecha a cegueira que escondeu o consumer).
5. `src/features/prospecting/services/enrichment.service.ts` — import do símbolo migrado +
   gate `state==='confirmado'` + reuso de `discovery.lookup` (sem dupla chamada BrasilAPI).
6. `src/lib/integrations/erp/cnpj.service.ts` — `normalizeCnpjDigits` valida dígito verificador.
7. `src/features/ai-voice/server/autonomousSdr.service.ts` — remove `gcal-evt-*`/`meet.google.com/*`
   fabricados; payload do mesh sem IDs de provedor; log honesto.
8. `src/shared/contracts/autonomousSdr.contract.ts` — doc: IDs só do provedor.
9. `src/features/integrations/bitrix/service/hubTasks.service.ts` — listagem RESPONSIBLE_ID +
   dedupe + sort ID desc; toggle com `tasks.task.get`, 404, posse CREATED_BY/RESPONSIBLE_ID,
   bypass ADMIN/GESTOR.
10. `src/features/integrations/bitrix/hubTasks.routes.ts` — propaga `role` do AuthRequest.
11. Testes: mocks de `cnpjDiscovery.js` em 4 suítes prospecting; asserções fail-closed em
    autonomousSdr/reconciliacao/onda03E2E.

## Comandos e evidências

- `npx vitest run --config vitest.unit.config.ts <22 arquivos>` → **22/22 arquivos, 237/237 testes**
  (79,6s). Inclui: bitrix.webhook 13, e2e 7, queue 5, outboundSync 11, extraction 44, spool 7,
  cnpjDiscovery 11, enrichment.service 9+14, cnpj.util 16, prospecting.service.* 19,
  autonomousSdr 6, reconciliacao 8, parity 4, eventMeshBridge 15, PrismaCalendarSchedulerPort 8,
  erp/cnpj.service 13, hubTasks 20, ExternalCrmProviders 3, onda03Contracts 4.
- `npx tsc --noEmit` → exit 0 (limpo).
- `npx biome check <17 arquivos tocados>` → 0 erros.
- `npm ci --ignore-scripts` + `npx prisma generate` → ambiente da worktree íntegro
  (1ª tentativa corrompeu extração — TAR_ENTRY_ERROR; 2ª OK; documentado p/ operação Windows).

## Falhas não resolvidas / pendências de execução futura (exigem autorização/ambiente)

1. **Replay controlado** de eventos perdidos na janela pré-consumer — NÃO executado (trava).
   Runbook: `.agents` pacote ONDA-021 T02 + `scripts/inspect-bitrix-webhook-queue.ts`.
2. **Inventário numérico da fila** — script pronto, requer REDIS_URL real.
3. **Contagem/saneamento de CNPJs contaminados** — `scripts/audit-cnpj-discovery-contamination.ts`
   requer Postgres; saneamento só após triagem humana + autorização.
4. **Inventário de eventos históricos `fallback-event-%`** — query read-only, requer DB.
5. **Mudanças sem commit** — worktree index-only (12.832 deleções staged pré-existentes do
   formato); arquivos alterados estão na working tree para transplantação/auditoria.
6. **Auditoria independente (Agente 09)** da candidata consolidada — pendente por desenho;
   esta sessão é autoria, não parecer.

## Riscos / dependências / próximos passos

- `worker.ts`, `worker-extracoes.ts`, `src/bootstrap/workers.ts` são entrypoints compartilhados:
  qualquer onda que também registre workers (ex.: ONDAS 012/027/034) deve rebasar sobre esta
  versão para não perder o consumer — registrar como dependência de integração.
- `hubTasks.service.ts` usa `hasRequiredRole` de `src/lib/auth/authorization.js` (hierarquia
  ADMIN/GESTOR) — consistente com `requireRole` das rotas bitrix.
- `enrichment.service.ts` agora só enriquece via CNPJ descoberto quando identidade confirmada —
  empresas com CNPJ "provável" deixarão de receber dados cadastrais até revisão humana
  (comportamento intencional fail-closed; volume de impacto a medir com o script de auditoria).
- Homologação futura exige auditoria da candidata consolidada (onda-044/037), não desta branch.

## Governança

- Nenhum merge/push/deploy/reset/clean executado. Nenhum `git add`. Nenhum replay/live write.
- Testes com mocks identificados; nenhum evento real disparado.
- Inventário global NÃO atualizado (exclusivo do Agente 00).
- Lock `.agents/MISSAO_ATIVA-ONDA-021-P2.md` marcado ENCERRADA.
