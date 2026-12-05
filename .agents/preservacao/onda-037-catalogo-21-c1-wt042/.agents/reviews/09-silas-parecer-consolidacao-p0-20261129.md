# PARECER 09-SILAS — Cadeia de Consolidação P0 (`feat/consolidacao-ondas-p0-20261129` @ `ae395c348e`)

- **Data:** 2026-11-29
- **Auditor:** Agente 09 (Silas) — Auditor Independente e Gate Final
- **Objeto:** merges de `fix/onda013-voice-pii-b07-stop` (`c19912a8a9`), `fix/onda012-integracoes-p0` (`1b78d9b7ca`), `fix/onda014-b08-tool-calling` (`9c6914f713`), `fix/onda015-mobile-sync-security` (`234ec026fc`) + cherry-pick ONDA-018 (`ae395c348e`).

## Veredito

**APROVADO_COM_RESSALVAS** — o conteúdo técnico dos fixes é real, cirúrgico e cobre os bloqueadores alegados (B-07, PII, STOP sem Lead, B-08, idempotência mobile). **Porém há ACHADO DOCUMENTAL GRAVE:** os merge commits `8155ee2a1c`, `ca3f596203` e `0beaa08eb3` alegam `(APROVADO Silas)` sem que exista parecer de commit correspondente para ONDA-014 (e pareceres de commit para ONDA-012/013). Detalhes na seção 3.

## 1. Diff consolidado

`git diff --stat 2f7feeaa2c..ae395c348e`: **54 arquivos, +3071/-155**. Concentração coerente com os 4 fixes + cherry-pick E2E: voice/whatsapp/sanitizer/socket (onda-013), integrações/cnpj/baileys (onda-012), gateway AI/tools (onda-014), mobile/bug-reports/manifest (onda-015), ci.yml/e2e (onda-018).

## 2. Pontos críticos auditados no diff

| Item | Evidência | Avaliação |
|---|---|---|
| **Guarda B-07 TRANSFER_CALL** | `voice-command-executor.service.ts`: `simulation===true` → `executed:false, verified:false, error:'EXECUTOR_SIMULATION_NOT_ALLOWED'`; sem executor SIP → fail-closed `TRANSFER_CALL_EXECUTOR_NOT_CONNECTED`. `command.processor.ts`: `DatabaseMutationRunner.simulation` rejeita `confirmed:true`. | ✅ Real e fail-closed — elimina o `executed:true` sem efeito. |
| **Sanitizer PII** | `sanitizer.ts` +220 linhas: `PiiCategory` (cpf/credit_card/token/clinical_data/email/phone), Luhn para cartão (`isLuhnValidCard`), strip de markup HTML/`{{}}`, placeholders `[XXX_REDACTED]`, `redactedPiiCategories` LGPD-safe. Teste +197 linhas. | ✅ Endurecimento real; resolve o gap apontado no parecer ONDA-013 de 28/11 (sanitizer antigo de 87 linhas). |
| **STOP WhatsApp sem Lead** | `whatsappMessage.service.ts`: condição reordenada — `isOptOutKeyword` agora dispara `recordOptOut` mesmo sem `lead` (subject por `phoneE164`, `leadId` nullable), flag legado preservado quando há Lead. | ✅ Corrige exatamente o furo confirmado no parecer 28/11 (`whatsappMessage.service.ts:177-208`). |
| **Socket.io autenticado** | `voiceSupervisorSocket.ts` (novo, 93 linhas): middleware `io.use` com `auth.api.getSession` (Better Auth), fail-closed `UNAUTHORIZED`, salas isoladas `org:{organizationId}:session:{sessionId}`. `server.ts` faz `attachVoiceSupervisorSocket(server)`. | ✅ Autenticação e tenancy por sala corretos. |
| **toolRegistry unification (B-08)** | `src/lib/ai/tools/registry.ts`: `toolRegistry = toolEngine` (singleton unificado do `ToolEngine`); `gateway/chat-model.ts` +119 linhas de function calling; teste `gatewayToolCalling.test.ts` +236. | ✅ Unificação real, não cosmética. |
| **Mobile idempotency (ONDA-015)** | `offlineSync.service.ts`: `X-Idempotency-Key`, `generateIdempotencyKey()`, backfill em `loadFromStorage()`, namespacing por `tenantId`; `AndroidManifest.xml` `allowBackup="false"`; `bugReport.api.ts` `sanitizeReportUrl`. | ✅ Coberto por parecer Silas `09-silas-parecer-onda015-mobile-sync-20261129.md` (APROVADO_COM_RESSALVAS) existente em `audit_independent_works`. |

## 3. Trilha de aprovações — ACHADO DOCUMENTAL

| Merge/Fix | Alegação | Parecer encontrado | Cobertura |
|---|---|---|---|
| `ca3f596203` ← `c19912a8a9` (ONDA-013) | "(APROVADO Silas)" | `09-silas-parecer-onda013-voz-omnichannel-20261128.md` — **APROVADO_COM_RESSALVAS**, mas emitido em 28/11 quando as correções estavam **não commitadas** na working tree; não cobre o SHA `c19912a8a9` | ⚠️ Parcial — aprovação de onda, não de commit |
| `8155ee2a1c` ← `1b78d9b7ca` (ONDA-012) | "(APROVADO Silas)" | `09-silas-parecer-onda012-integracoes-20261128.md` — idem, ressalvas explícitas "nenhuma das 4 correções P0 está commitada" | ⚠️ Parcial |
| `0beaa08eb3` ← `9c6914f713` (ONDA-014) | "(APROVADO Silas)" | **NENHUM** parecer `09-silas-parecer-onda014*` existe em `.agents/reviews/` (nem no checkout principal, nem em `audit_independent_works` @ `2f4313f7cb`). O parecer consolidado `09-silas-parecer-consolidado-trabalhos-pendentes-20261129.md` registra explicitamente essa lacuna: *"não foi localizado arquivo .agents/reviews/09-silas-parecer-onda014*.md correspondente"* | ❌ **GRAVE — alegação de aprovação sem evidência** |
| `6b1c711c7a` ← `234ec026fc` (ONDA-015) | sem alegação | `09-silas-parecer-onda015-mobile-sync-20261129.md` — APROVADO_COM_RESSALVAS, cobre o SHA | ✅ |
| `ae395c348e` (ONDA-018 cherry-pick) | — | `09-silas-parecer-onda018-ci-e2e-20261129.md` — APROVADO_COM_RESSALVAS, cobre o SHA | ✅ |

**Determinação:** o conteúdo de ONDA-014 é tecnicamente aprovado por esta auditoria (seção 2), mas a mensagem de merge carrega uma alegação de aprovação prévia que **não tem lastro documental**. Isso configura violação de trilha de auditoria (AGENTS.md §28/§31 — evidências verificáveis), ainda que não de código. Exigências para regularização:

1. Emitir retroativamente parecer formal para `9c6914f713`/`0beaa08eb3` (este documento pode servir de base, mediante deliberação do Orquestrador), **ou**
2. Corrigir a mensagem de merge / registrar adendo documental reconhecendo que a aprovação de ONDA-014 decorre desta auditoria.

Os pareceres de 28/11 para ONDA-012/013 devem ser complementados por adendo indicando que os SHAs commitados (`c19912a8a9`, `1b78d9b7ca`) contêm o trabalho antes não-commitado — verificado nesta auditoria como equivalente em escopo (stat dos commits bate com os arquivos listados nos pareceres).

## 4. Gates

`npx tsc --noEmit` **não executado** (auditoria read-only sobre objetos Git; worktree de auditoria sem `node_modules`; escopo do parecer é análise de diff). Os testes adicionados (sanitizer +197, socket +122, gatewayToolCalling +236, offlineSync.idempotency +378, whatsapp.service.send +271, cnpjDiscovery +182) cobrem os caminhos de sucesso e falha dos fixes — boa cobertura estática. **Ressalva:** gates executáveis devem rodar no CI/worktree com dependências antes de merge em `main`.

## Reprodutibilidade

`git log --oneline feat/consolidacao-ondas-p0-20261129`, `git diff --stat 2f7feeaa2c..ae395c348e`, `git show <sha> -- <paths>` para cada ponto crítico, `grep -rl` dos SHAs em `.agents/reviews/` e `git show --name-only 2f4313f7cb`.
