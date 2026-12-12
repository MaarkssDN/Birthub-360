# Parecer G4 — PR #737 — Onda 6, testes flaky e2e/integração (MEL-44/45), v2

- **Auditor (Agente 09):** Silas (executado por Muse)
- **Runtime da Auditoria:** Muse
- **Agente Avaliado (ID):** Agente 14 (Bia) — PR #737
- **Runtime do Avaliado:** Claude (Claude Duet — sessão que continuou os agentes parados no limite de uso em 10/12/2026)
- **Onda/Branch:** `agente/14-onda6-flaky-testes-v2` → `main`
- **Hash/Commit Auditado:** `36c95b6adb46fdd86e34ce26b472269e8471030e` (base `main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a`; escopo: diff `3ca0d2ec...36c95b6a`, 8 arquivos, **+261/−65**)
Parecer: REPROVADO

> **ATENÇÃO — SHA auditado não é mais o head.** O head atual do PR é `0bc6e68fe5950bc33d280d40158c7dc28d4579bf` (commit "test(14): manter a limpeza entre testes da main (soft delete) — corrige lgpd-consent-flywheel-rls", 2026-12-10T21:21:56Z, autor Claude). **Este parecer vale somente para `36c95b6a` e não vale para `0bc6e68f`.** Qualquer alteração depois de `36c95b6a` invalida o parecer. A única diferença entre os dois SHAs, por leitura via API, é `tests/helpers/integration-setup.ts` (87 linhas de diff entre eles; os outros 7 arquivos são idênticos). O commit `0bc6e68f` reverte o `cleanDatabase` para o da main — ou seja, corrige o achado B-01 abaixo — mas **não foi auditado aqui** e precisa de parecer próprio no SHA exato antes de qualquer decisão.
>
> **Atenção adicional:** o corpo atual do PR (lido via API em 2026-12-10) já descreve o estado pós-`0bc6e68f` ("O `cleanDatabase` entre testes ficou igual ao da main (ver commit 0bc6e68f abaixo)"). Essa descrição **não corresponde ao SHA auditado `36c95b6a`**, no qual o `cleanDatabase` é o DELETE físico do #403. Quem ler só o corpo do PR pode concluir, errado, que `36c95b6a` já está corrigido.

## Arquivos auditados (sha256, 16 primeiros hex)

Método: conteúdo lido via API do GitHub (`get_file_contents`, `ref=36c95b6a...`); sha256 calculado sobre o texto lido (CRLF normalizado para LF). Arquivos da base lidos com `ref=3ca0d2ec...`; diff `base→36c` reconstruído por comparação dos textos lidos (sem checkout, sem execução de código do repositório, conforme o bloqueio de execução).

| Arquivo | sha256[:16] em `36c95b6a` | Diff base→36c |
|---|---|---|
| `playwright.config.ts` | `dba9c19b856c1855` | +45/−2 |
| `src/features/intelligence/agents/__tests__/base.agent.budget.test.ts` | `8ac416cd909a0324` | +53/−0 |
| `tests/helpers/integration-setup.ts` | `09202de2c1cfd331` | +139/−50 |
| `tests/integration/capability-engine.test.ts` | `562d95d9da15ab3f` | +5/−4 |
| `tests/integration/import-agent-catalog.test.ts` | `20200c461e105f3e` | +10/−6 |
| `tests/integration/backfill-contact-pii.test.ts` | `21580d7ebaf12300` | +1/−1 |
| `tests/integration/backfill-voice-transcript-pii.test.ts` | `78ba1c060ef33322` | +1/−1 |
| `vitest.integration.config.ts` | `2a1b76cf44d70ba7` | +7/−1 |
| **Total** | | **+261/−65** |

A contagem +261/−65 é a do SHA auditado e bate com o briefing original. O head atual do PR exibe +212/−41 (`pull_request_read`, `additions: 212, deletions: 41, changed_files: 8`) porque `0bc6e68f` removeu parte do diff de `integration-setup.ts`. Os 8 arquivos são exatamente os da missão; nada fora deles entrou.

Outros arquivos lidos na base `3ca0d2ec` para fundamentar o parecer: `package.json` (`"type": "module"`, linha 5), `.github/workflows/ci.yml`, `.agents/MATRIZ_PROPRIEDADE.md`, `scripts/architecture/verify-file-ownership.ts`, `src/lib/prisma-interceptors.ts` (`AUDITABLE_MODELS`, linhas 164–192), `prisma/schema.prisma` (relações `leadId` e `organizationId`), `tests/integration/lgpd-consent-flywheel-rls.test.ts`, `scripts/seed-capability-engine.ts`, `src/features/job-roles/catalog/agentCapabilities.normalized.json` (394 entradas, 2053 códigos) e `roleCapabilities.normalized.json` (116 entradas), `tests/e2e/global-setup.ts`, `tests/e2e/e2e-server.ts`, `server.ts` (linhas 71, 119–120). Arquivos do #403 lidos nos SHAs `23b84f4295c10267893f121ab4aa95fef33902bf` (base de merge) e `eba6d94d061a106f2d49cf0854fd7f59471a6ac8` (head).

## Verificações de Gate

- [ ] P1 — Mudança mínima e simples (ver item 1 e itens a–k; o diff é mínimo no escopo, mas carrega B-01 e B-02)
- [ ] P2 — Sem código morto, imports órfãos, logs de debug, TODO (nada encontrado no diff; ver item 3)
- [ ] P3 — Propriedade (ver item 2 e item j; `verify:ownership` **não reproduzido** — execução bloqueada)
- [ ] P4 — Segurança / LGPD / Tenancy (ver item 4; trava `_test` analisada por leitura em item b; sem segredo novo no diff)
- [ ] Evidências — gates reproduzidos pelo auditor: **nenhum gate de execução foi reproduzido** (ver "Evidências reproduzidas (auditor)")

## Itens específicos do PR

### a. Fidelidade ao #403 — OK, com ressalva herdada (ver B-01)

- Comparado o diff `23b84f4295..eba6d94d` (PR #403: +228/−53, 8 arquivos, `pull_request_read` do #403, head `eba6d94d`, base `23b84f4295`, estado aberto, `mergeable_state: dirty`) com o diff `3ca0d2ec...36c95b6a` (+261/−65, mesmos 8 arquivos). Nada do #403 fora destes 8 arquivos entrou.
- **Idênticos entre #403-head e 36c:** `base.agent.budget.test.ts`, `backfill-contact-pii.test.ts`, `backfill-voice-transcript-pii.test.ts`, `vitest.integration.config.ts`.
- `playwright.config.ts`: difere do #403 em **1 linha** — `timeout` do `webServer`: 60_000 no #403, 180_000 em 36c. A mudança veio da evolução da main (a base do #403 tinha 60_000; a main atual já tem 180_000). Correto manter o da main.
- `capability-engine.test.ts`: mesma remoção da 2ª re-execução do seed; 36c atualiza o comentário de contagem (~1000 grants: 927 + 113 no #403 → ~2170: 2053 + 116 em 36c, valores da main atual — verificados em item d) e normaliza `180000` → `180_000`. Correto.
- `import-agent-catalog.test.ts`: mesma reimportação única; a única diferença é o `beforeAll(..., 90_000)` que existe na main atual e não existia na base do #403. Correto.
- `tests/helpers/integration-setup.ts`: 36c = versão do #403 **+** evolução da main (preservação de `compliance-baseline-org`, 8 tabelas a mais na lista RESTRICT vindas da main — ver item c) **+** trava `_test` nova. O `cleanDatabase` por DELETE físico via `getCleanupClient` **já existia idêntico no #403** (`403head/tests/helpers/integration-setup.ts`, linhas 264–269, idêntico ao de 36c): o defeito B-01 foi herdado do #403, não criado na reaplicação — mas a v2 o reproduziu integralmente, e a missão pedia aplicação seletiva, não cópia acrítica.

### b. Trava `_test` em `tests/helpers/integration-setup.ts` — OK, com 2 observações (O-01, O-02)

Funções lidas em `36c/tests/helpers/integration-setup.ts`, linhas 76–99:

```ts
function databaseNameOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    return '';
  }
}
function assertGlobalCleanupTarget(url: string, operation: string): void {
  const dbName = databaseNameOf(url);
  if (!/_test$/i.test(dbName)) {
    throw new Error(
      `${operation} abortada: o banco alvo da conexão owner não termina em "_test" ` +
        `(recebido "${dbName || '(vazio)'}"). A limpeza global só roda em banco de teste descartável.`,
    );
  }
}
```

Análise caso a caso, por leitura (sem execução):

- **Termina em `_test`, maiúsculas/minúsculas:** `/_test$/i` aceita `prospectordb_test`, `prospectordb_TEST`, `Test` final. OK.
- **Query string:** `new URL(url).pathname` exclui `?query` — `.../prospectordb_test?schema=public` extrai `prospectordb_test`. OK.
- **Porta:** porta não entra no `pathname`. OK.
- **Senha codificada:** senha fica em `userinfo`, não no `pathname`; `%`-escapes no nome do banco passam por `decodeURIComponent` (`prospector%5Ftest` → `prospector_test`). OK.
- **URL sem nome de banco:** `pathname` `/` → `''` → aborta. OK.
- **URL inválida:** `new URL` lança → `catch` retorna `''` → aborta. OK. (`decodeURIComponent` com `%` malformado também lança e cai no mesmo `catch` — aborta, direção segura.)
- **Falso positivo evitado:** `/_test$/` exige o `_` — `contest`/`latest` não passam. OK.
- **Falso negativo seguro:** nome com barra final (`/db_test/`) não casa e aborta — seguro, só conservador.
- **Chamadas:** `assertGlobalCleanupTarget` é chamada em `getCleanupClient` **antes** de `new Client`/`connect` (linhas 300–302) e no caminho global de `deleteOrganizationsAsOwner` (linha 137) **antes de qualquer DELETE**. Não há variável de ambiente que pule a trava: a função não lê `process.env`; `testOwnerDatabaseUrl` só escolhe *qual* URL usar (MIGRATOR/DIRECT_URL ou derivação da `DATABASE_URL`) e a trava sempre incide sobre a URL resultante.
- **Observação (O-01):** em `deleteOrganizationsAsOwner` a trava **não** é "antes de conectar": `new Client` + `await client.connect()` acontecem nas linhas 116–117 e a trava só na linha 137 (depois ainda do `set_config('app.bypass_rls', ...)` com `.catch(() => {})` da linha 119). Não há mutação de dados antes da trava (só conexão e `set_config` de sessão), então não há risco de dado — mas a afirmação do corpo do PR e da mensagem do commit ("aborta antes de conectar") é **falsa para este caminho**. Mover a trava para antes do `new Client` alinha código e alegação.
- **Caminho filtrado sem trava (O-02):** o caminho com lista de ids (`deleteOrganizationsAsOwner` com `where`, e o fallback de `prisma.organization.delete`) **não** chama a trava — deleta por ids explícitos na conexão owner, qualquer que seja o banco da URL owner (que é independente da `DATABASE_URL` checada no seatbelt do topo do arquivo). É aceitável como está porque o escopo é uma lista explícita de ids criados pelos próprios testes e `compliance-baseline-org` é filtrada (linha ~132), mas o risco que motivou a trava (URL owner mal configurada apontando para produção) continua existindo nesse caminho: bastaria um teste passar um id que também exista em produção. Endurecimento barato e recomendado: chamar a trava também no caminho filtrado (ou documentar a decisão de não fazê-lo).

### c. Limpeza em `integration-setup.ts` — FALHA (B-01; o resto OK)

- **Baseline preservada:** sim, nos dois caminhos — global: `WHERE "organizationId" != 'compliance-baseline-org'` / `DELETE FROM "Organization" WHERE id != $1` (linhas ~250–258); filtrado: `targetIds.filter((id) => id !== 'compliance-baseline-org')`. As consultas de consentimento também excluem a baseline. OK.
- **Ordem dos DELETE respeita FKs:** no caminho global, `RESTRICT_FK_TABLES` (filhos) → `TimelineEvent` (via `leadId`) → `Activity` → `"user"` → `Organization` por último. `Activity.leadId` e `TimelineEvent.leadId` são `onDelete: Restrict` (`prisma/schema.prisma`, linhas 761 e 795) e são apagados antes de `Lead`/`Organization`. OK.
- **`.catch` engolindo erro:** removido no caminho filtrado para os DELETEs de `ConsentAuditRecord`/`ConsentAuditChainHead` (o #403 ainda tinha `.catch(() => {})` neles; 36c removeu). Permanece um `.catch(() => {})` no `set_config('app.bypass_rls', ...)` (linha 119) — pré-existente na main, só configuração de sessão, não apaga erro de DELETE. OK, com a ressalva O-06.
- **Nenhuma tabela de fora:** a lista `RESTRICT_FK_TABLES` é **idêntica** entre base e 36c (29 tabelas, conferido por extração programática das duas versões). O `cleanDatabase` de 36c toca as mesmas 7 tabelas do da main (`TimelineEvent`, `Activity`, `Note`, `PublicLeadConsent`, `Lead`, `Contact`, `Company`). OK quanto à lista.
- **FALHA — o que 36c faz com `cleanDatabase` (B-01):** a main implementava `cleanDatabase` com `prisma.*.deleteMany()` por tenant (`base/tests/helpers/integration-setup.ts`, linhas ~232–244). `Lead`, `Company`, `Contact`, `Activity` e `TimelineEvent` estão em `AUDITABLE_MODELS` (`src/lib/prisma-interceptors.ts`, linhas 164–192), e o interceptor converte `delete/deleteMany` em **soft delete** (`deletedAt`, + `AuditLog`) — a linha permanece no banco. 36c troca isso por DELETE físico cru na conexão owner (`36c/tests/helpers/integration-setup.ts`, linhas 270–276: `DELETE FROM "TimelineEvent"`, `"Activity"`, `"Note"`, `"PublicLeadConsent"`, `"Lead"`, `"Contact"`, `"Company"`), sem `WHERE`. A remoção física do `Lead` dispara os `ON DELETE CASCADE` de `Lead` — e o schema tem **muitos** filhos em cascata fora das 7 tabelas: `FlywheelApproachRecord.leadId` e `FlywheelFewShotExample.leadId` (`prisma/schema.prisma`, linhas 5938 e 5993), além de `LeadStageHistory` (1157), `LeadFieldChange` (1217), `CrmDealItem` (1627), `ConversationSignal` (2319), `CopilotoDealHealthSnapshot` (2603), `MesaTratamentoTreatment` (3466), `CadenceRun` (3655), `CadenceCalendarEvent` (3767), `DealClosureEvent` (3938), `LeadTouchpoint` (5675) e `Attachment` (849). O comentário de 36c ("A limpeza global abaixo é semanticamente idêntica — o loop antigo já apagava todas as linhas de todas as orgs") é **falso**: o loop antigo marcava `deletedAt` e preservava as linhas (e suas cascatas); o novo as remove fisicamente junto com todos os filhos em cascata.
- **Impacto concreto em `lgpd-consent-flywheel-rls.test.ts` (confirmado por leitura):** o teste cria, no `beforeAll`, um `Lead` por org (`lead-<org>`) e linhas `FlywheelApproachRecord`/`FlywheelFewShotExample` referenciando-o (`tests/integration/lgpd-consent-flywheel-rls.test.ts`, linhas 22–33, 70–79; comentário da linha 22: "Flywheel.leadId tem FK para Lead (ON DELETE CASCADE)"). O `integration-setup.ts` é `setupFiles` da suíte (`vitest.integration.config.ts`, linha 32), então seu `afterEach` roda `cleanDatabase()` **após cada `it` do arquivo**. Com 36c, após o primeiro teste o `DELETE FROM "Lead"` físico apaga o `Lead` do `beforeAll` e a cascata apaga `ids.approachA`/`ids.fewA`; os testes seguintes que fazem `expect(a.rowCount).toBe(1)` (linhas 99–107) passam a falhar. É exatamente o que o corpo do PR e a mensagem do commit `0bc6e68f` relatam (3 falhas no job SonarQube do `36c95b6a`: `rowCount 0` e FK `FlywheelApproachRecord_leadId_fkey`) — e o `0bc6e68f` reverte o `cleanDatabase` para o da main por esse motivo. **Achado OBRIGATÓRIO B-01.**

### d. `capability-engine.test.ts` — OK

- Um único reseed: o 2º `await runCapabilityEngineSeed()` foi removido (base tinha 2 chamadas no teste, linhas 92–93; 36c tem 1, linha 94); o `beforeAll` (linha 54) já rodou o seed uma vez. OK.
- Timeout do teste de idempotência: `180_000` (era `120_000`). Finito. OK.
- Contagem do comentário **conferida contra a main por leitura**: o seed (`scripts/seed-capability-engine.ts`, base) concede grants a partir de `agentCapabilities.normalized.json` (soma dos `capabilityCodes`) e `roleCapabilities.normalized.json` (entradas). Lidos na base `3ca0d2ec`: 394 entradas somando **2053** códigos de capability, e **116** entradas de role. 2053 + 116 = 2169 ≈ "~2170 grants: 2053 AgentCapabilityGrant + 116 RoleCapabilityGrant". OK. (Ressalva: o número de grants *aplicados* depende de não haver referências faltantes — agentes/cargos precisam existir após os seeds anteriores; a contagem do catálogo em si está correta.)

### e. `import-agent-catalog.test.ts` — OK

- Uma única reimportação: o `beforeAll` (linhas 20–24) roda `runAgentCatalogImport()` uma vez; o teste de idempotência roda mais uma vez (linha ~60) — era 2x dentro do teste. OK.
- Timeouts de 120000 nos dois testes (`}, 120000);` nas duas ocorrências, antes `90000`). OK.
- Comentários do #403 mantidos e adaptados (menção a "~379 upserts", 1 re-execução). O `beforeAll(..., 90_000)` é da main atual, preservado. OK.

### f. `vitest.integration.config.ts` — OK, com observação (O-05)

- `hookTimeout: 30000` → `120000`; `testTimeout` segue `30000`. O comentário fundamenta: seeds reais de ~379 agentes + capabilities medem ~35–70s sob carga, ou seja, o trabalho do hook é legítimo e o timeout continua finito — não mascara um hang indefinidamente, só eleva o teto de um hook que faz trabalho real. A alegação de medição ("reproduzido: hook timeout com a importação ainda progredindo") **não foi reproduzida** (execução bloqueada). Observação O-05: o teto maior também adia de 30s para 120s a detecção de um hook realmente travado; se os seeds ficarem mais rápidos, o valor deve ser revisto para baixo. Não bloqueia.

### g. `playwright.config.ts` — FALHA (B-02; resto OK)

- **Porta efêmera:** quando `PORT` é o default `'3000'` e não há `E2E_BASE_URL`, aloca porta via `listen(0)` (`allocateEphemeralPort`, linhas ~24–35) e exporta `process.env.PORT = PORT` antes do `globalSetup` — `tests/e2e/global-setup.ts` (base, linhas 20–22) lê `process.env.PORT ?? '3000'` no top-level, então enxerga a mesma porta. `PORT != '3000'` ou `E2E_BASE_URL` explícita continuam respeitados. A lógica em si está correta para o caso local.
- **`"type": "module"`:** confirmado — `package.json` (base), linha 5: `"type": "module"`. Top-level `await` no config é sintaticamente válido em ESM; a alegação de verificação em `playwright/lib/common requireOrImport` **não foi reproduzida** (execução bloqueada), mas nada no texto lido a contradiz.
- **FALHA — o comportamento no CI MUDA, ao contrário do alegado (B-02):** o `ci.yml` da base (job `build-and-test`, linha 95) define `PORT: 3000` no `env` do job (linhas 155 e 523) e **não define `E2E_BASE_URL` em lugar nenhum** (busca por `E2E_BASE_URL` no arquivo: zero ocorrências); `scripts/test/prepare-integration-env.js` também não define `PORT` nem `E2E_BASE_URL`; `test:e2e` é `npx dotenv-cli -e .env.test -- playwright test` (`package.json`, linha 77) e o `.env.test` gerado no CI carrega `PORT=$PORT` (= 3000). Logo, no CI, `EXPLICIT_PORT === '3000'` e `EXPLICIT_BASE_URL` é indefinido — o ramo efêmero **é** tomado no CI: o servidor passa a escutar numa porta efêmera, enquanto `BETTER_AUTH_URL: http://localhost:3000` e `ALLOWED_ORIGINS: http://localhost:3000` (env do job no `ci.yml`) permanecem em `:3000`. O servidor lê a porta de `env.PORT` (`server.ts`, linhas 71 e 119–120: `parseInt(env.PORT, 10)` + `app.listen(PORT, ...)`), e o `webServer.env` do Playwright entrega `PORT` efêmera ao processo filho (dotenv não sobrescreve variável já presente no ambiente). Resultado: origem do navegador (efêmera) ≠ `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` (`:3000`) — com `reuseExistingServer: !process.env.CI` (falso no CI) e o `csrfGuard` exigindo `Origin` válido (comentário no próprio config), há risco concreto de falha de auth/CORS nos E2E do CI. O autor **não executou** o E2E (declarado no corpo do PR) e o CI do SHA auditado não pôde ser obtido via conector (ver "Evidências"), então a quebra não está provada por execução — mas a premissa da missão ("o comportamento no CI não muda") está **refutada por leitura**. **Achado OBRIGATÓRIO B-02.**

### h. `backfill-contact-pii.test.ts` e `backfill-voice-transcript-pii.test.ts` — OK

- Só o timeout mudou em cada um: `30_000` → `60_000`, com comentário justificando (2 execuções de `node --import tsx` por teste, ~10–20s cada). Nenhuma outra linha alterada. OK.

### i. `base.agent.budget.test.ts` — OK, com ressalva (O-04)

O que o teste exercita após os mocks (arquivo completo lido em 36c): `BDRAgent.run()` com `assertAiBudgetNotExceeded` mockado para rejeitar uma vez; espera `result.error` com a mensagem e `buildModelWithFallback` **não** chamado.

- Os mocks são coerentes com o que o teste declara provar (bloqueio **antes** de montar modelo): `gateway.js`/`checkpointer.ts`/6 módulos de tools/`learning.agent.js` ficam depois do gate no fluxo, e `agentMemory.store` só entra no caminho de falha. O teste continua provando a fiação: rejeição do orçamento → erro retornado, sem montar modelo.
- **Mas os mocks escondem exatamente o comportamento que o nome do teste sugere:** a função real de orçamento (`assertAiBudgetNotExceeded`, `src/lib/ai/budget.ts`) **nunca é executada** — ela é o próprio mock que rejeita. O teste não prova que o orçamento real estoura, nem que `recordAgentFailure → saveAgentMemory` persistiria (o caminho cuja falha real com `DATABASE_URL` dummy causava o flake de ~25s agora é mockado: uma regressão na persistência da falha passaria silenciosamente). O comentário do arquivo afirma que a checagem real de orçamento via `getAiModel().invoke()` é coberta em `gateway.test.ts` — isso cobre outro caminho, não este. Ressalva O-04, não bloqueia: o teste virou teste de fiação; a cobertura da lógica real de orçamento neste caminho precisa existir em outro lugar (não verificado aqui).
- Detalhe: `getToolsForSwarmRole` mockado para `[]` significa que, se `BDRAgent` passar a precisar de tools antes do gate, o teste não detectará — o próprio comentário do arquivo reconhece a fragilidade ("Se o BDRAgent passar a importar outro módulo de tool, adicionar o mock correspondente aqui").

### j. Propriedade — OK, com ressalva (não reproduzido)

- O commit `36c95b6a` registra exceção autorizada pelo Marcelo em 10/12 para `playwright.config.ts`, `vitest.integration.config.ts` e `tests/**` — os 7 arquivos restantes do diff estão dentro de `tests/**`. A exceção cobre o diff, exceto o arquivo abaixo.
- `src/features/intelligence/agents/__tests__/base.agent.budget.test.ts` está fora de `tests/**` e **não há dono explícito para `src/features/intelligence/**` em `.agents/MATRIZ_PROPRIEDADE.md`** (base, 214 linhas; busca por `intelligence` só encontra `commercial-intelligence` → Agente 49; Squad 70 lista `src/lib/ai/agents/**` → 71 e `src/features/ai-copilot/**` → 74, nenhum cobre `src/features/intelligence/**`). O script `scripts/architecture/verify-file-ownership.ts` (base, 391 linhas) também **não tem regra** que case esse caminho (busca por `intelligence`/`features/` no script: zero ocorrências) — ou seja, o verificador é fail-open para caminhos não listados e de fato não acusaria nada. Isso é consistente com a alegação do autor ("o verificador de propriedade não acusou dono exclusivo"), mas **o `verify:ownership` não foi reproduzido** (execução bloqueada) e a ausência de dono na matriz é uma lacuna de governança, não uma autorização: fica a **DECISÃO HUMANA** de Marcelo formalizar o dono de `src/features/intelligence/**` ou aceitar o fail-open. Registrado como não reproduzido; não bloqueia este parecer além do bloqueio geral dos gates.
- `test:architecture` (que inclui `verify:ownership`) — **NÃO EXECUTADO** (motivo do bloqueio).

### k. Testes — TODOS NÃO EXECUTADO

- Unitário `base.agent.budget.test.ts` (alegação do autor: 1 passou, 1,42s; na main 2,52s) — **NÃO EXECUTADO, não reproduzido**.
- Unitários da área `src/features/intelligence/agents/` (alegação: 17 arquivos, 122 testes passando) — **NÃO EXECUTADO, não reproduzido**.
- Integração dos 4 arquivos de `tests/integration/` com Postgres 16 + pgvector (alegação: 4 arquivos, 51/51, 21,35s; na main 25,11s) — **NÃO EXECUTADO, não reproduzido**.
- Prova da trava com `MIGRATOR_DATABASE_URL` apontando para banco sem `_test` — **NÃO EXECUTADO, não reproduzido** (a trava foi analisada por leitura no item b).
- E2E do Playwright — **NÃO EXECUTADO pelo autor** (declarado no corpo do PR) e **NÃO EXECUTADO** pelo auditor.
- Motivo único: reprodução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo. Nenhum resultado de gate foi inventado.

## Roteiro comum

### (1) Escopo do diff

8 arquivos, +261/−65 no SHA auditado (contagens exatas apuradas por comparação dos textos lidos via API; o briefing original dizia +261/−65 e **confere**; o head atual mostra +212/−41 por causa do `0bc6e68f`). Só o que a missão pede: aplicação seletiva do #403 + trava `_test`. Nada fora do escopo. Nenhum arquivo de produção (`src/**` exceto o teste de orçamento) foi tocado; nenhum migration, seed ou workflow foi alterado.

### (2) Propriedade

Ver item j. `test:architecture` **NÃO EXECUTADO**.

### (3) P1–P4

- **P1 (mudança mínima e simples):** o diff é cirúrgico dentro dos 8 arquivos; ~40% das linhas adicionadas são comentários explicativos. Ressalva: o comentário de `integration-setup.ts` que afirma equivalência semântica com o loop antigo é falso (ver B-01).
- **P2 (código morto / imports órfãos):** nada encontrado — `net` (playwright), `stubTool`, `mockEnv`, `databaseNameOf`, `assertGlobalCleanupTarget`, `cleanupClientPromise`, `withRlsBypass` e `testOwnerDatabaseUrl` são todos usados. Nenhum import órfão.
- **P3 (logs de debug / TODO):** nenhum `console.log`, `TODO`, `FIXME` ou `debugger` no diff.
- **P4 (formatação/estilo):** `format:check` **NÃO EXECUTADO**; por leitura, o estilo segue o do arquivo (indentação, aspas simples, comentários no padrão do repo).

### (4) Tenancy, LGPD e segurança

- **Vazamento entre organizações:** a limpeza global roda na conexão owner com `BYPASSRLS` por desenho do harness de teste, guardada pela trava `_test` nos caminhos globais (item b). O caminho filtrado não tem a trava (O-02). Nenhum vazamento novo em código de produção — o diff não toca código de produção.
- **PII em claro:** os testes de backfill de PII só mudaram timeout; nenhuma PII nova é logada ou persistida pelo diff.
- **Segredo no diff:** nenhum — busca por `password|secret|token|AKIA|sk-` no diff: zero ocorrências (as credenciais de teste `ci_*_test_pass` que aparecem no arquivo já estavam na base, fora do diff).
- **Log expondo credencial ou URL de banco:** a mensagem de erro da **nova** trava expõe só o nome do banco (`dbName`), não a URL — correto. Ressalva pré-existente (O-03): o seatbelt do topo do mesmo arquivo (base, linhas ~28–32, fora do diff) interpola a `DATABASE_URL` **completa, com senha**, na mensagem de erro (`recebido "${databaseUrl || '(vazio)'}"`). Não foi introduzido por este PR, mas o PR toca o arquivo — recomenda-se redigir a URL na mensagem.
- **Erro que vira 500:** não aplicável — diff restrito a harness de testes e config; nenhum handler HTTP alterado.

### (5) Gates — TODOS NÃO EXECUTADO

`prisma generate`, `tsc --noEmit`, `lint`, `format:check`, `test:architecture` e todos os testes do escopo: **NÃO EXECUTADO**. Motivo: reprodução local bloqueada por check de risco de execução do sistema; aguarda autorização expressa do Marcelo. As alegações do autor ("tsc, lint, format:check, test:architecture ok; 17 arquivos / 122 testes; 51/51 integração") são registradas como **não reproduzidas**.

### (6) CI do SHA exato — NÃO OBTIDO VIA CONECTOR

- O conector GitHub disponível **não expõe check-runs**: `list-tools` não lista ferramenta de check-runs; `pull_request_read` com `get_checks` retorna erro ("not in Muse's reviewed read-only set"); `get_status` retorna `{"state":"pending","sha":"0bc6e68f...","total_count":0,"statuses":[]}` — referente ao head atual, sem nenhum status. `get_reviews` retorna `[]` (nenhuma revisão registrada). O único comentário do PR (`comments: 1`) não pôde ser lido (`list_comments` fora do conjunto read-only).
- A única evidência de CI do SHA `36c95b6a` é a **alegação no próprio corpo do PR** (3 falhas em `lgpd-consent-flywheel-rls.test.ts` no job SonarQube) — que é **corroborada por leitura independente** no item c/B-01 (cadeia completa: soft delete → DELETE físico → CASCADE → `rowCount 0`), mas o run de CI em si não foi inspecionado.
- Comparação com o CI da base `3ca0d2ec`: não foi possível (sem acesso a check-runs). **CI do SHA exato: NÃO EXECUTADO / não obtido**, com o motivo acima.

### (7) Regras do repositório

- Branch `agente/14-onda6-flaky-testes-v2`: formato `agente/NN-slug` OK.
- Commit `36c95b6a` sem segredo (ver item 4). Mensagem do commit descreve a missão e registra a exceção de propriedade; **contém uma imprecisão**: "a limpeza global (deleteMany sem where e cleanDatabase) aborta se o nome do banco da conexão owner não terminar em `_test`, antes de conectar" — no caminho `deleteOrganizationsAsOwner` a conexão acontece antes da trava (O-01).
- Descrição do PR: **não bate mais com o diff do SHA auditado**, porque foi editada para descrever o estado pós-`0bc6e68f` (ver aviso no topo). Para `36c95b6a`, a descrição original (v2 do #403 + trava) batia com o diff.
- PR ainda em **draft** (`draft: true`, `merged: false`, `mergeable_state: unstable`, `pull_request_read`).

## Evidências reproduzidas (auditor)

Leitura via API do GitHub (conector `/opt/hatch/bin/github`, `call-read-tool`):

1. `pull_request_read` `get` #737: draft, head `0bc6e68f`, base `main@3ca0d2ec`, +212/−41, 8 arquivos, 2 commits; corpo completo lido (inclui a correção do `0bc6e68f` e a alegação das 3 falhas no SonarQube do `36c95b6a`).
2. `pull_request_read` `get_diff` #737 (head atual) e #403: ambos com os mesmos 8 arquivos; #403: +228/−53, head `eba6d94d`, base `23b84f4295`, aberto, `mergeable_state: dirty`.
3. `list_commits` nos SHAs `36c95b6a` (mensagem completa, autor Claude, 2026-12-10T20:44:57Z) e `0bc6e68f` (mensagem completa descrevendo a reversão do `cleanDatabase` e as 3 falhas no SonarQube do `36c95b6a`, 2026-12-10T21:21:56Z).
4. `get_file_contents` nos SHAs `3ca0d2ec`, `36c95b6a`, `0bc6e68f`, `23b84f4295`, `eba6d94d` para os 8 arquivos + arquivos de apoio listados no topo; diffs reconstruídos por comparação de textos (totais: base→36c +261/−65; 36c→0bc só `integration-setup.ts`, 87 linhas de diff).
5. `AUDITABLE_MODELS` (`src/lib/prisma-interceptors.ts`, linhas 164–192), FKs `leadId` com `onDelete: Cascade/Restrict/SetNull` (`prisma/schema.prisma`, 23 ocorrências mapeadas por modelo), estrutura do `lgpd-consent-flywheel-rls.test.ts` (`beforeAll` cria `Lead` + linhas Flywheel; `afterEach` do setup roda `cleanDatabase`), `setupFiles` em `vitest.integration.config.ts` (linha 32).
6. Contagens do seed verificadas nos JSONs do catálogo na base (2053 + 116 = 2169 ≈ 2170).
7. `ci.yml` lido na base: `PORT: 3000` (linhas 155, 523), zero ocorrências de `E2E_BASE_URL`; `package.json`: `"type": "module"` (linha 5), `test:e2e` (linha 77); `server.ts`: `parseInt(env.PORT, 10)` + `app.listen(PORT, ...)` (linhas 71, 119–120).
8. `MATRIZ_PROPRIEDADE.md` e `verify-file-ownership.ts` lidos na base: nenhum dono/regra para `src/features/intelligence/**`.
9. CI: `get_status` → `pending`, 0 statuses, SHA do head; `get_reviews` → `[]`; check-runs indisponíveis no conector (ver item 6).

**NÃO EXECUTADO (o quê e por quê):** `git clone/checkout/diff/log`, `npm/npx install`, `tsc`, `vitest`, `lint`, `build`, `prisma generate`, `format:check`, `test:architecture`, testes unitários/integração/E2E, prova da trava com banco sem `_test`, e obtenção de check-runs do CI — tudo bloqueado pelo check de risco de execução do sistema; aguarda autorização expressa do Marcelo. Nenhum resultado de gate foi inventado. A única ferramenta de `get_commit` do conector não está no conjunto read-only revisado (retorna erro orientando `call-tool` com aprovação de escrita); usei `list_commits` como substituto de leitura para obter as mensagens dos commits.

## Achados e Pendências

### OBRIGATÓRIO

- **B-01 — `cleanDatabase` por DELETE físico quebra `lgpd-consent-flywheel-rls.test.ts` (integridade de dados / teste quebrado pelo diff).** `36c/tests/helpers/integration-setup.ts`, linhas 262–276: o `cleanDatabase` faz `DELETE FROM "Lead"` (e demais tabelas) físico na conexão owner, substituindo o `deleteMany` por tenant da main, que é soft delete para os 5 modelos auditáveis (`AUDITABLE_MODELS`, `src/lib/prisma-interceptors.ts`, linhas 164–192). A remoção física do `Lead` dispara `ON DELETE CASCADE` para `FlywheelApproachRecord`/`FlywheelFewShotExample` (`prisma/schema.prisma`, linhas 5938/5993) e outros 11 filhos em cascata, apagando dados que o `afterEach` do setup (`vitest.integration.config.ts`, linha 32) não deveria destruir entre testes do mesmo arquivo. O `beforeAll` de `tests/integration/lgpd-consent-flywheel-rls.test.ts` (linhas 70–79) cria o `Lead` e as linhas Flywheel uma só vez; após o primeiro `it`, o `afterEach` as apaga e os testes seguintes falham (`rowCount 0`). Corroborado pela admissão no corpo do PR e na mensagem do `0bc6e68f` (3 falhas no job SonarQube do `36c95b6a`). O comentário de 36c que afirma equivalência semântica com o loop antigo é falso e deve ser corrigido junto. **Correção conhecida:** o commit `0bc6e68f` já reverte o `cleanDatabase` para o da main — mas ele não é o SHA auditado e precisa de parecer próprio.
- **B-02 — Porta efêmera muda o comportamento no CI (premissa da missão refutada por leitura; E2E não executado).** `36c/playwright.config.ts`: com `PORT=3000` e sem `E2E_BASE_URL` — exatamente o que o `ci.yml` da base define (job `build-and-test`, `PORT: 3000`, nenhuma `E2E_BASE_URL`) — o ramo efêmero é tomado também no CI, enquanto `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` permanecem em `http://localhost:3000`. O servidor escuta na porta efêmera (`server.ts`, linhas 71/119–120) e a origem do navegador deixa de bater com a origem autorizada, com risco concreto de falha de auth/CSRF nos E2E do CI. O autor não executou o E2E e o CI do SHA não foi obtido via conector, então a quebra não está provada por execução — mas a exigência da missão ("o comportamento no CI não muda") está descumprida por leitura. Correção possível: tratar `CI=true` como override explícito (manter 3000 no CI) ou alinhar `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` à porta efêmera — decisão de implementação do autor, com E2E executado para provar.

### OPCIONAL

- **O-01 — Trava `_test` conecta antes de travar em `deleteOrganizationsAsOwner`.** `36c/tests/helpers/integration-setup.ts`, linhas 116–137: `new Client` + `connect()` (e `set_config` de bypass) acontecem antes de `assertGlobalCleanupTarget`. Sem mutação de dados antes da trava, mas contradiz a alegação "aborta antes de conectar". Mover a trava para antes do `new Client`.
- **O-02 — Caminho filtrado sem trava.** Mesmo arquivo: o caminho com lista de ids não chama `assertGlobalCleanupTarget`. Recomendado aplicar a trava também ali (ou registrar a decisão de não fazê-lo).
- **O-03 — Seatbelt do topo do arquivo expõe a `DATABASE_URL` completa (com senha) na mensagem de erro.** `tests/helpers/integration-setup.ts`, linhas ~28–32 (pré-existente na base, fora do diff). Redigir a URL/senha na mensagem.
- **O-04 — `base.agent.budget.test.ts` virou teste de fiação.** A função real de orçamento é mockada; o caminho de persistência da falha (`recordAgentFailure → saveAgentMemory`) não é mais exercitado. Garantir cobertura da lógica real de orçamento neste caminho em outro teste (não verificado aqui).
- **O-05 — `hookTimeout` de 120s adia a detecção de hook travado.** Revisar o valor para baixo se os seeds ficarem mais rápidos.
- **O-06 — Limpeza sem transação / `.catch` no `set_config`.** `deleteOrganizationsAsOwner` e `cleanDatabase` não envolvem os DELETEs numa transação: falha no meio deixa limpeza parcial. Pré-existente; considerar envolver, ao menos, o caminho global.
- **O-07 — `afterAll` propaga rejeição do `cleanupClientPromise`.** Se a trava abortar, o `await cleanupClientPromise` no `afterAll` (linhas ~364–367) lança um segundo erro além da falha original. Tratar a rejeição já conhecida.

### DECISÃO HUMANA (reservada ao Marcelo — não bloqueia tecnicamente, isolada aqui)

- **D-01 — Aceitar o `0bc6e68f` como novo alvo de auditoria?** O fix do B-01 já existe no head atual, mas este parecer não o cobre. Marcelo decide se despacha nova G4 para `0bc6e68f` (recomendado) ou se exige outra correção.
- **D-02 — Porta efêmera no CI:** manter 3000 fixo no CI ou aceitar porta efêmera com `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` alinhados (ver B-02).
- **D-03 — Dono de `src/features/intelligence/**`:** formalizar um dono na matriz de propriedade ou aceitar o fail-open atual do `verify:ownership` (ver item j).

### Pendências fora do escopo

- E2E do Playwright não executado pelo autor nem pelo auditor.
- CI do SHA `36c95b6a` não inspecionado (conector sem check-runs; só a alegação do corpo do PR, corroborada por leitura quanto às 3 falhas).
- `verify:ownership`, `tsc`, `lint`, `format:check`, `test:architecture` e todos os testes: não reproduzidos (bloqueio de execução).
- O único comentário do PR (`comments: 1`) não pôde ser lido via conector (fora do conjunto read-only).

## Decisão

**REPROVADO** (commit `36c95b6adb46fdd86e34ce26b472269e8471030e`)

O SHA auditado quebra um teste de integração por leitura comprovada (B-01: o `cleanDatabase` físico dispara CASCADE e apaga as linhas Flywheel do `beforeAll` de `lgpd-consent-flywheel-rls.test.ts`, conforme admitido pelo próprio autor e corrigido no commit seguinte) e muda o comportamento do E2E no CI ao contrário do alegado (B-02), com o gate E2E não executado. Além disso, nenhum gate de execução foi reproduzido nesta rodada por bloqueio real. Qualquer alteração depois deste SHA invalida o parecer. **Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).**
