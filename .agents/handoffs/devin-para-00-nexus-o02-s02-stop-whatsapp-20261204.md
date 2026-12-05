# Handoff — NP-O02-S02 · STOP WhatsApp / opt-out sem Lead

- **Missão:** B360-MISSAO-NEXUS-PRIME-001 · Onda NP-O02 · Slot funcional S02 (STOP WhatsApp)
- **Executor:** NP-O02-S02 (ID real a confirmar pelo Agente 00 — slot funcional, não ID da matriz)
- **Data:** 2026-12-04
- **Worktree:** `C:\Users\Marcelo\birthub-wt\devin-stop-whatsapp`
- **Branch:** `devin/20261204-stop-whatsapp`
- **Base/SHA:** `1aaebb82bc86bbafe7c1104cb9ddc3c7b14da2b3` (= origin/main, confirmado via `git rev-parse HEAD`)
- **Estado da worktree no preflight:** limpa (`git status --porcelain` vazio); `node_modules` é SYMLINK para `D:\Github\Birthub-360\node_modules` (compartilhado — nenhuma mutação de deps executada ou permitida)
- **Gate:** NO-GO global vigente; execução limitada a escopo não destrutivo em isolamento. Sem commit/push/merge — diff entregue para Tess.

---

## 1. Resultado por tarefa

| Tarefa | Status | Evidência |
|---|---|---|
| T01 Preflight | CONCLUÍDA | SHA/base/branch confirmados; worktree limpa; lock de symlink node_modules registrado |
| T02 Auditoria do fluxo | CONCLUÍDA | Mapa completo abaixo (§2) |
| T03 Localizar branch/dono | CONCLUÍDA | Branch e arquivos localizados; bug principal já corrigido na base pelo commit `8bc86d507d` (ancestral de HEAD — verificado com `git merge-base --is-ancestor`) |
| T04 Reproduzir STOP sem Lead | CONCLUÍDA (por auditoria + testes existentes) | Testes POS4 já existentes em `whatsappMessage.service.test.ts` cobrem os 3 cenários (contato sem lead, número desconhecido, com lead) |
| T05 Opt-out idempotente + bloqueio independente de Lead | CONCLUÍDA COM RESSALVA | Bloqueio independente de Lead já garantido na base; **lacuna real encontrada e corrigida: duplicação de `OptOutRecord` em STOPs repetidos** — dedupe implementado em `recordOptOutAndPurgePendingJobs` |
| T06 Concorrência/tenant/consentimento | PARCIAL | Coberto por testes unitários com mocks (tenant isolation já testado em `optOut.test.ts` — "opt-out de um tenant nunca bloqueia outro"). Execução dos testes **BLOQUEADA** — ver §5 |
| T07 Validação antes/depois | PARCIAL | Diff e testes escritos; execução BLOQUEADA pelo ambiente (§5) |
| T08 Handoff | CONCLUÍDA | Este documento |

## 2. Auditoria do fluxo real (arquivo:linha)

**Recepção do STOP (inbound WhatsApp/Baileys):**
- `src/features/integrations/whatsapp/whatsapp.service.ts:308-342` — handler `messages.upsert` → `persistWhatsAppMessage` (com dead-letter em falha).
- `src/features/integrations/whatsapp/whatsappMessage.service.ts:112-277` — `persistWhatsAppMessage`: early-returns para não-chat individual (`@s.whatsapp.net` apenas, linha 15-17) e `phoneE164` não normalizável (linha 116); idempotência por `waMessageId` único (linhas 118-127); resolve Contact por índice cego de telefone com RLS (linhas 54-82) e Lead aberto (linhas 85-95).
- **Opt-out (linhas 185-223):** para QUALQUER `direction==='inbound'` + `isOptOutKeyword(body)`, registra via `recordOptOutAndPurgePendingJobs` com `subject { leadId?, email?, phoneE164 }` e `scope 'global'` — **independente de Lead/Contato existirem**. Flag legado `lead.customFields.optOutWhatsApp` só quando há lead (linhas 186-201).

**Persistência:**
- `src/features/notifications/opt-out/optout.service.ts` — `recordOptOutAndPurgePendingJobs` → `recordOptOut` (`src/shared/services/optOutService.ts:34`) → porta `OptOutRepository`; adaptador real `src/shared/infra/PrismaOptOutRepository.ts` (tabela `OptOutRecord`, scope mapeado lowercase↔PascalCase).
- Domínio puro: `src/shared/domain/optOut.ts` (normalização E.164 via `toE164BR`, match por qualquer identificador).

**Gate de envio:**
- `src/features/integrations/whatsapp/whatsapp.service.ts:438-458` — `sendWhatsAppMessage` chama `isOptedOut(prismaOptOutRepository, org, {leadId?, email?, phoneE164: toE164BR(number)}, 'whatsapp')` antes do disparo (cobre worker via `whatsappCommand.worker.ts:69-77` com `fromWorker:true`; erros de opt-out são permanentes → DLQ, `whatsappCommand.worker.ts:17-26`).
- `src/features/cadence/infra/dispatchers/CadenceDispatchers.ts:197-215` — `checkOptOutStatus(contactId,'whatsapp',org)` antes do toque de cadência WhatsApp.
- `src/features/market-intelligence/server/actionExecutor.service.ts:131-139` — `isOptedOut` por sujeito completo.
- `src/features/crm/jobs/followUp.worker.ts:55` — checa só flag legada `optOutWhatsApp`, mas o gate real é o `sendWhatsAppMessage` abaixo dele.

**Por que "STOP sem Lead" falhava antes (já corrigido na base):** o commit `8bc86d507d` (2026-11-24, "POS4") moveu o registro de opt-out para fora do bloco `if (lead)` — antes, sem lead aberto nada era persistido. Confirmado: o comentário em `whatsappMessage.service.ts:177-184` documenta exatamente esse bug e os testes POS4 (linhas 347-499 do teste) já existem na base.

**Lacuna residual encontrada e corrigida nesta missão:** `recordOptOut` (`shared/services/optOutService.ts:34-73`) sempre executa `repo.create` — `OptOutRecord` não tem constraint UNIQUE (`prisma/schema.prisma:3181`). STOPs repetidos (mensagens distintas, mesmo sujeito+escopo) empilhavam registros duplicados. Corrigido com dedupe em `recordOptOutAndPurgePendingJobs` (ver §3).

## 3. Alterações realizadas (não commitadas)

### `src/features/notifications/opt-out/optout.service.ts` (+42/-3 aprox.)
Em `recordOptOutAndPurgePendingJobs`:
1. Normalização do sujeito movida para antes do registro.
2. **Dedupe:** antes de `recordOptOut`, consulta `repo.findMatches(org, normalized)` e reutiliza registro existente SOMENTE quando `scope` E os três identificadores normalizados (`leadId`, `email`, `phoneE164`) coincidem exatamente — evita tanto duplicatas quanto reutilização que enfraqueceria o casamento futuro (ex.: leadId com `onDelete:SetNull`).
3. **Fail-safe:** falha no `findMatches` de dedupe → WARN + degrada para "sempre cria" (nunca impede o registro do opt-out — LGPD é a trava mais forte).
4. Purga de jobs pendentes roda SEMPRE, inclusive quando o registro é reutilizado.

Justificativa de escopo: `recordOptOutAndPurgePendingJobs` tem UM único caller de produção (`whatsappMessage.service.ts:206`) — mudança confinada ao fluxo STOP WhatsApp, sem tocar `shared/services/optOutService.ts` (propriedade Agente 01) nem schema (proibido criar migration).

### `src/features/notifications/opt-out/__tests__/optout.service.test.ts` (+156)
4 novos testes: (a) STOP duplicado reutiliza registro + purga roda mesmo assim; (b) escopo diferente não deduplica; (c) conjunto de identificadores diferente não deduplica; (d) falha no findMatches não impede registro.

### `src/features/integrations/whatsapp/__tests__/whatsappMessage.service.test.ts` (+18)
1 novo teste: STOP com mesmo `waMessageId` (reentrega Baileys) não gera segundo `OptOutRecord` nem re-purga fila (early return por idempotência de mensagem).

`git diff --stat`: 3 arquivos, +213/-3.

## 4. Cobertura de testes existente (baseline, não re-executada)

- `whatsappMessage.service.test.ts` describe "POS4": STOP sem lead / número desconhecido / com lead / mensagem comum / outbound — já provam registro por telefone+e-mail e purga de jobs com isolamento de tenant.
- `optout.service.test.ts`: estados BullMQ pendentes, resiliência a falha de remove, sujeito sem identificador, multi-fila, fila nula, opt-out sem lead por telefone e por e-mail.
- `src/features/cadence/__tests__/optOut.test.ts`: matriz canal×canal, match por telefone sem leadId, isolamento por organização, `assertNotOptedOut`.

## 5. BLOQUEIO — execução de testes

**Comando tentado:**
```
npx vitest run -c vitest.unit.config.ts --no-file-parallelism \
  src/features/notifications/opt-out/__tests__/optout.service.test.ts \
  src/features/integrations/whatsapp/__tests__/whatsappMessage.service.test.ts
```
**Resultado:** exit 1 — `ERR_MODULE_NOT_FOUND: Cannot find package 'vite'`.

**Causa raiz (evidência):** `node_modules` desta worktree é symlink para `D:\Github\Birthub-360\node_modules`, cujo conteúdo está **stripped**: diretórios de pacotes (`vite`, `vitest`, `typescript`, `lodash`…) contêm apenas `dist/`/`node_modules/`/`types/` — **sem `package.json`** na raiz dos pacotes (verificado com `ls -la node_modules/vite`, `node_modules/vitest`, `node_modules/typescript/lib` — este último só tem diretórios de locale, sem `tsc.js`). Resolução de pacotes Node falha; `npm install/ci` é PROIBIDO (mutaria deps do checkout principal). Vitest, tsc e qualquer runner estão **NÃO EXECUTÁVEIS** neste ambiente.

**Ação necessária (para o 00/Tess/Bento):** provisionar `node_modules` íntegro (com manifests) nesta worktree ou autorizar execução em ambiente com deps válidas, depois rodar:
```
npm run test:unit -- src/features/notifications/opt-out src/features/integrations/whatsapp src/features/cadence/__tests__/optOut.test.ts
npx tsc --noEmit
```

## 6. Riscos, limitações e decisões pendentes

1. **Concorrência de STOPs simultâneos:** dedupe é check-then-create — janela residual pode gerar 2 registros sob corrida real. Deduplicação estrita exige constraint UNIQUE em `OptOutRecord` → **migration/schema é propriedade de 11-Pietro/01** — registrar como proposta, não implementado.
2. **JIDs `@lid`:** `isIndividualChat` (`whatsappMessage.service.ts:15-17`) só aceita `@s.whatsapp.net`. Se o Baileys entregar STOP com `remoteJid` `@lid`, a mensagem inteira é descartada (sem opt-out). Não reproduzido/confirmado neste ambiente; `persistWhatsAppMessage` não recebe `remoteJidAlt`/`participant` — exigiria estender assinatura e o handler em `whatsapp.service.ts`. **Recomendado handoff para Agente 56 (Luna).**
3. **`universalMessagingTool.ts:256-275`** (propriedade Agente 07): pré-checagem de opt-out consulta `optOutRecord` apenas por `leadId` — um STOP sem lead (`leadId:null`, casa por phone/email) não é detectado ali. **O gate final continua íntegro**: envios reais passam por `sendWhatsAppMessage`→`isOptedOut` por telefone. É defesa-em-profundidade degradada, não vazamento. Sugerir alinhamento da pré-checagem ao `isOptedOut` por identificadores — handoff para 07.
4. **`recordContactOptOut`** (`optOutCheck.service.ts:318-425`) cria `OptOutRecord` direto via Prisma sem dedupe — outro caminho (manual/LGPD), fora do escopo STOP WhatsApp; registrado para ciência.
5. **Dados reais:** nenhum dado real usado; todos os testes com mocks/valores sintéticos. Nenhuma mensagem enviada. Sem acesso a banco.
6. **Ownership:** arquivos tocados pertencem a `src/features/notifications/opt-out/**` (Squad 60/Agente 69- Eli, opt-out) e `src/features/integrations/whatsapp/**` (Agente 56 — apenas teste). Não editei `shared/**`, `prisma/**`, nem prompts de agentes.

## 7. Rollback

Diff não commitado; rollback = `git checkout --` nos 3 arquivos (ou descarte do patch). Nenhuma migração, config, dep ou dado foi alterado.

## 8. Próximos passos

1. 00/Tess: revisar diff, rodar testes em ambiente com deps válidas (§5), submeter a Silas.
2. Propor a 11-Pietro/01: UNIQUE constraint para dedupe sob concorrência (item §6.1).
3. Handoffs sugeridos: `@lid` → 56; pré-checagem do `universalMessagingTool` → 07.

**Veredito técnico (não é aprovação):** bug reportado já estava corrigido na base; lacuna de idempotência de registro corrigida com dedupe conservador e fail-safe; testes unitários escritos cobrindo positivo/negativo/idempotência/tenant — **pendentes de execução por bloqueio de ambiente**.
