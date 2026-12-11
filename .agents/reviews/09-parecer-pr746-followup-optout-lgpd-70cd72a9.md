Auditor (Agente 09): Silas (executado por Muse)
Runtime da Auditoria: Muse
Agente Avaliado: Claude / agente/40-followup-optout-lgpd — PR #746
Runtime do Avaliado: Claude (Claude Code)
Onda/Branch: agente/40-followup-optout-lgpd → main
Hash/Commit Auditado: 70cd72a9a6ff7681ca1bf458c9bdb2af0db531ff (base main@58317116677aa475bae7db07f9e39af6f16b8849; escopo: 3 arquivos, +158/−12)
Parecer: APROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/crm/jobs/followUp.worker.ts` — 45b621038a8a0db3
- `src/features/crm/jobs/__tests__/followUp.worker.test.ts` — fef0292a48a3a8f6
- `tests/integration/followUp.worker.test.ts` — c5c05107872c4cae
- `src/shared/services/optOutCheck.service.ts` (não alterado, motor conferido) — 81f4e03bed073463
- `src/lib/prisma-interceptors.ts` (não alterado, allowlist conferida) — 586d098e66973468
- `src/features/integrations/whatsapp/whatsapp.service.ts` (não alterado, defesa em profundidade conferida) — 9016efdc66e49e39
- `AGENTS.md` — 3476d931dc936032
- `.agents/MATRIZ_PROPRIEDADE.md` — 67f852672dd5a798

## Verificações de Gate
- [x] P1-P4: mudança mínima e cirúrgica — 1 arquivo de produto (+28/−7), sem código morto, sem import órfão, sem log de debug, sem TODO novo; a checagem parcial antiga foi removida, não duplicada.
- [x] Propriedade: `src/features/crm/**` é do Squad 40 (AGENTS.md §15) e a branch é `agente/40-*`; ressalva de propriedade no teste de integração (ver O-2), sem impacto funcional.
- [x] Segurança/LGPD/Tenancy: motor oficial antes do envio, fail-closed, filtros de tenant explícitos, nenhum segredo/PII novo no diff, log novo só com leadId/organizationId/code/matchedBy.
- [ ] Evidências: parcial — unitário do escopo reproduzido verde e biome lint limpo; tsc, test:architecture, integração e CI do SHA NÃO EXECUTADOS/NÃO OBTIDOS (detalhe abaixo). A alegação do autor de "biome format limpo" NÃO se confirmou (O-1).

## Itens específicos do PR
- Escopo só o da missão (DEM-20261211-001) — OK — diff completo contra 58317116: 3 arquivos, +158/−12, nada fora (worker + unit + integração).
- `checkOptOutStatus(contactId, 'whatsapp', organizationId)` antes de ler telefone/enviar, em todos os caminhos — OK — followUp.worker.ts:68, dentro do `requestContext.run({ tenantId })` e antes do `contact.findFirst` (:80) e do `sendWhatsAppMessage` (:86); é o único caminho de envio do scan (o consumer BullMQ :124-134 só chama `runDailyFollowUpScan`; retry do job reexecuta o scan inteiro, rechecando). Nuance: o próprio motor lê e-mail/telefone do contato internamente (optOutCheck.service.ts:137-154) para casar `OptOutRecord` — necessário, sem log/exposição; a afirmação "antes de ler o telefone" vale para o worker.
- Motor oficial é o único; nenhum 4º motor; checagem parcial removida — OK — removido `customFields.optOutWhatsApp` do worker; o motor (optOutCheck.service.ts:109-298) cobre contato anonimizado/excluído (:171), flags do contato (:190-195), flags dos leads (:215-219) e `OptOutRecord` por leadId/e-mail/telefone com `organizationId` (:257-262), incluindo a flag antiga de lead — sem regressão de cobertura.
- `bypassRls` só na descoberta cross-tenant de Lead, com `deletedAt: null`, sem JOIN de Contact — OK — followUp.worker.ts:42-53, sem `include`; `Lead` está em `BYPASS_RLS_ALLOWED_MODELS` (prisma-interceptors.ts:127-137) e `Contact` não está.
- Leitura do contato e `lead.update` com `organizationId` explícito — OK — followUp.worker.ts:80-82 (`findFirst { id, organizationId, deletedAt: null }`, substitui o `findUnique { id }`) e :103-104 (`where: { id: lead.id, organizationId }`); além disso o motor já bloqueia contato de outro tenant como `tenant_mismatch` (optOutCheck.service.ts:156-168), antes mesmo da leitura do telefone.
- Erro na checagem de opt-out — OK, fail-closed (correto para LGPD) — exceção do motor propaga para o catch por lead (followUp.worker.ts:112-114): não envia, não atualiza o lead, registra warn e segue para os demais leads; contato ausente/anonimizado também bloqueia (optOutCheck.service.ts:156-184). Coberto por teste unitário reproduzido.
- Defesa em profundidade no envio — OK — `sendWhatsAppMessage` repete checagem por `OptOutRecord` via `isOptedOut` (whatsapp.service.ts:443-464), opt-in (:468) e janela comercial (:491), sem `skipOptOutCheck` neste fluxo; no caminho enfileirado (whatsapp.service.ts:424-438) o consumer reexecuta com `fromWorker: true` (whatsappCommand.worker.ts, via search_code), onde a checagem roda antes do envio real.
- Retorno ganha `skippedOptOut` sem quebrar chamadores — OK — search_code: únicos chamadores são o próprio worker e os testes; nenhum consumidor do shape antigo fora do diff.
- Testes de integração escritos mas NÃO executados pelo autor — NÃO EXECUTADO — lacuna de evidência registrada: os 2 cenários novos (OptOutRecord ativo; acesso cruzado org A→contato org B) nunca rodaram contra Postgres/Redis reais, nem pelo autor nem pelo auditor. O comportamento equivalente está coberto por leitura + unitário com mocks, mas a prova ponta a ponta com RLS real segue pendente.
- Regras do repo — OK com ressalvas — branch `agente/40-followup-optout-lgpd`, 1 commit sem segredo, descrição do PR bate com o diff, PR em draft aberto, head/base conferidos ao vivo via conector (70cd72a9 / 58317116).

## Evidências reproduzidas (auditor)
- `pull_request_read get/get_files/get_diff/get_commits` (conector GitHub) → PR #746 draft aberto, head 70cd72a9a6ff7681ca1bf458c9bdb2af0db531ff, base 58317116677aa475bae7db07f9e39af6f16b8849, 3 arquivos +158/−12, 1 commit; `mergeable_state: unstable`.
- Clone público esparso (filter=blob:none) + checkout do SHA exato → OK; `git diff 58317116 HEAD --stat` confirma 3 arquivos, +158/−12.
- `vitest run -c vitest.unit.config.ts src/features/crm/jobs/__tests__/followUp.worker.test.ts` → **6/6 testes verdes** (feliz, opt-out ativo sem enviar/tocar lead, ordem opt-out→telefone, soft-delete na descoberta, contato de outra org, erro na checagem fail-closed). Ressalva de ambiente: `node_modules` emprestado de outra árvore local, não `npm ci` do lockfile deste SHA.
- `biome lint` nos 2 arquivos src alterados → exit 0 (só aviso pré-existente de schema 2.5.11 vs CLI 2.6.8, que é a versão do package.json).
- `biome format` nos 2 arquivos src alterados → **exit 1, divergência de formatação introduzida pelo PR** (followUp.worker.ts:37 e followUp.worker.test.ts:3-10,139-141) — contradiz a alegação do autor.
- CI do SHA: **NÃO OBTIDO** — conector sem check-runs; Gmail sem e-mail de workflow do SHA 70cd72a9/branch (só comentário CodeRabbit de draft não revisado, 2026-12-11 07:13 -03). Na base main@5831711 há e-mail de falha do SonarQube Analysis (07:29 -03), pré-existente e sem relação com este diff.
- NÃO EXECUTADO: `tsc --noEmit` (timeout de 100s no checkout esparso com dependências emprestadas — nem verde nem vermelho, inconclusivo); `test:architecture`/`format:check` completos e lint da árvore inteira (checkout esparso); testes de integração (sem Postgres/Redis); clone completo em /tmp estourou o tmpfs de 512M antes do checkout — por isso a via esparsa.
- Base de evidência do veredito: **leitura integral do diff + motor/allowlist/envio conferidos na fonte + teste unitário do escopo reproduzido verde no SHA exato**. Sem CI do SHA e sem integração executada.

## Achados e Pendências
### OBRIGATÓRIO
- Nenhum. Nenhum caminho de envio sem a checagem oficial, nenhum vazamento cross-tenant, nenhum fail-open encontrado.

### OPCIONAL
- **O-1** followUp.worker.ts:37 e followUp.worker.test.ts:3-10 — formatação fora do biome (reproduzido, exit 1); 1 comando (`biome format --write` nos arquivos) resolve. Se o CI tiver gate de format, ele nasce vermelho neste SHA; corrigir antes do merge gera SHA novo e invalida este parecer (re-auditoria rápida do diff de formatação).
- **O-2** tests/integration/followUp.worker.test.ts — `tests/integration/**` é do Agente 04 na MATRIZ_PROPRIEDADE.md; o PR (agente/40) editou sem exceção registrada no commit/PR. Teste é do próprio módulo e a co-propriedade governada só está formalizada para `tests/unit/**`; registrar a exceção ou a anuência do 04.
- **O-3** tests/integration/followUp.worker.test.ts (cenário cruzado novo) — o `lead.update` que força a referência cruzada tem `.catch(() => undefined)`: se a escrita falhar, o teste não prova o cenário pretendido (tende a falhar pelo envio ao contato próprio, mas o motivo fica ambíguo). Remover o catch ou assertar a referência antes do scan, quando a integração for executada.
- **O-4** followUp.worker.ts:86-110 (pré-existente, fora do diff) — no caminho enfileirado, `lead.update`/`sentCount++` acontecem no enqueue, antes da checagem final do consumer; se o consumer bloquear por opt-out, o lead já foi marcado como interagido. Não é regressão deste PR; registrar como dívida.

### DECISÃO HUMANA
- Merge (com ou sem a correção de formatação O-1 antes, sabendo que SHA novo pede re-auditoria) e o momento de executar a suíte de integração contra Postgres para fechar a lacuna de evidência dos 2 cenários novos.

### Pendências fora do escopo
- SonarQube vermelho na main@5831711 (e-mail de 2026-12-11 07:29 -03) — pré-existente, não introduzido por este PR.

## Decisão
**APROVADO** (commit 70cd72a9a6ff7681ca1bf458c9bdb2af0db531ff).
- O follow-up passa a usar o motor oficial de opt-out antes de qualquer leitura de telefone/envio, fail-closed em erro, anonimizado, flag e OptOutRecord, com tenant explícito no contato e no update e bypass restrito à descoberta de Lead sem soft-delete.
- Unitário do escopo reproduzido 6/6 verde no SHA exato; ressalvas não bloqueantes: formatação biome (O-1), propriedade do teste de integração (O-2) e integração/CI não executados.
- Qualquer alteração depois deste SHA invalida o parecer.
- Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
