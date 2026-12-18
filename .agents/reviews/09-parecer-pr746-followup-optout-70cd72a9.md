Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 40 Ravi — follow-up automático de WhatsApp usa o motor oficial de opt-out + filtro de tenant explícito (DEM-20261211-001, LGPD B-13/§27) — PR #746 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/40-followup-optout-lgpd → main
Hash/Commit Auditado: 70cd72a9a6ff7681ca1bf458c9bdb2af0db531ff (base main@583171166; 1 commit; 3 arquivos, +158/−12)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/crm/jobs/followUp.worker.ts` (PRODUÇÃO) — 45b621038a8a0db3
- `src/features/crm/jobs/__tests__/followUp.worker.test.ts` — fef0292a48a3a8f6
- `tests/integration/followUp.worker.test.ts` — c5c05107872c4cae

## Verificações de Gate
- [x] P1-P4: mudança cirúrgica no worker; substitui a checagem parcial (`customFields.optOutWhatsApp` do lead) pelo motor oficial `checkOptOutStatus` já usado pela cadência (sem duplicar, §34).
- [x] Propriedade: `src/features/crm/**` é da Squad 40; `verify:ownership` OK.
- [x] Tenancy/LGPD: mérito correto (ver evidências).
- [ ] **Gate de CI: `npm run format:check` QUEBRA (OBRIGATÓRIO O-1).**

## Evidências reproduzidas (auditor)
- **Achado da autora confere:** `checkOptOutStatus` (`src/shared/services/optOutCheck.service.ts`) cobre (1) contato não encontrado na organização → bloqueia (`tenant_mismatch`, fail-closed), (2) contato anonimizado/excluído, (3) flags do contato, (4) flags dos leads vinculados (`optOutWhatsApp`), (5) `OptOutRecord` por leadId/e-mail/telefone, escopo `global` ou do canal. O worker agora chama isso ANTES de ler telefone/enviar, com o tenant do lead; antes lia `Contact` por `findUnique({id})` sem organização/`deletedAt`. A descoberta cross-tenant (`bypassRls`, única leitura de `Lead`) passou a excluir lead soft-deletado, e `contact.findFirst`/`lead.update` carregam `organizationId` explícito.
- `vitest.unit.config.ts src/features/crm/jobs tests/unit/bootstrap/workers.test.ts`: **2 arquivos, 8 testes passam**. `npx tsc --noEmit`: exit 0. `verify:ownership`: OK.
- **Mutações no worker (worktree descartável, restaurado; árvore limpa):** remover o bloqueio de opt-out → falha; contato sem filtro de organização → falha; lead sem `deletedAt: null` → falha; `update` sem `organizationId` → falha; checagem DEPOIS da leitura do telefone → falha (2); erro do opt-out virando envio (fail-open) → falha. **6 de 6 mortas**; baseline 6 verdes.
- **Integração (não executável aqui, sem Postgres):** li os 2 testes novos. (a) `OptOutRecord` `scope: 'WhatsApp'` (valor válido de `OptOutScope`) por `leadId`, sem flag em `customFields` → espera que `sendMessage` não seja chamado e `skippedOptOut ≥ 1`. (b) lead da org A apontado para contato da org B (a FK `Lead.contactId` é simples, então o dado cruzado é gravável): espera nenhum envio. Pela leitura o caminho está correto (o opt-out já bloqueia por `tenant_mismatch`, e o filtro explícito do worker é a segunda camada), mas **NÃO EXECUTADOS por mim** nem pela autora; só o CI prova.
- **`npm run format:check`** (`biome format src`, o mesmo passo que o `application gate` roda em `ci.yml:211`, bloqueante): na `main` (583171166) **0 erros**; neste SHA **2 erros**: `src/features/crm/jobs/followUp.worker.ts` (assinatura de `runDailyFollowUpScan` em 1 linha de ~120 colunas) e `src/features/crm/jobs/__tests__/followUp.worker.test.ts` (desestruturação do `vi.hoisted` em 1 linha). A autora declarou "biome ok" (provavelmente só `lint`). **Correção validada por mim:** `npx biome format --write` nesses dois arquivos altera só espaçamento/quebras (worker +6/−1; teste +20/−12), zera o `format:check` e os 6 testes seguem verdes (descartei a alteração; não corrigi o código da autora).
- CI do SHA (21 checks): `application gate`, Visual Regression, SonarQube e k6 em andamento; sem falha concluída ainda. **Prevejo falha do `application gate` no passo Prettier/format:check** (não observada: em andamento) — este parecer não depende dessa previsão, depende do que reproduzi localmente.

## Achados e Pendências
### OBRIGATÓRIO
- **O-1 (gate quebrado)** `npm run format:check` falha em 2 arquivos do PR (acima); a `main` está limpa. Corrigir com `npx biome format --write` nos dois arquivos, repetir `npm run format:check` e `npm run lint`, e nova revisão do SHA resultante. Obrigatório porque é gate de CI bloqueante (PROTOCOLO_QUALIDADE §3).

### OPCIONAL
- **O-2** A checagem do lead passou de `truthy` (`if (customFields.optOutWhatsApp) continue`) para `=== true` (motor oficial). Os escritores de `optOutWhatsApp` no repositório gravam `true` (webhooks de voz, `whatsappMessage.service`, `optOutCheck`), então não há perda conhecida; um valor não booleano vindo de import/sync deixaria de bloquear. Considerar um teste ou nota.
- **O-3** Contato de outra organização é contado como `skippedOptOut` (o motor responde `tenant_mismatch`); o log traz `matchedBy`, mas a métrica mistura opt-out real com dado inconsistente.
- **O-4** Os testes unitários mockam `checkOptOutStatus` inteiro (provam a ligação e a ordem, não a regra); a regra está nos testes do próprio serviço e na integração.
- **O-5** Os novos testes de integração usam telefones de aparência real (`11966665555`, `11944443333`, `11922221111`) — o PR #742 (higienização) está trocando exatamente esse padrão no mesmo arquivo; alinhar ao conflito/rebase para não reintroduzir.

### DECISÃO HUMANA
Nenhuma.

## Decisão
**REPROVADO** (commit 70cd72a9a6ff7681ca1bf458c9bdb2af0db531ff) por **O-1** (gate `format:check` quebrado). O mérito — motor oficial de opt-out antes de qualquer leitura/envio, filtros de tenant e `deletedAt`, fail-closed — está correto e coberto por 6/6 mutações.

- Para reaprovar: corrigir a formatação, reexecutar `npx tsc --noEmit`, `npm run lint`, `npm run format:check` e os testes da área, e o CI (incluindo o teste de integração `tests/integration/followUp.worker.test.ts`, que eu não pude executar) verde no novo SHA. A aprovação anterior de qualquer SHA diferente não se aplica. Não autoriza merge (exige ordem expressa do Marcelo).
