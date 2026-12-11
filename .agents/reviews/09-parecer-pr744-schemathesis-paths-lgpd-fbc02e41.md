Auditor (Agente 09): Silas (executado por Muse)
Runtime da Auditoria: Muse (Muse Spark)
Agente Avaliado (ID): Agente 94 — Tess (sessão Claude; commit assinado `Claude <noreply@anthropic.com>`, Co-Authored-By Claude Opus 5.5) — PR #744
Runtime do Avaliado: Claude (Claude Duet)
Onda/Branch: agente/94-schemathesis-paths-lgpd → main
Hash/Commit Auditado: fbc02e41d52c61e68f8d19de391a80eb0e405767 (base main@13c1e71c1b63d010a759adcb9c14ab9ba19f83cc; escopo: git diff 13c1e71c...fbc02e41, 1 arquivo, +27/−0)
Parecer: APROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `.github/workflows/api-schema-fuzz.yml` @ fbc02e41 — 163075a36ae0138e
- `.github/workflows/api-schema-fuzz.yml` @ 13c1e71c (base) — ec79eaf5d30b639b
- `pr744.patch` (patch do PR, 1 commit) — 0bb93c2d741146b4
- `src/features/lgpd/dsrRequest.service.ts` @ base — 2010c166177d0c27
- `src/features/lgpd/dsrRequest.routes.ts` @ base — fa314a69d6df89f9
- `src/features/public-leads/publicLead.service.ts` @ base — 678029df6f1ceb35
- `docs/openapi.yaml` @ base — b9cea2c6ba71f5c3
- `prisma/migrations/20260716232635_init/migration.sql` @ base — 08bf6ce58a4cadec
- `prisma/migrations/20260722020322_enable_rls/migration.sql` @ base — 87f9cd0b3efa2cec
- `.agents/MATRIZ_PROPRIEDADE.md` @ base — 67f852672dd5a798
- `AGENTS.md` @ base (§15/§16) — 3476d931dc936032
- `prisma/schema.prisma` @ base (modelo Organization, linhas 946+) — de1edd7f1cd815a2

## Verificações de Gate
- [x] P1-P4: mudança mínima (+27/−0, 1 arquivo, só o workflow do fuzz); sem código morto, imports órfãos, logs de debug ou TODO. Comentários novos explicam o porquê (job 149519151956, parecer #741).
- [x] Propriedade: `.github/workflows/**` é do Agente 94 por AGENTS.md §15 e `.agents/MATRIZ_PROPRIEDADE.md:138` (e reafirmado em `:207` — "permanece do Agente 94"). Branch `agente/94-*`, autor Agente 94 (Tess). Nenhuma violação; nenhuma exceção necessária — ver O-1 (o commit descreve "exceção" onde não há).
- [x] Segurança/LGPD/Tenancy: sem segredo novo no diff; `ci-fuzz-landing-org` é id fixo de tenant de teste, não credencial; `PGPASSWORD: prospector_test_pass` é a mesma senha de teste já definida no service postgres do workflow (linhas 131–132) e no `BOOTSTRAP_SUPERUSER_URL` pré-existente — credencial efêmera de CI, não real. Injeção: id vem de env fixa do job e entra via `-v org_id=...` + `:'org_id'` do psql (literal quotado), heredoc quotado (`<<'SQL'`); sem interpolação de shell. Tenant continua resolvido no servidor; nenhum PII novo em log.
- [x] Evidências: head conferido via API (fbc02e41, draft, 1 commit, +27/−0); diff conferido por patch + página do commit; YAML validado por parse; fuzz do SHA verde no CI (run 48681255749, job 149632395840, succeeded 45m8s, 0 ST101 — ver abaixo). Gates locais NÃO EXECUTADOS (bloqueio de execução — ver seção de evidências).

## Itens específicos do PR
- a — paths do pull_request ganharam `src/features/**/*.routes.ts` e `src/features/lgpd/**` — OK — evidência: `api-schema-fuzz.yml:86-91` (HEAD). Cobre `src/features/lgpd/dsrRequest.routes.ts` e `lgpd.routes.ts` (o padrão antigo `src/features/**/routes/**` só casava pastas `routes/`). Disparo proporcional: só arquivos `*.routes.ts` sob `src/features/` + o módulo LGPD inteiro; o próprio workflow já estava em `paths`, então este PR disparou o próprio fuzz (run #144).
- b — env do job: `LANDING_LEAD_ORGANIZATION_ID: ci-fuzz-landing-org` e a mesma variável no `.env.test` — OK — evidência: `api-schema-fuzz.yml:202` (job env) e `:260` (`LANDING_LEAD_ORGANIZATION_ID=$LANDING_LEAD_ORGANIZATION_ID`). Valor fixo de CI, não é segredo; o id é a PK da org de teste no banco efêmero.
- c — novo step psql antes de "Subir app de teste" — OK — evidência: `api-schema-fuzz.yml:274-285`; ordem correta (após `Run Migrations` + `Re-bootstrap pós-migrate`, antes do boot do app).
  - campos obrigatórios de Organization: OK — `schema.prisma:946-948` + `:1060-1061`: obrigatórios são `id`, `name`, `createdAt` (`@default(now())`) e `updatedAt` (`@updatedAt`, suprido explicitamente com `now()`). A migration init confirma `createdAt TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP` (`20260716232635_init/migration.sql:8`). Demais campos são relações ou nullable.
  - FORCE RLS: OK — `Organization` tem `ENABLE + FORCE ROW LEVEL SECURITY` (`20260722020322_enable_rls/migration.sql:23-24`) com policy `tenant_isolation_policy` (`USING (current_setting('app.current_tenant_id') = id OR bypass)`; sem `WITH CHECK`, um INSERT sem tenant seria barrado). O step usa `-U prospector`, o superusuário do container (`POSTGRES_USER`, parâmetro "superuser" de `scripts/db/bootstrap-app-role.sh:33`); superusuário ignora RLS mesmo com FORCE. O comentário do step já registra "Como superusuário". Job verde confirma a inserção na prática.
  - name sem colisão: OK — `name` é `@unique` (`schema.prisma:948`); o seed usa `Demo Organization ${seedRunId}` (`prisma/seed.ts:62`) e este workflow nem roda seed; banco efêmero e novo a cada run. `ON CONFLICT (id) DO NOTHING` cobre re-execução do step no mesmo banco.
  - senha do psql: OK — `PGPASSWORD: prospector_test_pass`, idêntica à do service postgres do job; credencial de teste pré-existente no arquivo, não real, não copiada neste parecer.
  - injeção: OK — valor fixo de env do job; `:'org_id'` é literal quotado do psql; heredoc `<<'SQL'` impede expansão de shell.
- d — 503 sem configuração é comportamento desejado e já documentado — OK — evidência: `dsrRequest.service.ts:29-34,67` (`DsrUnavailableError`, 503 `unavailable`, lançado quando a variável está ausente) e `docs/openapi.yaml:3055-3059, 3096-3099, 3131-3134` (`'503': Canal público DSR indisponível` nos três endpoints DSR). Nenhuma documentação adicional é necessária: o OpenAPI já declara o 503. Configurar o CI não esconde defeito — o 503 é guarda deliberada; o fuzz apenas passa a exercitar o canal configurado, como em produção. (OPCIONAL O-2: o caminho "sem configuração" perde cobertura de fuzz; considerar teste unitário do guarda.)
- e — propriedade — OK — `.github/workflows/**` é do Agente 94 (não do Agente 08 — a premissa do roteiro estava errada; ver MATRIZ `:138` e AGENTS.md §15). O `test:architecture` NÃO foi executado localmente (bloqueio abaixo), mas não há o que ele sinalizar aqui: autor e dono são o mesmo agente (94) e a branch é `agente/94-*`. O commit registra "exceção de propriedade" desnecessariamente (O-1).
- f — fuzz do SHA: 503s de `/public/data-subject-requests` sumiram, sem ST101 novo — OK — evidência: run 48681255749 do workflow `API Schema Fuzz (Schemathesis)`, job 149632395840 "Schemathesis — fuzz do OpenAPI contra app de teste": **succeeded em 45m8s, 11/12/2026**, 4 warnings apenas, todos REPORTADO (não bloqueiam, demanda DEM-20261209-SCHEMATHESIS-VALIDACAO): ST202 (1 caso), ST103 (34 casos/31 ops), ST201 (43 casos), ST202 (226 casos/216 ops). **Nenhum ST101** — os dois 503 DSR sumiram e nenhum 5xx novo surgiu. O step "Provisionar organização" passou (sem `continue-on-error`; qualquer falha dele reprovaria o job). Ressalva: logs de step exigem login no GitHub e o artefato `schemathesis-report.json` não foi baixado — a confirmação é no nível do job, não por operação individual (o relatório confirmaria que as 2 operações DSR foram testadas; não verificado).

## Evidências reproduzidas (auditor)
- `curl api.github.com/repos/MaarkssDN/Birthub-360/pulls/744` → head.sha `fbc02e41d52c61e68f8d19de391a80eb0e405767`, base.sha `13c1e71c1b63d010a759adcb9c14ab9ba19f83cc`, draft=true, state=open, 1 commit, +27/−0, 1 arquivo; título `ci(schemathesis): canal público configurado no app de teste e gatilho por *.routes.ts`; autor `MaarkssDN`; mergeable=true. Head NÃO mudou em relação ao SHA auditado.
- `curl github.com/.../pull/744.patch` (96 linhas) → diff idêntico ao descrito: 1 arquivo, +27/−0; `diff fuzz-base.yml fuzz-head.yml` confirma as 4 adições (paths, env, .env.test, step psql).
- `python3 yaml.safe_load(fuzz-head.yml)` → YAML válido; `paths` do pull_request inclui os 2 novos padrões; job `schemathesis`, 22 steps; step 9 = provisionar org, step 10 = subir app.
- Cadeia causal do 503 na main reproduzida por leitura: workflow da base NÃO tinha `LANDING_LEAD_ORGANIZATION_ID` (diff confirma ausência) → `resolveDsrOrganizationId()` lança `DsrUnavailableError` (503) → ST101 no fuzz. Com a variável, `POST /public/data-subject-requests` sem titular → 202 e token inexistente → 400 `invalid_or_expired_token` (`dsrRequest.routes.ts:41-56,77`; `dsrRequest.service.ts:36-44,195`).
- Alegação "captura de lead usa a mesma variável" verificada com correção de rota: NÃO é `src/features/landing/routes/leadCapture.routes.ts` (essa envia e-mail via SMTP e não usa a variável — 0 ocorrências), e sim `POST /api/public/demo-leads` (`src/features/public-leads/publicLead.service.ts:36-44,75-92` — `resolveLandingOrganizationId()`, 503 `PublicLeadUnavailableError` sem a variável E sem a org no banco). O efeito esperado do autor vale para o demo-leads; o nome "landing" no comentário do workflow é ambíguo (O-3).
- CI do SHA: 23 check-runs, todos `completed`: **21 success, 2 skipped, 0 failure** (`GET /commits/fbc02e41.../check-runs`, após reset do rate limit). Success: build, Central Birth Hub 360 / application gate, Central / secret scan, Central / trivy scan, Central / dependency review, SonarCloud Code Analysis, SonarQube, Visual Regression Gate, Trivy, CodeQL (js-ts e python), Trivy — gate de PR, Detectar escopo visual, SBOM, validate-agent-rules, Schemathesis — fuzz do OpenAPI contra app de teste, Semgrep SAST, RLS — cobertura de Row Level Security, Dependency Review. Skipped: Gerar baselines visuais Linux (manual), Visual Regression, Trivy semanal. Nenhuma falha é deste diff nem do ambiente. Application gate com conclusão `success` — eventual 429 da Groq em tentativa anterior não é visível nos check-runs (só a conclusão final); o estado final é verde, então não há pendência de re-run.
- NÃO EXECUTADO: (1) gates locais — `npx prisma generate`, `tsc --noEmit`, `biome check`, `npm run format:check`, `npm run test:architecture` e fuzz/psql local. Motivo: bloqueio de execução — o clone do repositório foi barrado pelo check de risco do sistema (o `git clone --filter=blob:none` retornou o aviso de execução; o clone foi removido sem checkout). Conforme a regra do roteiro, o bloqueio NÃO foi contornado por outro caminho de execução do mesmo conteúdo. Para este PR o impacto é limitado: o diff é só YAML de workflow (não há TypeScript para `tsc`/`biome` cobrirem — o `biome check` sobre o arquivo do diff não se aplica a YAML); `format:check` e `test:architecture` locais seguem não verificados, mas o CI do SHA cobre os gates (`build` success, `validate-agent-rules` success). (2) Leitura integral dos logs de step do run 48681255749 e do artefato `schemathesis-report.json` — exigem login no GitHub; evidência usada é a conclusão do job + anotações. (3) Listagem de `src/features/lgpd/__tests__/` — fetch da página falhou sem conteúdo extraível; cobertura unitária do guarda 503 não verificada. (4) Releitura do PR e dos 2 comentários da issue após o reset — a 2ª e 3ª chamadas da janela bateram no rate limit 403 do IP compartilhado; head já conferido 2 vezes antes (API às ~03:34 UTC + página do PR/commit às 03:57 UTC, ambas `fbc02e41`) e o run #144 do fuzz é deste SHA — head considerado estável; comentários não lidos (nenhum review comment; 2 issue comments).

## Achados e Pendências
### OBRIGATÓRIO
- (nenhum)

### OPCIONAL
- **O-1** `.github/workflows/api-schema-fuzz.yml` (mensagem do commit e corpo do PR) — o commit registra "Exceção de propriedade: workflow da Tess (94)" e o corpo diz que `verify:ownership` "avisa". Não há exceção: o arquivo é do Agente 94 por AGENTS.md §15 e MATRIZ `:138`/`:207`, a branch é `agente/94-*` e a autora é a 94. Correção esperada: em PRs futuros, não registrar exceção onde autor = dono; a frase do corpo pode ser removida. Não bloqueia; não exige novo commit neste PR.
- **O-2** `src/features/lgpd/dsrRequest.service.ts:67` — com o canal configurado no CI, o caminho "sem configuração" (503 `DsrUnavailableError`) perde a cobertura do fuzz. Considerar um teste unitário do guarda (variável ausente → 503) em `src/features/lgpd/__tests__/`, se ainda não existir — cobertura desse caminho não verificada nesta auditoria (listagem dos testes não obtida).
- **O-3** `.github/workflows/api-schema-fuzz.yml:196-201` (comentário) e corpo do PR — "captura de lead da landing" é ambíguo: a rota que usa `LANDING_LEAD_ORGANIZATION_ID` é `POST /api/public/demo-leads` (`src/features/public-leads/`), não a `leadCapture` de `src/features/landing/routes/` (SMTP, sem a variável). Sugerir precisar o comentário ("captura pública de lead `/api/public/demo-leads`") num próximo toque no arquivo. Não bloqueia.
- **O-4** `.github/workflows/api-schema-fuzz.yml:279-284` — `ON CONFLICT (id) DO NOTHING` não cobre a constraint unique de `name`. No banco efêmero sem seed o risco é nulo, mas `ON CONFLICT DO NOTHING` (sem alvo) cobriria ambas as uniques e deixaria o step robusto a um futuro seed. Melhoria de robustez, não correção.
- **O-5** `.github/workflows/api-schema-fuzz.yml:274-285` — o step depende de `-U prospector` ser superusuário para furar o FORCE RLS de `Organization` (a policy não tem `WITH CHECK` que liberasse o INSERT). O comentário já diz "Como superusuário"; se o CI um dia trocar o usuário por `prospector_migrator` (dono, não-superusuário), o INSERT seria barrado pela RLS. Manter o comentário — ou fixar a premissa com `SET app.bypass_rls = 'on'` — num próximo toque. Não bloqueia.

### DECISÃO HUMANA
- (nenhuma — nenhuma escolha reservada ao Marcelo foi identificada neste diff; merge segue exigindo ordem expressa dele, como em todo parecer.)

### Pendências fora do escopo
- O terceiro ST101 da main (nome de planilha em `POST /api/agent/ecosystem/office/generate`, 500) é objeto do PR #743, não deste. O run do fuzz neste SHA não registrou ST101 — o achado do #743 não reapareceu aqui (o fuzz roda em smoke em PR; a confirmação definitiva do #743 é do parecer dele).
- ST201 (43 casos), ST202 (227 casos) e ST103 (34 casos) seguem REPORTADOS (não bloqueiam) e triados na demanda DEM-20261209-SCHEMATHESIS-VALIDACAO (responsável Zara 21), conforme a política de severidade do cabeçalho do workflow. Não são deste diff.

## Decisão
**APROVADO** (commit fbc02e41d52c61e68f8d19de391a80eb0e405767).
- Diff mínimo e fiel à missão (27 linhas, só o workflow do fuzz); propriedade respeitada (arquivo da própria Agente 94); cadeia do 503 reproduzida por leitura e o fuzz do SHA passou sem ST101.
- Nenhum achado OBRIGATÓRIO; 5 opcionais de redação/robustez, nenhum exigindo novo commit.
- Qualquer alteração depois deste SHA invalida o parecer.
- Este parecer não autoriza merge: é decisão do Marcelo (ordem expressa).
