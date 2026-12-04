# Handoff — NP-O02-S04 · Bitrix sync TTL + detector de drift (NX-E08)

De: Executor funcional NP-O02-S04 (Devin subagent — sem ID numérico da matriz atribuído pelo Agente 00 nesta sessão)
Para: Agente 00 (Astra) — consolidação; Agente 94 (Tess) — operações Git; Agente 09 (Silas) — auditoria independente
Missão: B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O02 (P0/P1)
Data: 2026-12-04
Status: ENTREGUE PARA REVISÃO (alterações NÃO commitadas, conforme proibição do slot)

## 1. Identificação, gate e base

- Worktree exclusiva: `C:\Users\Marcelo\birthub-wt\devin-bitrix-sync-ttl`
- Branch: `devin/20261204-bitrix-sync-ttl`
- HEAD confirmado: `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (= base informada; `git rev-parse HEAD`)
- Gate: missão ND-O02 em modo EXEC limitado a "escopo não destrutivo em isolamento". Sem commit/push/merge/stash/reset/clean executados. Sem chamadas Bitrix reais, sem dados reais, sem `npm install`.
- `node_modules`: o `D:\Github\Birthub-360\node_modules` indicado no briefing está **incompleto** (pacotes sem `package.json`/`.bin` — ex.: `vitest/` só tem `dist/`+`node_modules/`; `npx vitest` falhava com `ERR_MODULE_NOT_FOUND: vite`). Desvio documentado e justificado: symlink repontado para `C:\Users\Marcelo\birthub-wt\consol-prep\node_modules` — **mesmo padrão já usado pelas worktrees irmãs no MESMO SHA** (`devin-voz-b07`, `devin-featureflag-p2021`, `devin-sanitizer-pii` → `consol-prep/node_modules` ou `valida-lote-3/node_modules`, verificado via `readlink`). Instalação completa (288 bins, typescript, @prisma/client, vitest 4.1.12).

## 2. Auditoria (T02) — achados

- `Lead.bitrixSyncStatus` (prisma/schema.prisma:659) só é escrito em `src/features/integrations/bitrix/service/outboundSync.ts`: `'syncing'` em `claimOutboundSync` (updateMany atômico `bitrixLeadId:null AND status<>'syncing'`), `'synced'`/`'failed'` no mesmo `syncLeadToBitrix`. **Não existia TTL nem reconciliador**: crash/restart entre claim e gravação deixava `'syncing'` eterno → todo reenvio recebia 409 (NX-E08 confirmado).
- `detectBitrixLocalDrift` existia em `service/driftMonitor.ts` (métrica `bitrix_sync_drift_detected_total` + checksum SHA-256) mas tinha **zero chamadores de produção** — só o próprio teste.
- Trabalho histórico reutilizado (não duplicado): branch `handoff/59-drift-monitor-bitrix-v2` (PEND-171, commits `5d2f76b410`→`dc2fc24b2f`) já implementava `service/driftScan.ts` + `jobs/bitrixDriftScan.worker.ts` + registro em `worker.ts`/`src/bootstrap/workers.ts`, mas **nunca foi mergeado na main**. Foi portado verbatim (reformatado pelo Biome 2.6.8 local) em vez de reinventar call-sites.
- Ponto autorizado de reconciliação existente: `POST /extractions/reconcile-stuck` → `reconcileStuckRuns` (precedente de TTL para runs travados) e o tick periódico `runBitrixSyncTick` (fila `bitrix-sync`, a cada 15 min, worker dedicado + embutido).

## 3. Tarefas e status

| Tarefa | Status | Evidência |
|---|---|---|
| T01 preflight | FEITO | HEAD=1aaebb82bc, branch correta, worktree isolada; node_modules via symlink (desvio documentado §1) |
| T02 auditoria | FEITO | §2 acima |
| T03 localizar branch/escopo | FEITO | driftMonitor.ts, outboundSync.ts, syncRules.ts, worker.ts, bootstrap/workers.ts |
| T04 TTL + recuperação idempotente | FEITO | novo `service/syncingTtl.ts` + claim TTL-aware em outboundSync.ts + gancho no tick em syncRules.ts |
| T05 conectar detectBitrixLocalDrift | FEITO | portados `service/driftScan.ts` (chamador de produção) e `jobs/bitrixDriftScan.worker.ts` (cron `15 */6 * * *`, idempotente via `upsertJobScheduler`), registrados em `worker.ts` e `src/bootstrap/workers.ts` — únicos call-sites, ambos schedulers já existentes no padrão `bitrixExtractionPurge` |
| T06 testes mocks/concorrência/falhas | FEITO | §4 — 204 testes do domínio Bitrix verdes, incl. novos |
| T07 validação antes/depois | FEITO | tsc --noEmit exit 0; biome lint/format limpos nos arquivos tocados; paridade de workers 4/4 |
| T08 handoff | FEITO | este documento |

## 4. Alterações (não commitadas)

### Novos arquivos
- `src/features/integrations/bitrix/service/syncingTtl.ts` — `BITRIX_SYNCING_TTL_MS` (15 min, mesma ordem do stuck-timeout de extrações) e `reconcileStuckBitrixSyncs(org?, ttlMs?)`: `updateMany` atômico `bitrixSyncStatus='syncing' AND bitrixLeadId=null AND updatedAt<=cutoff` → `'failed'` + `bitrixSyncError` explicativo (retryável — claim aceita qualquer status ≠ 'syncing'). Idempotente: o `where` deixa de casar após a 1ª execução.
- `src/features/integrations/bitrix/service/driftScan.ts` — port de `handoff/59-drift-monitor-bitrix-v2` (438L): `runBitrixDriftScan()` varre leads+deals por conexão Bitrix de cada org (mesma disciplina RLS de `runBitrixSyncTick`: bypass só para listar Organization), chama `detectBitrixLocalDrift`, persiste resumo em `BitrixSyncLog` e métrica Prometheus. Limitações conhecidas herdadas e documentadas no cabeçalho do arquivo (escopo canônico conservador v1; `bitrixLeadId` não é por conexão).
- `src/features/integrations/bitrix/jobs/bitrixDriftScan.worker.ts` — port do worker BullMQ (padrão `bitrixExtractionPurge`: DLQ via `recordDeadLetter`, `registerQueueForMetrics`, `concurrency:1`, cron 6h).
- `src/features/integrations/bitrix/service/__tests__/syncingTtl.test.ts` — 3 testes: where correto (tenant/TTL/cutoff), ttlMs customizado, idempotência 2x.
- `src/features/integrations/bitrix/service/__tests__/driftScan.test.ts` — port dos 5 testes do PEND-171 (alinhado/divergente/deal/falha de API mockada).

### Arquivos modificados
- `src/features/integrations/bitrix/service/outboundSync.ts` — `claimOutboundSync` agora admite reclaim de `'syncing'` expirado: `OR: [{status:null},{status:{not:'syncing'}},{status:'syncing',updatedAt<=now-TTL}]` (atômico no mesmo `updateMany`; `updatedAt` é bumpado pelo próprio claim via `@updatedAt`, então sync legítimo em andamento nunca é elegível). Import de `BITRIX_SYNCING_TTL_MS`.
- `src/features/integrations/bitrix/service/syncRules.ts` — `runBitrixSyncTick` chama `reconcileStuckBitrixSyncs(organizationId)` dentro do `requestContext` de cada org, ANTES do early-return de "sem regras" (zumbi pode existir sem regra de sync), envolto em try/catch para não derrubar o tick.
- `worker.ts` — import, instanciação, entrada `{name:'bitrix-drift-scan'}` em `workers[]`, `await scheduleBitrixDriftScanJob()` no callback de schedules.
- `src/bootstrap/workers.ts` — idem no modo embutido: import, campo `bitrixDriftScanWorker` em `EmbeddedWorkersHandle`, criação condicional e schedule com `.catch` logado.
- `src/features/integrations/bitrix/service/__tests__/outboundSync.test.ts` — +1 teste: where do claim contém o branch TTL.
- `src/features/integrations/bitrix/service/__tests__/syncRules.test.ts` — `prismaMock.lead.updateMany` adicionado + 1 teste: tick reconcilia syncing expirado mesmo sem regra ativa.

## 5. Comandos e resultados (exit codes)

| Comando | Resultado |
|---|---|
| `git rev-parse HEAD` | `1aaebb82bc…` exit 0 |
| `mklink /D node_modules …\consol-prep\node_modules` | exit 0 (após constatar que `D:\Github\Birthub-360\node_modules` está incompleto — ver §1) |
| `vitest run -c vitest.unit.config.ts src/features/integrations/bitrix/service/__tests__/` | **19 arquivos / 204 testes PASS** (exit 0), incl. syncingTtl 3/3, driftScan 5/5, outboundSync 10/10, syncRules 7/7, driftMonitor 2/2 |
| `vitest run … tests/unit/architecture/worker-registry-parity.test.ts tests/unit/bootstrap/workers.test.ts` | 2 arquivos / 6 testes PASS (exit 0); stderr NOAUTH Redis é ruído pré-existente de módulos BullMQ, não relacionado |
| `tsc --noEmit` | exit 0, sem erros |
| `biome lint <10 arquivos tocados>` | exit 0, sem findings (warning de schema-version 2.5.11 vs CLI 2.6.8 é pré-existente do repo) |
| `biome format --write <mesmos>` | formatados; `format:check` posterior limpo nos tocados |

## 6. Cobertura de cenários (T06)

- Sync travado expira: `syncingTtl.test.ts` (where com cutoff TTL) + `outboundSync.test.ts` (claim admite 'syncing' expirado) + `syncRules.test.ts` (tick marca failed).
- Reconciliação idempotente: `reconcileStuckBitrixSyncs` 2x → mesmo `updateMany` condicional; 2ª execução retorna 0 (idempotência no banco, não em memória).
- Drift detectado: `driftScan.test.ts` cobre checksum-mismatch/missing-local/missing-remote, persistência em BitrixSyncLog, métrica por tenant.
- Falhas de API mockadas: driftScan "portal fora do ar" → BitrixSyncLog `failed` + `bitrix_sync_failures_total`, demais entidades seguem; outboundSync já cobria 429/falha de rede.
- Não executado (fora de escopo/ambiente): integração com Postgres real/RLS (sem DB de teste nesta worktree), E2E, scanners SonarQube/Trivy/Gitleaks — registrar como NÃO EXECUTADO para o gate de Tess/Silas se exigido.

## 7. Riscos, limitações e decisões

- **Sem coluna `syncStartedAt`**: TTL usa `Lead.updatedAt` (bumpado pelo claim e por qualquer update no Lead). Trade-off conservador documentado em `syncingTtl.ts`: edição manual do lead com sync zumbi adia a expiração (nunca marca sync legítimo como falho). Se o dono quiser precisão, pedir coluna nova ao Agente 01/11 (schema) — fora do escopo desta missão (migrações proibidas a este slot).
- `'syncing'` com `bitrixLeadId` preenchido não é reconciliado (impossível pelo código atual — claim só ocorre com `bitrixLeadId:null`); filtro explícito reduz blast radius.
- Drift scan é o desenho PEND-171 já auditado; limitações herdadas (stage ambíguo nome×ID, sem comparação de UF_CRM_*, multi-conexão) estão documentadas no cabeçalho de `driftScan.ts`.
- `worker-registry-parity.test.ts` obriga registro nos DOIS entrypoints — feito; se Tess consolidar, manter os dois.

## 8. Rollback

Reverter os 6 arquivos modificados + remover os 5 novos (`git checkout -- <modificados>` e `rm` dos untracked, ou descartar a branch). Nenhuma migração, nenhum dado, nenhuma chamada externa — rollback é trivial e sem efeito colateral.

## 9. Commits propostos (para Tess — NÃO executados por este slot)

Sugestão de commits atômicos:
1. `feat(bitrix): TTL e reconciliação idempotente para bitrixSyncStatus=syncing zumbi (NX-E08)` — syncingTtl.ts, outboundSync.ts, syncRules.ts + testes.
2. `feat(bitrix): scan periódico de drift Bitrix↔banco via detectBitrixLocalDrift (NX-E08/PEND-171)` — driftScan.ts, bitrixDriftScan.worker.ts, worker.ts, bootstrap/workers.ts + driftScan.test.ts.

## 10. Veredito técnico (não é aprovação própria)

Implementação completa, cirúrgica e testada no escopo autorizado. Aguardando revisão de Tess (Git) e parecer de Silas. Bloqueios: nenhum técnico; pendência de governança = real ID de agente da matriz (slot S04 não recebeu número) e eventual exigência de scanners de gate por Tess/Silas.

## 11. Correção pós-verificação (2026-12-04, slot fix-S04)

- **Achado do verificador independente**: teste FLAKY em `syncingTtl.test.ts` — o caso "é idempotente" usava `toEqual` comparando `where.updatedAt.lte` das duas chamadas a `updateMany`. Como `syncingTtl.ts` computa o cutoff com `new Date(Date.now() - ttlMs)` a cada chamada, os dois `Date` podiam diferir por 1ms (falhou na verificação; passava 3/3 isolado). Defeito no TESTE — código de produção correto e inalterado.
- **Fix aplicado** (apenas no teste): `vi.useFakeTimers()` + `vi.setSystemTime(new Date('2026-12-04T12:00:00Z'))` no início do caso idempotente e `vi.useRealTimers()` em `finally` — mesmo padrão já usado no repo (`src/lib/auth/__tests__/session.service.unit.test.ts`, `tokenQuota.test.ts`, etc.). A asserção `toEqual` permanece forte: com tempo fixo, ambas as chamadas produzem `where` bit-a-bit idênticos, incluindo o cutoff exato (`2026-12-04T11:45:00.000Z` = now − 15min). Os outros 2 testes não foram alterados (já usam asserções por range).
- **Validação**:
  - `vitest run -c vitest.unit.config.ts .../syncingTtl.test.ts` isolado: 2 execuções consecutivas, 3/3 PASS cada (exit 0).
  - `vitest run -c vitest.unit.config.ts src/features/integrations/bitrix/service/__tests__`: 2 execuções consecutivas, 19 arquivos / 204 testes PASS cada (exit 0).
  - `npx biome check <arquivo>`: limpo (warning pré-existente de schema-version do biome.json, não relacionado).
  - `npx tsc --noEmit`: exit 0, sem erros.
- **Escopo**: somente `src/features/integrations/bitrix/service/__tests__/syncingTtl.test.ts` modificado neste fix. Nenhum commit/push. Relatório completo em `C:\Users\Marcelo\birthub-wt\fix-flaky-syncingTtl-20261204.md`.
