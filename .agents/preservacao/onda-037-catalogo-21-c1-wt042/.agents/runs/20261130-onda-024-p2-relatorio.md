# RELATÓRIO CONSOLIDADO P2 — ONDA-024 (Reauditoria Frente G — Código Órfão / Inventário)

**Sessão e Onda:** ONDA-024-P2 — sessão auditora (Devin Desktop, subagente somente-leitura), regime AUDITORIA
**Data:** 2026-11-30
**SHA auditado:** `ae395c348eecf84e2ee4800583233d3c575345c4` — branch `integracao/candidata-consolidada-20261129` (= `feat/consolidacao-ondas-p0-20261129`, HEAD idêntico)

**Justificativa do SHA:** recomendo e adotado a candidata consolidada, conforme instrução. Verificado via `.git` (read-only): `refs/heads/integracao/candidata-consolidada-20261129` = `ae395c34`; reflog de `feat/consolidacao-ondas-p0-20261129` mostra lineage `2f7feeaa` + merges `ort` de `fix/onda013-voice-pii-b07-stop`, `fix/onda012-integracoes-p0` (commit `1b78d9b7`), `fix/onda014-b08-tool-calling`, `fix/onda015-mobile-sync-security` + cherry-pick ONDA-018 (`fix(ci)`). `origin/main` = `9dbb4445c96c` confirmado em `.git/refs/remotes/origin/main`, porém está atrás da linha `feat/squad-100` (merge-base `95db5dbd`) e não reflete o estado de integração — não auditado.

**Limitação metodológica declarada pelo auditor:** sessão sem ferramentas de escrita/shell — auditoria via worktree populada no SHA correto; sem `git status` na worktree (possível sujeira não detectada); atribuição da remoção do módulo email = "provável fix/onda012" (recomendado `git log --diff-filter=D -- src/lib/integrations/email`). Relatório gravado pelo agente coordenador a partir do texto integral devolvido pelo auditor.

## 1. Sumário executivo

O mapa de 63 componentes permanece **substancialmente válido** na candidata, com **um delta material positivo e um delta de remoção**:

- **Resolvido na candidata (estava aberto no SHA anterior `2f7feeaa`):** consumer da fila `bitrix-webhook-inbound` (B-16), anti-ban WhatsApp (S-08/PEND-129), split-brain B-08 `toolRegistry`, e o pipeline de identidade CNPJ (E-06/ONDA-021 P0-02).
- **Remoção física parcial já executada na candidata:** `src/lib/integrations/email/**` inteiro (S-04, S-05, S-06, S-07 — 4 dos ~20 candidatos a arquivamento) foi removido; arquivos preservados na branch `onda-035/integracoes-email` @ `06d36f07`. Demais candidatos a arquivamento **permanecem no código, sem `@deprecated`**.
- **PEND-171 (drift monitor):** `detectBitrixLocalDrift` continua sem caller de produção na candidata. A correção (worker `bitrixDriftScan` + `driftScan.ts` + testes) **existe apenas como arquivos não commitados** no worktree `handoff-59-drift-monitor` (branch `handoff/59-drift-monitor-bitrix` = `ae395c34`, zero commits à frente) — risco de perda; exige commit/PR.
- **Demais itens:** S-18 (`simulated:true`), C-10 (Google direto em `universalMeetingsTool`), S-02/S-03/S-09, B-01..B-07, E-01..E-05, S-11, S-13..S-17, schedulers voice-hub LGPD, `SessionService`, `SwarmAuditLog` (split-brain de schema), 11/12 feature flags — **todos confirmados inalterados na candidata**.

## 2. Matriz Tarefa / PEND / Owner

| Tarefa | PEND | Owner | Estado Anterior (2f7feeaa) → Posterior (ae395c34) |
|---|---|---|---|
| T01–T04 mapa por frente | PEND-120 | 100-Catarina / 54,58,59,57 | EM EXECUÇÃO PARCIAL → **EM EXECUÇÃO PARCIAL** (mapa revalidado; 4 itens removidos na candidata) |
| T05 mapa consolidado | PEND-120 | 100-Catarina | CONCLUÍDO → CONCLUÍDO (com delta: S-04..S-07 não existem mais na candidata) |
| T06 matriz de decisão | PEND-120 | 01-Ória | CONCLUÍDO → CONCLUÍDO |
| T07 auditoria Silas | PEND-120 | 09-Silas | APROVADO_COM_RESSALVAS → ressalvas parcialmente sanadas na candidata (B-16, S-08, B-08, E-06) |
| T08 relatório | PEND-120 | 01-Ória | CONCLUÍDO → CONCLUÍDO |
| — | PEND-171 | 59-Ruy / 100-Catarina | PENDENTE → **PENDENTE** (drift monitor segue sem wiring; fix existe só não-commitada em worktree) |
| — | PEND-172 | 100-Catarina | PENDENTE → **EM EXECUÇÃO PARCIAL** (4/20+ arquivados na candidata; `@deprecated` do t04 NÃO mergeado) |
| — | PEND-129 | 56-Luna / ONDA-022 | APROVADA-em-branch → **EFETIVADA na candidata** (`whatsapp.service.ts:17,536,539`) |

### Contagens do mapa revalidadas na candidata

| Classe | Qtd original | Status na candidata |
|---|---:|---|
| Canônico e operacional | 33 | Inalterado (B-16 agora efetivamente wired; E-06 corrigido) |
| Canônico com wiring pendente | 4 | Inalterado (S-01, S-08→agora conectado, S-11, S-13) — S-08 deve ser reclassificado para "canônico e operacional" |
| Órfão | 18 | 14 persistem; **4 removidos** (S-04..S-07) |
| Planejado | 5 | Inalterado |
| Legado substituído | 1 (S-03) | Persiste (`webhookIdempotency.ts:55`, sem callers) |
| Legado em utilização | 1 (E-05) | Persiste — `/api/outbound` ainda gated `unavailableLegacyModule` (`bootstrap/routes.ts:212`) |
| Duplicado | 1 (C-10) | Persiste (`universalMeetingsTool.ts:220-272` POST direto Calendar API) |
| Descontinuável | 0 | Mantido (S-17 `WorkloadWellbeingService` ainda sem callers — decisão de produto pendente) |

## 3. Estado Anterior → Posterior (Taxonomia Canônica)

- ONDA-024 (mapa/inventário): `CONCLUÍDO` → `CONCLUÍDO` (reauditado no SHA da candidata)
- PEND-120: `EM EXECUÇÃO PARCIAL` → `EM EXECUÇÃO PARCIAL` (adiantado: 4 remoções + 4 conexões efetivadas)
- PEND-171: `PENDENTE_DE_EXECUCAO` → `PENDENTE_DE_EXECUCAO` (entregável do handoff 59 existe mas **não commitado**)
- PEND-172: `PENDENTE_DE_EXECUCAO` → `EM EXECUÇÃO PARCIAL`
- PEND-129: `APROVADA` → **resolvido no SHA auditado**

## 4. Branch, Worktree, SHAs e Manifesto

- **Objeto auditado:** worktree `C:\Users\Marcelo\.gemini\antigravity\worktrees\Birthub-360\global_birthub_audit_diagnosis`, HEAD = `refs/heads/feat/consolidacao-ondas-p0-20261129` = `ae395c348eecf84e2ee4800583233d3c575345c4` (idêntico à branch candidata; `.git/refs/heads/...` verificado). Worktree populada e legível. **Ressalva metodológica:** sem `git status` não foi possível excluir alterações não commitadas na worktree; o conteúdo é coerente com o resultado dos merges (remoção limpa do módulo email, sem referências residuais em `src/`/`tests/`).
- **Worktrees auxiliares inspecionadas (read-only):** `D:\Github\Birthub-360-worktrees\handoff-59-drift-monitor` (fix drift scan não commitado), `D:\Github\Birthub-360-worktrees\onda-035-integracoes-email` (preservação `06d36f07`), `D:\Github\Birthub-360-worktrees\candidata-integrada-20261129` e `onda-044-candidata` (vazias/locked — não auditáveis).
- **Checkout principal `D:\Github\Birthub-360`:** `onda-037-catalogo-21-c1` @ `4a0c45071a` = `2f7feeaa` + 1 commit de catálogo — **não é a base de auditoria**, não usado como evidência de estado da candidata.

## 5. Evidências Verificadas (Sanitizadas)

| # | Verificação | Resultado na candidata |
|---|---|---|
| E-01 | Lineage da candidata | `.git/logs`: `2f7feeaa` → merges fix/onda013, fix/onda012 (`1b78d9b7`), fix/onda014, fix/onda015 → cherry-pick ONDA-018 → `ae395c34` |
| E-02 | Consumer `bitrix-webhook-inbound` | `bootstrap/workers.ts:53` import + `:198` `createBitrixWebhookWorker()` — **conectado** |
| E-03 | Anti-ban WhatsApp | `whatsapp.service.ts:17` import throttler, `:536` `throttle(organizationId)`, `:539` `sendPresenceUpdate('composing')` — **conectado** |
| E-04 | B-08 split-brain | `src/lib/ai/tools/registry.ts:26` `export const toolRegistry = toolEngine;` — **corrigido** |
| E-05 | Drift monitor | `detectBitrixLocalDrift` só em `driftMonitor.ts:106` + `__tests__/driftMonitor.test.ts`; **ausentes** `driftScan.ts`/`bitrixDriftScan.worker.ts` na candidata |
| E-06 | Fix drift monitor | Existe em `handoff-59-drift-monitor/src/features/integrations/bitrix/{service/driftScan.ts, jobs/bitrixDriftScan.worker.ts, service/__tests__/driftScan.test.ts}` — branch `handoff/59-drift-monitor-bitrix` = `ae395c34` **sem commits** (arquivos não versionados) |
| E-07 | `src/lib/integrations/email/**` | **Diretório inexistente** na candidata; zero referências em `src/` e `tests/`; preservado em `onda-035/integracoes-email` @ `06d36f07` (commit de preservação a partir de `2f7feeaa`) |
| E-08 | Órfãos Bitrix legados | `lib/integrations/bitrix/{client,extractor,mapping}` e `features/bitrix/{client.ts,paginatedExtractor.ts,syncActivityToBitrix.ts,service/tokenRefreshLock.ts}` presentes; callers apenas em testes — B-01..B-07 persistem |
| E-09 | CNPJ órfãos | `CachedCnpjEnrichmentService`, `BrazilPublicCnpjService`, `DuckDBCnpjService`, `LeadEnrichmentService` presentes, callers só em testes — E-01..E-04 persistem |
| E-10 | Identidade CNPJ (E-06) | `enrichment/cnpjDiscovery.ts` implementa pipeline verificado (estados confirmado/provável/ambiguo/divergente/não-encontrado/aguardando-humano); `cnpj.util.ts` reduzido a `extractCnpjCandidatesByName`; caller real `enrichment.service.ts:41,431` — **corrigido** |
| E-11 | `/api/outbound` gate | `bootstrap/routes.ts:212` `unavailableLegacyModule('outbound')` — E-05 "legado em utilização" mantido |
| E-12 | `universalMeetingsTool` C-10 | `:220-229` POST direto `calendar/v3` com `accessToken` cru; `:266-272` Teams — **duplicado persiste** |
| E-13 | `AutonomousSdrService` S-18 | `simulated:true` em `:94,:115,:163,:183`; `scheduleCalendarMeeting` sem caller externo — **persiste** |
| E-14 | `WorkloadWellbeingService` S-17 | Somente definição + singleton `:384` — sem rota/persistência/callers |
| E-15 | Conectores planejados | `universalConnectors.catalog.ts` mantém microsoft365 (`:119`), unified_imap (`:150`), teams (`:204`), zoom (`:337`), calendly (`:353`) — S-13..S-16 inalterados |
| E-16 | gov.br stub S-11 | `GovBrSignatureProviderPort.ts` stub documentado; usado por `PrismaCrmDocumentRepository.ts:13` — inalterado |
| E-17 | `webhookIdempotency` S-03 / `google.sync` S-02 / `conectorManager` S-09 | Definições presentes, zero callers de produção — persistem |
| E-18 | SwarmAuditLog split-brain | `swarmAudit.service.ts:36-37` usa `prisma.swarmAuditLog`; **ausente** de `prisma/schema.prisma` — split-brain persiste (correção existe em `swarm-11-pietro-dados-825fc4f6` @ `a3ccdb29`, não mergeada) |
| E-19 | Voice-hub schedulers LGPD | `startRetentionScheduler`/`startSlaScheduler` só em definições e testes — sem caller de produção |
| E-20 | `SessionService` | `src/lib/auth/session.service.ts` órfão (remoção existe em `swarm-80-navi-mob-sec` @ `c211c965`, não mergeada) |
| E-21 | Feature flags | `useFeatureFlag` consumido apenas por `BugReportButton.tsx:35` — 11/12 flags sem gate |
| E-22 | RAG `vector.service` | Caller parcial mantido: `sdrOutboundDraft.agent.ts:17,134,279` |
| E-23 | `@deprecated` nos arquiváveis | Apenas 9 `@deprecated` não relacionados; **nenhuma** marcação nos ~16 candidatos restantes — marcações de `onda-034/t04-consolidar` não mergeadas |

## 6. Divergências encontradas (Estado Anterior → Posterior)

| ID | Item | Classificação |
|---|---|---|
| D-01 | `bitrix-webhook-inbound` consumer | **RESOLVIDO na candidata** (era "em branch" no SHA anterior) |
| D-02 | Anti-ban WhatsApp (PEND-129) | **RESOLVIDO na candidata** |
| D-03 | B-08 `toolRegistry` | **RESOLVIDO na candidata** |
| D-04 | Identidade CNPJ E-06 | **RESOLVIDO/confirmado na candidata** (pipeline verificado) |
| D-05 | `src/lib/integrations/email/**` (S-04..S-07) | **REMOVIDO na candidata** — provável via merge `fix/onda012-integracoes-p0` (commit único `1b78d9b7`, não decomposto); preservado em `onda-035/integracoes-email`. **Ação p/ Agente 00:** confirmar commit exato via `git log --diff-filter=D` |
| D-06 | Drift monitor fix | **Existe mas não versionado** — arquivos soltos no worktree `handoff-59-drift-monitor`; risco de perda |
| D-07 | `@deprecated` + consolidação C-10 (`onda-034/t04`) e deeplinks (`onda-034/t03`) | **Não mergeados na candidata** — C-10 e legados Bitrix/CNPJ seguem sem marcação |
| D-08 | SwarmAuditLog, schedulers voice-hub, SessionService, feature flags | **Abertos na candidata**; correções existem em branches swarm-* não mergeadas |

## 7. Demandas Encaminhadas (via Agente 00)

1. **À ONDA-034 / proprietário:** nenhuma correção funcional nova emitida por esta onda (matriz não autoriza a 024 a executar; escopo já coberto). Demandas de acompanhamento:
   - **Commitar e integrar o fix de drift monitor** (`handoff/59-drift-monitor-bitrix`): `driftScan.ts` + `bitrixDriftScan.worker.ts` + teste existem apenas como working-tree não commitada — risco de perda antes de qualquer merge. Fechar PEND-171 parcialmente (restam gov.br/M365/Zoom/Calendly/IMAP = decisão de produto).
   - **Merge-tracking atualizado para a candidata:** os itens D-01..D-04 estão resolvidos em `ae395c34`; restam pendentes de merge: `onda-034/t03`, `onda-034/t04` (`@deprecated` + C-10), `swarm-11-pietro` (SwarmAuditLog), `swarm-80-navi` (SessionService), correções dos handoffs 60/72/76/78.
   - **PEND-172:** restam ~16 candidatos a arquivar sem marcação; a remoção dos 4 módulos email na candidata foi executada **sem** as marcações `@deprecated` do t04 — registrar como precedente e confirmar se a remoção seguiu autorização (provável escopo de `fix/onda012-integracoes-p0`, Squads 50/55/67).
   - **Decisões humanas pendentes (inalteradas):** S-17 WorkloadWellbeing, S-14/S-15/S-16 (Zoom/Calendly/IMAP), S-13 M365 OAuth, gov.br real, sync bidirecional C-12, feature flags.
2. **Inventário global:** cabe ao Agente 00 atualizar — 63 componentes → **59 presentes + 4 removidos** na candidata; reclassificar S-08 para "canônico e operacional".

## 8. Falhas Não Resolvidas

- Não foi possível executar `git status`/`git diff`/`git show` (sem ferramenta de shell nesta sessão): a auditoria da candidata usou worktree populada no SHA correto, com ressalva de possível sujeira não detectada; a atribuição exata da remoção do módulo email a um commit específico ficou como "provável fix/onda012" (recomendado `git log --diff-filter=D -- src/lib/integrations/email`).
- `origin/main @ 9dbb4445` não auditado (recomendação do prompt era a candidata; main está atrás da linha de integração).

## 9. Riscos, Bloqueadores e Próximos Passos

1. **Risco de perda de trabalho:** fix de drift monitor (PEND-171) existe apenas em working tree de worktree — prioridade de commit.
2. **Risco de divergência documental:** o mapa de 63 componentes precisa de adendo registrando os 4 removidos e as 4 conexões efetivadas na candidata.
3. **Sem bloqueadores para esta onda:** auditoria read-only concluída; nenhuma escrita em código; GO-LIVE não declarado (NO-GO global mantido).
4. **Próximos passos:** Agente 00 atualizar inventário (PEND-120 parcial, PEND-171 pendente-com-entregável-não-commitado, PEND-172 em execução parcial, PEND-129 resolvido na candidata); autorizar commit do handoff 59; merge de `onda-034/t03+t04` antes da onda de saneamento.

## 10. Parecer Independente no SHA Final

**Classificação: `APROVADO COM RESSALVAS`**

Fundamentação: o objeto auditado (mapa de 63 componentes + inventário) foi revalidado componente a componente no SHA `ae395c34` por grep/leitura direta na worktree populada. O mapa permanece correto como fotografia da base `8b4d927`, e o delta até a candidata é favorável (4 conexões efetivadas, 4 remoções preservadas). Ressalvas: (a) 4 componentes já não existem na candidata — o mapa precisa de adendo; (b) o fix de drift monitor está não commitado (risco de perda, não defeito do mapa); (c) método indireto (worktree em vez de `git show`) por limitação de ferramentas — recomendo ao Agente 00 uma verificação `git status` na worktree auditada e `git log --diff-filter=D` para confirmar o commit da remoção email.

**Reauditoria do delta:** não se aplica — sessão read-only, zero alterações produzidas.

## 11. Ações delegadas ao agente coordenador (executadas nesta sessão)

1. Relatório gravado em `D:\Github\Birthub-360\.agents\runs\20261130-onda-024-p2-relatorio.md`.
2. Lock `D:\Github\Birthub-360\.agents\MISSAO_ATIVA-ONDA-024.md` → `status: ENCERRADA`.
3. Verificações sugeridas pendentes para o Agente 00: `git -C "C:\Users\Marcelo\.gemini\antigravity\worktrees\Birthub-360\global_birthub_audit_diagnosis" status --porcelain` e `git log --oneline --diff-filter=D 2f7feeaa..ae395c34 -- src/lib/integrations/email`.
