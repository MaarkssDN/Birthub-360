# RELATÓRIO CONSOLIDADO — ONDA-022-P2 · Privacidade / WhatsApp

- Sessão e Onda: ONDA-022-P2 (executor: devin-desktop-p2-onda-022, subagente Devin; auditoria final pendente do Agente 09 em sessão separada)
- Data: 2026-11-30 · Regime: EXECUÇÃO
- Worktree: `D:\Github\Birthub-360-worktrees\onda-022-p2\wt-privacidade` · Branch: `onda-022/p2-privacidade`
- SHA base: `0ad803184c` → **SHA final: `4cd9304c04`** (1 commit local, sem push)

## 1. Matriz Tarefa / PEND / Owner

| Item | PEND | Owner | Estado Anterior → Posterior |
|---|---|---|---|
| Wiring throttler/presença WhatsApp | PEND-116 | 56-Luna/69-Eli (frente) | PRESENTE no HEAD mas REVOGADO na worktree stale → CONCLUÍDO (restaurado + revalidado) |
| Opt-out tempo de envio + purga BullMQ | PEND-116/136 | 69-Eli | Idem → CONCLUÍDO |
| Janela comercial por fuso (enforceBusinessWindow) | PEND-116 | 44-Lola (cross-ownership, já registrado) | DEPENDÊNCIA AUSENTE no HEAD (tsc quebrado) → CONCLUÍDO (businessWindow.ts portado de c3d7d707c0) |
| Criptografia EmailMessage | PEND-121 | 08-Dora/07-Íris | CONCLUÍDO (verificado: ENCRYPTED_MODEL_FIELDS + interceptors + backfill script) |
| Consentimento/PII residual | PEND-121, PEND-180 | 07/08 + 009/029 | EM EXECUÇÃO PARCIAL — opt-in WhatsApp marketing ausente (lacuna documentada); PEND-180 é escopo 009/029, não tocado |
| Assert fallback-event (PEND-138, confronto ONDA-027) | PEND-138 | 17-cadência (cross) | BLOQUEADO (Docker) → CONCLUÍDO em nível unitário mockado; perna Postgres real segue BLOQUEADO por ONDA-033/027 |
| Writeback connectionId (PEND-137, confronto ONDA-027) | PEND-137 | 50/53 + Squad 10 | EM EXECUÇÃO PARCIAL — adapter fail-closed já em HEAD; residual = colunas `CopilotoBitrixFieldMapping` (schema, fora do escopo) |
| IMAP/outbound/stage-mapping/OOM (P1-03 itens) | PEND-119 | frentes 022/021/035 | FORA DO ESCOPO P2 (vivem em onda-035/integracoes-email e ONDA-021); verificado que HEAD não contém regressão |

## 2. Estado Anterior → Posterior (vereditos)

- **Worktree/ambiente**: checkout sparse+stale com reversão não commitada do trabalho ONDA-022 → **CONCLUÍDO** (disable sparse + restore; baseline = HEAD íntegro).
- **PEND-116 (controles WhatsApp)**: **CONCLUÍDO** — wiring confirmado em código e em teste (ver §3).
- **PEND-121 (PII)**: **EM EXECUÇÃO PARCIAL** — EmailMessage cifrado confirmado; residuais ALTA (`Company.qsa`, `WhatsAppMessage.body/phoneE164`, backfill pendente de execução operacional) permanecem como na onda original — exigem onda de continuação, não regressão.
- **PEND-138**: unit mockado **CONCLUÍDO**; real-infra **BLOQUEADO** (sem Postgres/Redis isolado desta onda).
- **PEND-137**: parcial, dependência de schema fora do escopo.
- **PEND-180**: não executado — ownership ONDA-009/029 (registrado para não confundir escopos).

## 3. Correções reais aplicadas (commit 4cd9304c04)

1. `src/features/cadence/domain/businessWindow.ts` + `src/features/cadence/__tests__/businessWindow.test.ts` — portados de `c3d7d707c0` (branch onda-035/crm-cadencias). Motivo: `whatsapp.service.ts:30` importa `isWithinCadenceBusinessWindow`/`resolveBusinessTimeZone` e o módulo **não existia neste HEAD** → `tsc --noEmit` quebrava. Cross-ownership cadence (dono 17/44), justificativa: dependência obrigatória do wiring P1-01b já commitado neste branch.
2. `src/features/cadence/infra/__tests__/PrismaCalendarSchedulerPort.test.ts` (novo) — cobre PEND-138: mocks explícitos de prisma/google.service/mailer/env/logger (sem Docker, sem rede, sem banco). 3 casos: sucesso propaga ids reais do Google; falha → persiste `CadenceCalendarEvent` com `googleEventId = fallback-event-<uuid>`, meet/iCal nulos, tenant/evidência íntegros; sem CadenceRun ativo → `cadenceRunId` null.

Manifesto de arquivos do commit: 3 arquivos, +410 linhas, zero deleções, zero alteração de migrações/rotação de chaves.

## 4. Comandos, testes e evidências (sanitizadas)

Ambiente: Windows, Node v22.23.5, npm ci limpo (2305 pacotes, `prisma generate` OK), vitest 4.1.12, config `vitest.unit.config.ts` serial.

- `node --max-old-space-size=8192 ./node_modules/typescript/bin/tsc --noEmit` → **exit 0, limpo** (após o port de businessWindow; antes do port, quebrava por módulo ausente).
- `vitest run -c vitest.unit.config.ts --no-file-parallelism`:
  - `src/features/cadence` (pasta inteira): **16 arquivos / 214 testes — 100% verde** (inclui businessWindow 12, PrismaCalendarSchedulerPort 3, optOut 19, cadence 48, cadenceService 14, rateLimit 20+9, scheduling 11, dealClosure 19).
  - WhatsApp/opt-out/PII/email: `whatsapp.service.send.test.ts` 6/6 (throttler real serializado por org + presença composing + bloqueio por janela comercial), `whatsapp.service.lock` 7/7, `whatsappMessage.service` 13/13, `optout.service.test` 11/11, `whatsappAntiBan` 3/3, `piiFields.unit` 12/12, `piiIndex.unit` 14/14, `emailReply.webhook` 3/3 → **69 testes verdes**.
- Evidências: saídas em `.agents/runs/20261130-onda-022-p2-executor-1.md` (checkpoint) e logs de terminal da sessão; nenhum PII/segredo nos artefatos.
- Travas honradas: nenhum envio real, nenhum contorno de limite, mocks explicitamente marcados no teste novo, migrações e plano de rotação intactos (nenhum arquivo prisma/migrations tocado), sem push/merge/deploy.

## 5. Falhas não resolvidas / riscos / bloqueadores

1. `node_modules` da worktree exigiu `npm ci` completo (~9 min); 1ª tentativa abortada por mim gerou corrupção transitória — resolvida com reinstalação limpa. Sem impacto no código.
2. Outros worktrees da mesma leva (onda-021-p2 etc.) apresentam o MESMO problema de checkout sparse/stale — recomendo ao Agente 00 verificar o provisioning das worktrees P2.
3. Residual PII ALTA (`Company.qsa`, `WhatsAppMessage`) e backfill EmailMessage pendente de janela operacional — onda de continuação necessária (já recomendado no consolidado T08 original).
4. Opt-in explícito para WhatsApp marketing inexistente (modelo opt-out + janela comercial) — decisão de política pendente.
5. PEND-138 perna Postgres real: BLOQUEADO até ONDA-033 entregar infra isolada (critério de desbloqueio da própria onda).
6. PEND-137 residual: migration de `CopilotoBitrixFieldMapping` (connectionId/fieldType) — propriedade Squad 10 (Pietro/Vera), handoff já emitido por 53-Vega.

## 6. Parecer independente no SHA final

**PENDENTE — Agente 09 (Silas)**, sessão separada, sobre `4cd9304c04`. Autoria e auditoria separadas conforme protocolo; este relatório não constitui parecer.

## 7. Governança

- Inventário global: atualização exclusiva do Agente 00.
- Cross-ownership edits neste commit: `src/features/cadence/domain|__tests__|infra/__tests__` (cadência — squads 40/17/44) — registro para ciência dos donos.
- Lock `MISSAO_ATIVA-ONDA-022-P2.md` marcado ENCERRADA ao final desta sessão.
