# Parecer G4 — PR #737 — Onda 6, testes flaky e2e/integração (MEL-44/45), v2 — SHA f71a5787

- **Auditor (Agente 09):** Silas (executado por Muse)
- **Runtime da Auditoria:** Muse
- **Agente Avaliado (ID):** Agente 14 (Bia) — PR #737
- **Runtime do Avaliado:** Claude (Claude Duet)
- **Onda/Branch:** `agente/14-onda6-flaky-testes-v2` → `main`
- **Hash/Commit Auditado:** `f71a578702d6dc7c4c520670dabae05792da9e87` (base `main@3ca0d2eca30c2b52ce32493c0274e34afe7b414a`; escopo: `git diff 3ca0d2ec...f71a5787`, 8 arquivos, +218/−41)
Parecer: APROVADO

> **Segunda auditoria independente do mesmo SHA.** Esta rodada re-buscou todos os arquivos via API do GitHub e reproduziu exatamente os mesmos sha256 da rodada anterior (ver tabela abaixo), refez as comparações por programa (`cleanDatabase` idêntico, `RESTRICT_FK_TABLES` idêntico, contagens do seed, semântica da trava em 13 casos) e chegou às mesmas conclusões. Este parecer sucede o parecer do SHA `36c95b6a` (REPROVADO, B-01 e B-02): os dois achados obrigatórios estão corrigidos neste SHA e verificados abaixo por evidência própria de leitura.
>
> **Caveat de método (ler antes de decidir):** esta é uma auditoria **por leitura via API do GitHub**. Nenhum gate de execução foi reproduzido pelo auditor (ver "Evidências reproduzidas (auditor)" — bloqueio real documentado: clone público feito, mas o uso do conteúdo clonado foi barrado por check de risco de execução do sistema; não há Postgres/Redis/Docker neste ambiente). O CI do SHA exato **não foi obtido** (o conector não expõe check-runs; ver item 6). As alegações de gates do autor (`tsc`, `lint`, `format:check`, `test:architecture`, 67/67, 117/123) são registradas como **não reproduzidas**, não como fatos.
>
> **Limiar aplicado (decisão humana já tomada):** em 2026-12-10 (~21:46) o Marcelo decidiu a D-02 — aceitou o APROVADO do #737 por leitura. Este parecer aplica esse limiar já decidido pelo Marcelo para este PR; não o re-decide. A divergência de limiar registrada na rodada anterior (#738 BLOQUEADO e #737 APROVADO sob o mesmo bloqueio de execução, sem harmonização) **permanece sem harmonização** — este parecer não a resolve; apenas registra que, para o #737, o humano já fixou o limiar. A aprovação abaixo cobre o diff lido; **não autoriza merge** — merge exige ordem expressa do Marcelo.

## Arquivos auditados (sha256, 16 primeiros hex)

Método: conteúdo lido via API do GitHub (`get_file_contents`, `ref=f71a5787...`); sha256 calculado sobre o texto lido. Arquivos da base lidos com `ref=3ca0d2ec...`; diffs reconstruídos por comparação dos textos. Contagem autoritativa do GitHub (`get_diff` do PR): **+218/−41, 8 arquivos** — confere com o briefing e com o `pull_request_read` (`additions: 218, deletions: 41`). A minha reconstrução local contou +220/−43; a diferença (2 linhas para cada lado) vem da normalização CRLF→LF na entrega de texto do conector (o `get_diff` mostra finais `\r\n`, ex. `playwright.config.ts`) — vale a contagem do GitHub.

| Arquivo | sha256[:16] em `f71a5787` | Diff base→f71 (reconstrução) |
|---|---|---|
| `playwright.config.ts` | `40931ce9feaf6aad` | +51/−2 |
| `src/features/intelligence/agents/__tests__/base.agent.budget.test.ts` | `8ac416cd909a0324` | +53/−0 |
| `tests/helpers/integration-setup.ts` | `bf32d1083d6e5713` | +92/−28 |
| `tests/integration/capability-engine.test.ts` | `562d95d9da15ab3f` | +5/−4 |
| `tests/integration/import-agent-catalog.test.ts` | `20200c461e105f3e` | +10/−6 |
| `tests/integration/backfill-contact-pii.test.ts` | `21580d7ebaf12300` | +1/−1 |
| `tests/integration/backfill-voice-transcript-pii.test.ts` | `78ba1c060ef33322` | +1/−1 |
| `vitest.integration.config.ts` | `2a1b76cf44d70ba7` | +7/−1 |
| **Total (GitHub)** | | **+218/−41** |

Outros arquivos lidos na base `3ca0d2ec` para fundamentar o parecer: `.github/workflows/ci.yml` (`PORT: 3000` em 2 ocorrências, zero `E2E_BASE_URL`, `PORT: 3024` só no smoke test do job `build`), `server.ts` (`parseInt(env.PORT, 10)` + `app.listen(PORT, ...)`), `package.json` (`"type": "module"`; `test:e2e`), `tests/e2e/global-setup.ts` (`process.env.PORT ?? '3000'`), `scripts/test/prepare-integration-env.js` (zero ocorrências de `PORT`/`E2E_BASE_URL`), `.agents/MATRIZ_PROPRIEDADE.md`, `src/features/job-roles/catalog/agentCapabilities.normalized.json` (394 agentes, soma 2053 códigos) e `roleCapabilities.normalized.json` (116 entradas, `summary.total: 116`), `src/lib/prisma-interceptors.ts` (`AUDITABLE_MODELS` inclui Company, Contact, Lead, Activity, TimelineEvent), `prisma/schema.prisma` (`Activity.leadId` Restrict linha 760, `Activity.organizationId` Restrict, `TimelineEvent.leadId` Restrict linha 794). Arquivos do #403 lidos nos SHAs `23b84f4295c10267893f121ab4aa95fef33902bf` (base de merge) e `eba6d94d061a106f2d49cf0854fd7f59471a6ac8` (head; PR #403 segue aberto, não-draft, head `eba6d94d`, +228/−53, 8 arquivos). Cadeia de commits do branch confirmada via `list_commits`: `36c95b6a` (2026-12-10T20:44:57Z) → `0bc6e68f` (2026-12-10T21:21:56Z) → `f71a5787` (2026-12-10T21:47:21Z, head atual verificado no `pull_request_read`: `head.sha = f71a5787...`, `draft: true`, `open`, `mergeable_state: clean`, 3 commits).

## Verificações de Gate

- [x] P1-P4: mudança mínima e simples; sem código morto, imports órfãos, logs de debug ou TODO; formatação segue o padrão do repo por leitura (ver itens 1 e 3)
- [x] Propriedade: exceção registrada no commit `36c95b6a` cobre 7 dos 8 arquivos; 8º arquivo sem dono na matriz (ver item 2 e item j; `verify:ownership` **não reproduzido** — execução bloqueada)
- [x] Segurança/LGPD/Tenancy: trava `_test` verificada caso a caso; sem segredo novo no diff; sem PII nova (ver item 4)
- [ ] Evidências: gates de execução reproduzidos pelo auditor: **nenhum** (ver "Evidências reproduzidas (auditor)")

## Itens específicos do PR

### a. Fidelidade ao #403 — OK

- Comparado o diff `23b84f4295..eba6d94d` (PR #403, mesmos 8 arquivos) com o diff `3ca0d2ec...f71a5787` (+218/−41). Nada do #403 fora destes 8 arquivos entrou.
- **Idênticos entre #403-head e f71 (byte a byte):** `base.agent.budget.test.ts`, `backfill-contact-pii.test.ts`, `backfill-voice-transcript-pii.test.ts`, `vitest.integration.config.ts` (sha256 conferidos: `8ac416cd909a0324`, `21580d7ebaf12300`, `78ba1c060ef33322`, `2a1b76cf44d70ba7` nos dois lados).
- `playwright.config.ts` (403head→f71: +14/−8): difere do #403 em 3 pontos, todos documentados — (1) a guarda `!process.env.CI` de `USE_EPHEMERAL_PORT` (correção B-02, commit `f71a5787`); (2) o spread condicional `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` no `webServer.env` (só quando efêmera); (3) `timeout` do `webServer` 60_000 no #403 → 180_000 em f71, que é o valor que **a main atual já tem** — correto manter o da main.
- `capability-engine.test.ts` (403head→f71: +5/−6): difere do #403 em 3 pontos — `beforeAll(..., 120_000)` (existe na main atual, não existia na base do #403), comentário de contagem atualizado (~1000: 927+113 no #403 → ~2170: 2053+116 em f71, valores da main — verificados no item d) e normalização `180000` → `180_000`. Correto.
- `import-agent-catalog.test.ts` (403head→f71: +1/−1): única diferença é o `beforeAll(..., 90_000)`, que existe na main atual e não existia na base do #403. Correto.
- `tests/helpers/integration-setup.ts` (403head→f71: +103/−83): f71 = #403 **+** evolução da main **+** trava `_test` **+** reversão do `cleanDatabase` para a main (item b2). Detalhes: trava `databaseNameOf`/`assertGlobalCleanupTarget` adicionada; preservação de `compliance-baseline-org` (filtro `!= 'compliance-baseline-org'` no caminho global e `filter` no filtrado — ausente no #403); `RESTRICT_FK_TABLES` com 8 tabelas a mais vindas da main (`AccountSignal`, `DecisionMaker`, `IntelligenceEvidence`, `AccountRecommendation`, `AccountScore`, `EconomicRelationship`, `AccountIntelligenceSnapshot`, `CadenceRun`); `.catch(() => {})` removidos no caminho filtrado; `TimelineEvent`/`Activity`/`user` adicionados ao caminho filtrado; `getCleanupClient`/`CLEANUP_TABLES`/DELETEs físicos removidos; fechamento do `cleanupClientPromise` no `afterAll` removido (moot — não existe mais o cliente); comentário falso da versão `36c95b6a` ("limpeza global semanticamente idêntica") removido junto com o `cleanDatabase` físico.

### b. Trava `_test` em `tests/helpers/integration-setup.ts` — OK, com 2 observações herdadas (O-01, O-02)

Funções lidas em `f71/tests/helpers/integration-setup.ts` (idênticas às de `36c95b6a`):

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

Verificação caso a caso — por leitura do código **e** por teste independente da semântica da regra (reimplementação própria do extrator + regex, 13 casos; não é execução de código do repositório):

- **Termina em `_test`, maiúsculas/minúsculas:** `/_test$/i` aceita `prospectordb_test`, `prospectordb_TEST`. OK.
- **Query string:** `pathname` exclui `?schema=public` — extrai `prospectordb_test`. OK.
- **Porta:** porta não entra no `pathname`. OK.
- **Senha codificada:** senha fica em `userinfo`, não no `pathname`; `%5F` decodificado (`prospector%5Ftest` → `prospector_test`). OK.
- **URL sem nome de banco:** `pathname` `/` → `''` → aborta. OK.
- **URL inválida:** `new URL` lança → `catch` retorna `''` → aborta. OK. (`decodeURIComponent` com `%` malformado também lança e cai no mesmo `catch` — direção segura.)
- **Falso positivo evitado:** `/_test$/` exige o `_` — `contest`/`latest` não passam. OK.
- **Falso negativo seguro:** nome com barra final (`/db_test/`) e `%2F` final não casam e abortam — seguro, só conservador.
- **Chamada no caminho global:** `assertGlobalCleanupTarget(url, 'Limpeza global de Organization')` é chamada no ramo `isGlobalCleanup` de `deleteOrganizationsAsOwner`, **antes de qualquer DELETE** (antes da consulta de `consentOrgs` e de todos os `DELETE FROM`). Contagem no arquivo: 2 ocorrências do nome — 1 definição + 1 único call-site. OK.
- **Sem bypass por variável de ambiente:** a função não lê `process.env`; `testOwnerDatabaseUrl` só escolhe *qual* URL usar (`MIGRATOR_DATABASE_URL` / `DIRECT_URL` / derivação da `DATABASE_URL`) e a trava sempre incide sobre a URL resultante. Não há flag que pule a trava. OK.
- **Observação herdada (O-01):** a trava **não** é "antes de conectar" em `deleteOrganizationsAsOwner`: `new Client` + `await client.connect()` e o `set_config('app.bypass_rls', ...)` acontecem antes da trava. Não há mutação de dados antes da trava (só conexão e `set_config` de sessão), então não há risco de dado — mas a afirmação do corpo do PR ("aborta antes de conectar") e da mensagem do commit `36c95b6a` continua **falsa para este caminho**. Mover a trava para antes do `new Client` alinha código e alegação.
- **Caminho filtrado sem trava (O-02, aceitável com ressalva):** o caminho com lista de ids não chama `assertGlobalCleanupTarget` — deleta por ids explícitos na conexão owner, qualquer que seja o banco da URL owner. **Aceitável como está** porque o escopo é uma lista explícita de ids criados pelos próprios testes (e `compliance-baseline-org` é filtrada), de modo que o blast radius fica limitado aos ids listados; o risco residual (URL owner mal configurada apontando para produção + um id que também exista lá) é estreito e exigiria coincidência de id. Endurecimento barato e recomendado: chamar a trava também no caminho filtrado (ou registrar a decisão de não fazê-lo).

### b2. Correção do commit 0bc6e68f — OK (B-01 corrigido e verificado)

- **`cleanDatabase` idêntico ao da main:** comparação direta, função por função, entre `base/tests/helpers/integration-setup.ts` e `f71/tests/helpers/integration-setup.ts` — **IDENTICAL** (mesmo laço por tenant com `withRlsBypass` + `requestContext.run({ tenantId })`, mesmos 7 `deleteMany` na mesma ordem: `timelineEvent`, `activity`, `note`, `publicLeadConsent`, `lead`, `contact`, `company`; 719 caracteres nos dois lados). Não há mais `getCleanupClient`, `CLEANUP_TABLES` nem `DELETE FROM "Lead"` físico no arquivo (busca: 0 ocorrências). **B-01 corrigido.**
- **Trava só no caminho global de `organization.deleteMany`:** o único call-site de `assertGlobalCleanupTarget` é o ramo global de `deleteOrganizationsAsOwner`, alcançado pelo `deleteMany` sem `where` do `afterAll` (via fallback owner quando o app recebe 42501). O `cleanDatabase` (Prisma por tenant) não passa pela trava — correto, porque ele não usa a conexão owner.
- **`AUDITABLE_MODELS` confirmado na base:** `src/lib/prisma-interceptors.ts` lista `Company`, `Contact`, `Lead`, `Activity` e `TimelineEvent` (este último com nota ONDA3-10-DATA-INTERCEPTORS) — a premissa da correção está correta.
- **Perder o ganho de desempenho do #403 nessa limpeza é aceitável:** sim. O ganho perdido era o `cleanDatabase` por DELETE físico (~7 queries globais em vez de 7 `deleteMany` por tenant no `afterEach`); mantê-lo quebraria a semântica de soft delete dos 5 modelos auditáveis e destruiria por CASCADE os dados do `beforeAll` de `lgpd-consent-flywheel-rls.test.ts` — exatamente o B-01. O ganho que fica é o do caminho global de `organization.deleteMany` (o caso quente do `afterAll`, ~30 queries globais em vez de ~30 por org), que não toca os modelos auditáveis. O `hookTimeout` de 120 s cobre o custo do `cleanDatabase` por tenant. Troca correta: correção antes de desempenho.

### c. Limpeza em `integration-setup.ts` — OK

- **Baseline preservada nos dois caminhos:** global — `WHERE "organizationId" != 'compliance-baseline-org'` nas consultas de consentimento e em todos os DELETEs globais (`RESTRICT_FK_TABLES`, `TimelineEvent`, `Activity`, `"user"`, `Organization`); filtrado — `targetIds.filter((id) => id !== 'compliance-baseline-org')`. OK.
- **Ordem dos DELETE respeita as FKs:** global — `RESTRICT_FK_TABLES` (filhos) → `TimelineEvent` (via `leadId`) → `Activity` → `"user"` → `Organization` por último; filtrado — mesma ordem por org. `Activity.leadId`/`TimelineEvent.leadId` são `ON DELETE RESTRICT` (verificado nesta rodada em `prisma/schema.prisma` da base, linhas 760 e 794; `Activity.organizationId` também Restrict) e são apagados antes de `Lead`/`Organization`. OK.
- **`.catch` engolindo erro:** removido no caminho filtrado para os DELETEs de `ConsentAuditRecord`/`ConsentAuditChainHead`, `RESTRICT_FK_TABLES` e `"user"` (o #403 ainda tinha `.catch(() => {})` neles; a main já não tinha). Permanece um único `.catch(() => {})` no arquivo, no `set_config('app.bypass_rls', ...)` — pré-existente na main, só configuração de sessão, não apaga erro de DELETE. OK (ver O-06).
- **Nenhuma tabela de fora:** a lista `RESTRICT_FK_TABLES` é **idêntica** entre base e f71 (29 tabelas, conferido por extração programática das duas versões). O `cleanDatabase` de f71 toca as mesmas 7 tabelas do da main (item b2). OK.
- Detalhe verificado no diff base→f71: o `if (targetIds.length === 0) return { count: 0 };` da main foi removido porque o caminho global agora trata o caso vazio; no caminho filtrado, se o filtro de baseline esvaziar a lista, o `DELETE ... WHERE id = ANY($1::text[])` com lista vazia apaga 0 linhas e retorna `count: 0`. OK.

### d. `capability-engine.test.ts` — OK

- Um único reseed: 2 chamadas não-import de `runCapabilityEngineSeed` no arquivo — `beforeAll` (linha 54, timeout `120_000` herdado da main) e o teste de idempotência (linha 94, timeout `180_000`). A base tinha 2 chamadas no teste; f71 tem 1. OK.
- Timeout do teste de idempotência: `180_000` (era `120_000`). Finito. OK.
- Contagem do comentário **conferida contra a main por leitura**: `agentCapabilities.normalized.json` (base) tem 394 entradas somando **2053** códigos de capability (`summary.totalAgentsWithCapabilityGrants: 394`); `roleCapabilities.normalized.json` (base) tem **116** entradas (`summary.total: 116`). 2053 + 116 = 2169 ≈ "~2170 grants: 2053 AgentCapabilityGrant + 116 RoleCapabilityGrant". OK. (Ressalva herdada: o número de grants *aplicados* depende de não haver referências faltantes — agentes/cargos precisam existir após os seeds anteriores; a contagem do catálogo em si está correta.)

### e. `import-agent-catalog.test.ts` — OK

- Uma única reimportação por teste: 3 chamadas não-import de `runAgentCatalogImport` — `beforeAll` (linha 22, timeout `90_000` da main) + 1 reimportação no teste de idempotência (linha 55, `}, 120000);`) + 1 reimportação no teste de UserRole (linha 197, `}, 120000);`). OK.
- Timeouts de 120000 nos dois testes que reimportam (2 ocorrências de `120000`). OK.
- Comentários do #403 mantidos e adaptados (menção a "~379 upserts", 1 re-execução). O `beforeAll(..., 90_000)` é da main atual, preservado. OK.

### f. `vitest.integration.config.ts` — OK, com observação (O-05)

- `hookTimeout: 30000` → `120000`; `testTimeout` segue `30000`. Arquivo **idêntico** ao #403-head. O comentário fundamenta: seeds reais de ~379 agentes + capabilities medem ~35–70s sob carga — trabalho legítimo do hook, timeout continua finito, não mascara um hang indefinidamente. A alegação de medição ("reproduzido: hook timeout com a importação ainda progredindo") **não foi reproduzida** (execução bloqueada). Observação O-05: o teto maior também adia de 30s para 120s a detecção de um hook realmente travado; se os seeds ficarem mais rápidos, o valor deve ser revisto para baixo. Não bloqueia.

### g. `playwright.config.ts` — OK (B-02 corrigido e verificado)

Arquivo lido integralmente em f71. A correção do commit `f71a5787`:

```ts
const USE_EPHEMERAL_PORT =
  !process.env.CI && !EXPLICIT_BASE_URL && (!EXPLICIT_PORT || EXPLICIT_PORT === '3000');
```

- **No CI, a porta efêmera é inalcançável:** o GitHub Actions define `CI=true` em todo job; `!process.env.CI` é falso → `USE_EPHEMERAL_PORT` falso → `PORT = EXPLICIT_PORT || '3000'` = `'3000'` (o `ci.yml` do job `build-and-test` define `PORT: 3000`; zero ocorrências de `E2E_BASE_URL` no arquivo inteiro) → `BASE_URL = http://localhost:3000`. O spread condicional no `webServer.env` (`...(USE_EPHEMERAL_PORT ? { BETTER_AUTH_URL: BASE_URL, ALLOWED_ORIGINS: BASE_URL } : {})`) é vazio no CI — o env do job (`BETTER_AUTH_URL`/`ALLOWED_ORIGINS` em `:3000`) fica intacto, como na main. O servidor lê a porta de `env.PORT` (`server.ts`: `parseInt(env.PORT, 10)` + `app.listen(PORT, ...)`). **B-02 corrigido.**
- **O outro job com Playwright também está coberto:** o job `visual-baselines` também define `PORT: 3000` e roda sob `CI=true` — mesmo raciocínio. O `PORT: 3024` do `ci.yml` é um step de smoke test do job `build` (não E2E); ainda assim, com `PORT=3024` explícito e diferente de `'3000'`, `USE_EPHEMERAL_PORT` também seria falso.
- **Fora do CI, com porta efêmera:** `webServer.env` recebe `BETTER_AUTH_URL` e `ALLOWED_ORIGINS` na mesma origem do `baseURL` — e os três valores (`PORT`, `BETTER_AUTH_URL`, `ALLOWED_ORIGINS`) estão todos explícitos no `webServer.env`, então o servidor filho os recebe mesmo sem depender de merge de `process.env`. **A correção do B-02 não depende da premissa do dotenv-cli:** no CI não há override para o dotenv sobrescrever ou não.
- **`process.env.PORT` exportado para o global-setup:** `process.env.PORT = PORT` antes da definição de `BASE_URL`; `tests/e2e/global-setup.ts` (base) lê `process.env.PORT ?? '3000'` no top-level — enxerga a mesma porta. OK.
- **Top-level `await` com `"type": "module"`:** `package.json` (base): `"type": "module"` — o config é carregado via `import()` ESM e o top-level `await` é válido. A alegação do autor ("conferido carregando o config: com `CI=1 PORT=3000` sai baseURL `http://localhost:3000`") **não foi reproduzida** (execução bloqueada), mas cada premissa dela foi verificada por leitura acima — e a conclusão segue das premissas.
- **Premissa não reproduzida (local apenas):** que o `dotenv-cli` não sobrescreve o que já vem no env — relevante só para o benefício local da porta efêmera (servidor filho receber `PORT` efêmera + auth alinhada), não para a segurança do CI. Registrada como premissa P-01 nas pendências.
- `assertE2eTestDatabase` (trava `_test` do E2E) já existe na main — não foi introduzida por este PR; fora do diff.

### h. `backfill-contact-pii.test.ts` e `backfill-voice-transcript-pii.test.ts` — OK

- Só o timeout mudou em cada um: `30_000` → `60_000`, com comentário justificando (2 execuções de `node --import tsx` por teste, ~10–20s cada). Nenhuma outra linha alterada (diff base→f71: exatamente 1 linha em cada; arquivos idênticos ao #403-head). OK.

### i. `base.agent.budget.test.ts` — OK, com ressalva herdada (O-04)

Arquivo **idêntico** ao da versão `36c95b6a` (sha256 `8ac416cd909a0324` reproduzido) e ao #403-head. Lido integralmente: os mocks (`agentMemory.store`, `gateway.js`, `checkpointer.ts`, 6 módulos de tools, `learning.agent.js`, além de `env`, `budget.js` e `fallback.util.js` — 14 ocorrências de `vi.mock`) são coerentes com o que o teste declara provar (bloqueio **antes** de montar modelo: `buildSpy` não chamado), mas a função real de orçamento (`assertAiBudgetNotExceeded`) é mockada e o caminho de persistência da falha (`recordAgentFailure → saveAgentMemory`) não é mais exercitado — o teste virou teste de fiação. Ressalva O-04, não bloqueia: o que ele afirma provar (ordem do gate) é de fato provado; o que ele não prova (a lógica real de orçamento) cabe a outro teste.

### j. Propriedade — OK, com ressalva (não reproduzido)

- O commit `36c95b6a` registra exceção autorizada pelo Marcelo em 10/12 para `playwright.config.ts`, `vitest.integration.config.ts` e `tests/**` — cobre 7 dos 8 arquivos do diff. O commit `0bc6e68f` referencia a mesma exceção ("a mesma do commit anterior"). O commit `f71a5787` **não reafirma** a exceção na sua mensagem (só descreve a correção B-02) — mas ele só toca `playwright.config.ts`, arquivo já coberto pela exceção registrada em `36c95b6a`, que também tocou esse arquivo. Cobertura intacta no histórico do branch (ver N-01).
- `src/features/intelligence/agents/__tests__/base.agent.budget.test.ts` está fora de `tests/**` e **não há dono explícito para `src/features/intelligence/**` em `.agents/MATRIZ_PROPRIEDADE.md`** (base; a única ocorrência de `intelligence` é `src/features/commercial-intelligence/**` → Agente 49). O verificador é fail-open para caminhos não listados — consistente com a alegação do autor ("o verificador de propriedade não acusou dono exclusivo"), mas **o `verify:ownership` não foi reproduzido** (execução bloqueada) e a ausência de dono na matriz é uma lacuna de governança, não uma autorização: fica a **DECISÃO HUMANA** D-03 do Marcelo formalizar o dono de `src/features/intelligence/**` ou aceitar o fail-open. Registrado como não reproduzido; não bloqueia este parecer além do bloqueio geral dos gates.
- `test:architecture` (que inclui `verify:ownership`) — **NÃO EXECUTADO** (motivo do bloqueio).

### k. Testes — TODOS NÃO EXECUTADO

- Unitário `base.agent.budget.test.ts` (alegação do autor: 1 passou, 1,42s; na main 2,52s) — **NÃO EXECUTADO, não reproduzido**.
- Unitários da área `src/features/intelligence/agents/` (alegação: 17 arquivos, 122 testes passando) — **NÃO EXECUTADO, não reproduzido**.
- Integração dos 5 arquivos (`capability-engine`, `import-agent-catalog`, `backfill-*`, `lgpd-consent-flywheel-rls`) com Postgres 16 + pgvector (alegação no `0bc6e68f`: 5 arquivos, 67/67) — **NÃO EXECUTADO, não reproduzido**.
- Suíte de integração inteira (alegação: 117/123 arquivos; os 6 que falham — `ai-org-budget`, `cadenceRun.worker`, `enrichmentCascade.worker`, `followUp.worker`, `threecx-persistence`, `voice-hub-connection-persistence`; 21 testes — falham igual na main no mesmo ambiente sem Redis e sem DNS externo) — **NÃO EXECUTADO, não reproduzido**.
- Job SonarQube do CI no SHA `f71a5787` (suíte inteira com Redis) — **NÃO OBTIDO** (conector sem acesso a check-runs; ver item 6).
- Prova da trava com `MIGRATOR_DATABASE_URL` apontando para banco sem `_test` — **NÃO EXECUTADO, não reproduzido** (a trava foi analisada por leitura no item b + teste independente da semântica da regra, 13 casos).
- E2E do Playwright — **NÃO EXECUTADO pelo autor** (declarado no corpo do PR) e **NÃO EXECUTADO** pelo auditor.
- Motivo único: reprodução local bloqueada por check de risco de execução do sistema + ausência de Postgres/Redis/Docker neste ambiente (ver "Evidências"). Nenhum resultado de gate foi inventado.

## Roteiro comum

### (1) Escopo do diff

8 arquivos, +218/−41 no SHA auditado (contagem autoritativa do GitHub via `get_diff`; o briefing dizia +218/−41 e **confere**). Só o que a missão pede: aplicação seletiva do #403 + trava `_test` + correções B-01 (0bc6e68f) e B-02 (f71a5787). Nada fora do escopo. Nenhum arquivo de produção (`src/**` exceto o teste de orçamento) foi tocado; nenhum migration, seed ou workflow foi alterado.

### (2) Propriedade

Ver item j. `test:architecture` **NÃO EXECUTADO**.

### (3) P1–P4

- **P1 (mudança mínima e simples):** o diff é cirúrgico dentro dos 8 arquivos; ~40% das linhas adicionadas são comentários explicativos. O comentário falso da versão `36c95b6a` ("limpeza global semanticamente idêntica") foi removido junto com o `cleanDatabase` físico — em f71 o comentário descreve corretamente a reversão.
- **P2 (código morto / imports órfãos):** nada encontrado — `net` (playwright), `stubTool`, `databaseNameOf`, `assertGlobalCleanupTarget`, `withRlsBypass` e `testOwnerDatabaseUrl` são todos usados. Nenhum import órfão. Nenhum `TODO`, `FIXME`, `console.log` ou `debugger` nas 220 linhas adicionadas (busca programática no diff reconstruído).
- **P3 (logs de debug / TODO):** nenhum (ver acima).
- **P4 (formatação/estilo):** `format:check` **NÃO EXECUTADO**; por leitura, o estilo segue o do arquivo (indentação, aspas simples, comentários no padrão do repo).

### (4) Tenancy, LGPD e segurança

- **Vazamento entre organizações:** a limpeza global roda na conexão owner com `BYPASSRLS` por desenho do harness de teste, guardada pela trava `_test` no caminho global (item b). O caminho filtrado não tem a trava (O-02, aceitável com ressalva). Nenhum vazamento novo em código de produção — o diff não toca código de produção.
- **PII em claro:** os testes de backfill de PII só mudaram timeout; nenhuma PII nova é logada ou persistida pelo diff.
- **Segredo no diff:** nenhum — busca por padrões de segredo nas 220 linhas adicionadas: zero ocorrências (as credenciais de teste `ci_*_test_pass` que aparecem no arquivo já estavam na base, fora do diff).
- **Log expondo credencial ou URL de banco:** a mensagem de erro da **nova** trava expõe só o nome do banco (`dbName`), não a URL — correto. Ressalva pré-existente (O-03): o seatbelt do topo do mesmo arquivo (base, fora do diff) interpola a `DATABASE_URL` **completa, com senha**, na mensagem de erro; o mesmo padrão existe na `assertE2eTestDatabase` pré-existente de `playwright.config.ts`. Não foi introduzido por este PR, mas o PR toca o arquivo — recomenda-se redigir a URL na mensagem.
- **Erro que vira 500:** não aplicável — diff restrito a harness de testes e config; nenhum handler HTTP alterado.

### (5) Gates — TODOS NÃO EXECUTADO

`prisma generate`, `tsc --noEmit`, `lint`, `format:check`, `test:architecture` e todos os testes do escopo: **NÃO EXECUTADO**. Motivo: reprodução local bloqueada (ver "Evidências"). As alegações do autor ("tsc 0, lint 0, format:check ok, test:architecture ok; 17 arquivos / 122 testes; 67/67 integração; 117/123 suíte") são registradas como **não reproduzidas**.

### (6) CI do SHA exato — NÃO OBTIDO VIA CONECTOR

- O conector GitHub disponível **não expõe check-runs**: `pull_request_read` com `get_checks` retorna erro ("not in Muse's reviewed read-only set"); `issue_read` com `list_comments` retorna o mesmo erro. `get_reviews` retorna `[]` (nenhuma revisão registrada). Os 3 comentários do PR (`comments: 3`) não puderam ser lidos (fora do conjunto read-only). A única evidência de CI do SHA `f71a5787` é a **alegação no próprio corpo do PR** ("Checagens: tsc 0, lint 0, format:check ok, test:architecture ok") — **não reproduzida**.
- Comparação com o CI da base `3ca0d2ec`: não foi possível (sem acesso a check-runs). **CI do SHA exato: NÃO EXECUTADO / não obtido**, com o motivo acima. O `mergeable_state` do PR é `clean` (leitura via API em 2026-12-11).

### (7) Regras do repositório

- Branch `agente/14-onda6-flaky-testes-v2`: formato `agente/NN-slug` OK.
- Commits sem segredo (ver item 4). Mensagem do `36c95b6a` registra a exceção de propriedade e descreve a missão; **contém uma imprecisão** que persiste como alegação: "a limpeza global aborta se o nome do banco da conexão owner não terminar em `_test`, antes de conectar" — no caminho `deleteOrganizationsAsOwner` a conexão acontece antes da trava (O-01). Mensagem do `0bc6e68f` descreve corretamente a reversão do `cleanDatabase` e as 3 falhas no SonarQube do `36c95b6a`. Mensagem do `f71a5787` descreve corretamente a correção B-02.
- Descrição do PR: **bate com o diff do SHA auditado** — inclui a seção "Atualização (f71a5787): B-02 do parecer" e descreve o estado pós-`0bc6e68f` e pós-`f71a5787`, com a ressalva da alegação "aborta antes de conectar" (O-01).
- PR ainda em **draft** (`draft: true`, `merged: false`, `mergeable_state: clean`, `pull_request_read`).

## Evidências reproduzidas (auditor)

Leitura via API do GitHub (conector `/opt/hatch/bin/github`, `call-read-tool`):

1. `pull_request_read` `get` #737: draft, head `f71a578702d6dc7c4c520670dabae05792da9e87`, base `main@3ca0d2ec`, +218/−41, 8 arquivos, 3 commits, `mergeable_state: clean`; corpo completo lido (inclui a atualização B-02 do `f71a5787` e as alegações de gates locais).
2. `pull_request_read` `get_diff` #737: contagem autoritativa +218/−41, 8 arquivos (contada por programa a partir do texto do diff).
3. `pull_request_read` `get` #403: aberto, não-draft, head `eba6d94d`, base `23b84f42`, +228/−53, 8 arquivos — confirma que o #403 segue aberto e que nada dele fora dos 8 arquivos entrou.
4. `list_commits` no branch `agente/14-onda6-flaky-testes-v2`: mensagens completas de `f71a5787` (2026-12-10T21:47:21Z), `0bc6e68f` (2026-12-10T21:21:56Z) e `36c95b6a` (2026-12-10T20:44:57Z), autor Claude; cadeia confirmada.
5. `get_file_contents` nos SHAs `3ca0d2ec`, `f71a5787`, `23b84f4295`, `eba6d94d` para os 8 arquivos + arquivos de apoio; diffs reconstruídos por comparação de textos (base→f71; #403-head→f71; 403base→403head). `cleanDatabase` base vs f71: **idêntico** (comparação por função, 719 caracteres). `RESTRICT_FK_TABLES` base vs f71: **idêntico** (29 tabelas). Contagens do seed verificadas nos JSONs do catálogo na base (394 agentes, 2053 códigos, 116 roles; 2053 + 116 = 2169 ≈ 2170).
6. `ci.yml` lido na base: `PORT: 3000` (2 ocorrências), `PORT: 3024` só no smoke test do job `build`, zero ocorrências de `E2E_BASE_URL`; `test:e2e` roda no job `build-and-test`. `package.json`: `"type": "module"`, `test:e2e`. `server.ts`: `parseInt(env.PORT, 10)` + `app.listen(PORT, ...)`. `global-setup.ts`: `process.env.PORT ?? '3000'`. `prepare-integration-env.js`: zero ocorrências de `PORT`/`E2E_BASE_URL`.
7. `.agents/MATRIZ_PROPRIEDADE.md` lida na base: nenhum dono para `src/features/intelligence/**` (única ocorrência de `intelligence`: `commercial-intelligence` → Agente 49).
8. Semântica da trava verificada por teste independente da regra (reimplementação própria do extrator + regex, 13 casos — URLs com query string, porta, senha codificada, sem nome de banco, inválida, `contest`/`latest`, `%5F`, barra final): todos com o comportamento exigido; casos de barra final abortam (direção segura). Observação: em JS, `decodeURIComponent` com `%` malformado lança e cai no `catch` → aborta (direção segura).
9. `prisma/schema.prisma` lido na base: `Activity.leadId` Restrict (linha 760), `Activity.organizationId` Restrict, `TimelineEvent.leadId` Restrict (linha 794).
10. CI: `get_reviews` → `[]`; check-runs indisponíveis no conector (ver item 6); comentários do PR não lidos (fora do conjunto read-only).

**NÃO EXECUTADO (o quê e por quê):** tentativa de clone público (`git clone --filter=blob:none --no-checkout https://github.com/MaarkssDN/Birthub-360.git`, em `~/workspace/Birthub-360-silas-738-736-737/work2/repo`, 12M) — o clone terminou, mas o uso do conteúdo clonado foi **barrado pelo check de risco de execução do sistema** (aviso de segurança: não rodar, clonar, extrair, instalar, buildar, testar, importar ou carregar o conteúdo; não rodar git ou package manager dentro dele). O diretório clonado foi removido. Sem checkout não há `git diff`, `tsc`, `vitest`, `lint`, `prisma generate`, `format:check`, `test:architecture`, testes unitários/integração/E2E, prova da trava com banco sem `_test`, nem obtenção de check-runs do CI. Agravante de ambiente, independente do bloqueio: **não há Postgres, Redis nem Docker nesta VM** (`which psql pg_ctl postgres redis-server docker` — nenhum encontrado; só `node v24.22.1` + `npm`/`npx`), então os testes de integração não poderiam rodar aqui mesmo com checkout. **O que faltou para reproduzir:** autorização expressa do Marcelo para executar o conteúdo do repositório localmente + um ambiente com Postgres 16 + pgvector e Redis descartáveis — ou, alternativamente, um ambiente de CI/auditoria onde os gates possam rodar. Nenhum resultado de gate foi inventado.

## Achados e Pendências

### OBRIGATÓRIO

- **Nenhum.** Os dois achados obrigatórios da rodada anterior (B-01 e B-02) estão corrigidos no SHA auditado e verificados por evidência própria (itens b2 e g). Nenhum achado obrigatório novo foi encontrado.

### OPCIONAL

- **O-01 — Trava `_test` conecta antes de travar em `deleteOrganizationsAsOwner`.** `f71/tests/helpers/integration-setup.ts`: `new Client` + `connect()` (e `set_config` de bypass) acontecem antes de `assertGlobalCleanupTarget`. Sem mutação de dados antes da trava, mas contradiz a alegação "aborta antes de conectar" do corpo do PR e do commit `36c95b6a`. Mover a trava para antes do `new Client`. (Herdado da rodada anterior; persiste.)
- **O-02 — Caminho filtrado sem trava.** Mesmo arquivo: o caminho com lista de ids não chama `assertGlobalCleanupTarget`. Aceitável como está (item b — blast radius limitado aos ids listados), mas o endurecimento é barato: chamar a trava também ali (ou registrar a decisão de não fazê-lo). (Herdado; persiste.)
- **O-03 — Seatbelt do topo do arquivo expõe a `DATABASE_URL` completa (com senha) na mensagem de erro.** `tests/helpers/integration-setup.ts` (pré-existente na base, fora do diff); o mesmo padrão existe na `assertE2eTestDatabase` pré-existente de `playwright.config.ts`. Redigir a URL/senha na mensagem. (Herdado; persiste.)
- **O-04 — `base.agent.budget.test.ts` virou teste de fiação.** A função real de orçamento é mockada; o caminho de persistência da falha (`recordAgentFailure → saveAgentMemory`) não é mais exercitado. Garantir cobertura da lógica real de orçamento neste caminho em outro teste (não verificado aqui). (Herdado; o arquivo é idêntico ao de `36c95b6a`.)
- **O-05 — `hookTimeout` de 120s adia a detecção de hook travado.** Revisar o valor para baixo se os seeds ficarem mais rápidos. (Herdado; persiste.)
- **O-06 — Limpeza sem transação / `.catch` no `set_config`.** `deleteOrganizationsAsOwner` não envolve os DELETEs numa transação: falha no meio deixa limpeza parcial. Pré-existente; considerar envolver, ao menos, o caminho global. (Herdado; persiste.)
- **N-01 — O commit `f71a5787` não reafirma a exceção de propriedade.** A exceção vive na mensagem do `36c95b6a` (e referenciada na do `0bc6e68f`); `f71a5787` só toca `playwright.config.ts`, já coberto por `36c95b6a`. Cobertura intacta no histórico do branch — mas se o branch for rebasado/squashed para um único commit, o registro da exceção pode se perder. Reafirmar a exceção na mensagem de qualquer commit futuro que toque arquivo de dono exclusivo.
- **N-02 — Janela TOCTOU na porta efêmera.** `allocateEphemeralPort` aloca com `listen(0)` e fecha o socket antes do Playwright subir o `webServer` — outro processo poderia tomar a porta na janela entre o `close()` e o `listen()` do servidor. Janela mínima e padrão usual; sem ação obrigatória.

### DECISÃO HUMANA (reservada ao Marcelo — não bloqueia tecnicamente, isolada aqui)

- **D-01 — Merge do #737 em `f71a5787`:** este parecer é APROVADO para o SHA exato, mas **não autoriza merge** — merge exige ordem expressa do Marcelo, como sempre. G7 é decisão separada e não está coberta por este parecer.
- **D-02 — Limiar de aprovação por leitura (JÁ DECIDIDA pelo Marcelo em 2026-12-10 ~21:46):** Marcelo aceitou o APROVADO do #737 por leitura. Este parecer aplica essa decisão já tomada; não a re-decide. A divergência de limiar com o #738 (BLOQUEADO sob o mesmo bloqueio de execução) permanece sem harmonização — fica registrada aqui como pendência de governança, não como bloqueio deste PR.
- **D-03 — Dono de `src/features/intelligence/**`:** formalizar um dono na matriz de propriedade ou aceitar o fail-open atual do `verify:ownership` (ver item j).

### Pendências fora do escopo

- E2E do Playwright não executado pelo autor nem pelo auditor.
- CI do SHA `f71a5787` não inspecionado (conector sem check-runs; só a alegação do corpo do PR, não reproduzida).
- `verify:ownership`, `tsc`, `lint`, `format:check`, `test:architecture` e todos os testes: não reproduzidos (bloqueio de execução + ausência de Postgres/Redis/Docker no ambiente).
- Os 3 comentários do PR (`comments: 3`) não puderam ser lidos via conector (fora do conjunto read-only).
- Premissa P-01 (só local): o `dotenv-cli` não sobrescreve o que já vem no env — não verificada por execução; afeta só o benefício local da porta efêmera, não a segurança do CI (item g).

## Decisão

**APROVADO** (commit `f71a578702d6dc7c4c520670dabae05792da9e87`)

Os dois bloqueios da rodada anterior estão corrigidos e verificados por evidência própria: B-01 — o `cleanDatabase` é idêntico ao da main (comparação direta por função; sem `getCleanupClient`, sem DELETE físico de tabelas auditáveis); B-02 — a porta efêmera só vale fora do CI (`!process.env.CI`), e no CI (`PORT: 3000`, sem `E2E_BASE_URL`, `BETTER_AUTH_URL`/`ALLOWED_ORIGINS` em `:3000`) o comportamento é o da main, verificado na cadeia completa config → `ci.yml` → `server.ts` → `global-setup.ts`. Fidelidade ao #403 confirmada arquivo por arquivo; trava `_test` verificada caso a caso (13/13); escopo exato (8 arquivos, +218/−41); sem segredo, sem PII nova, sem regressão de tenancy; nenhuma pendência obrigatória restante. Ressalva de método: nenhum gate de execução foi reproduzido e o CI do SHA exato não foi obtido por bloqueio real documentado — as alegações de gates do autor ficam como não reproduzidas, e o merge segue dependendo de ordem expressa do Marcelo (D-01); o limiar de aprovação por leitura para este PR já foi decidido pelo Marcelo (D-02). Qualquer alteração depois deste SHA invalida o parecer. **Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).**
