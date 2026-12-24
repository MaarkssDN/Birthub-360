Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo — catálogos globais sem escrita aberta + inventário do bypass Lead/AILog (DEM-20261211-006) — PR #780 (draft)
Runtime do Avaliado: não informado (commits com autor "Claude")
Onda/Branch: agente/13-rls-catalogs-bypass → **agente/13-rls-ci-proof** (empilhado sobre o #773, não sobre a `main`)
Hash/Commit Auditado: b12c5e0dbbcc5df4c4b780a42eabcd9801eb3b62 (2 commits sobre 752ceb7e2, o head do #773; 13 arquivos, +702/−1). Head lido pela API no início e no fim da auditoria: o mesmo.
Parecer: BLOQUEADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `.agents/handoffs/onda-dem-20261211/13-para-08-lead-bypass-autoAnonymizeDisqualified.md` — d93511c08d71aeaf
- `.agents/handoffs/onda-dem-20261211/13-para-10-bypass-allowlist-lead-ailog.md` — 55ef0d76cc517579
- `.agents/handoffs/onda-dem-20261211/13-para-12-catalog-write-policy.md` — 2fefe8048a574fd9
- `.agents/handoffs/onda-dem-20261211/13-para-12-catalog-write-policy.sql` — 61c413de7bd07654
- `.agents/handoffs/onda-dem-20261211/13-para-40-lead-bypass-followUp.md` — d8bcf2911ba6d48a
- `.agents/handoffs/onda-dem-20261211/13-para-40-lead-bypass-landingLeadRetention.md` — d7fa5eca3ab15232
- `.agents/handoffs/onda-dem-20261211/13-para-40-lead-bypass-weeklyPdfReport.md` — 5181bd0da6189acf
- `.agents/handoffs/onda-dem-20261211/13-para-49-lead-bypass-forecastSnapshotWeekly.md` — 0433b19b92124126
- `scripts/security/check-rls-coverage.ts` — 08ed2876ead93a99
- `scripts/security/rls-policy-analysis.ts` — 79aab29d290f3c89
- `tests/integration/rls-catalog-write-isolation.test.ts` (novo) — fc4b52ae9f047f4c
- `tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts` (novo) — d3a5d0a8020ecbee
- `tests/unit/security/rls-policy-analysis.test.ts` — 213b1839cae93767

## Verificações de Gate
- [x] Escopo e propriedade: o 13 não editou migration (dona 12), `prisma-interceptors.ts` (dona 10) nem os workers (40/49/08-15); tudo que é de outro dono virou handoff com SQL proposto. Nenhum código de produção alterado.
- [x] Mérito (a) catálogos: `catalogWriteViolations` rejeita escrita `(true)` nos 9 catálogos e aceita leitura `(true)`; os 9 achados reais viram AVISO rastreado em `KNOWN_OPEN_CATALOG_WRITE_FINDINGS`, e o gate falha se um catálogo novo abrir escrita ou se um corrigido continuar listado. A SQL proposta é estática, idempotente (DROP IF EXISTS + CREATE) e o teste unitário prova que ela zera os 9 achados.
- [x] Mérito (b) bypass: o inventário congela 5 chamadores de bypass sobre `Lead` e 2 sobre `AILog` (só `aggregate`), e amarra a allowlist de produção à lista. Não remove `Lead` da allowlist antes de migrar os jobs — correto, senão as varreduras voltariam a 0 linhas em silêncio.
- [ ] **CI: herda a falha do #773 e o `application gate` não roda neste PR (O-1).**

## Evidências reproduzidas (auditor, worktree em detached HEAD no SHA)
- `vitest.unit.config.ts tests/unit/security/rls-policy-analysis.test.ts tests/unit/architecture/bypass-rls-lead-ailog-inventory.test.ts`: 2 arquivos, 21 testes passam.
- `npx tsx scripts/security/check-rls-coverage.ts`: exit 0, 9 AVISOS de catálogo (incl. "Global Write Plan" e "Global Write Integration") + "OK — 139 tabelas".
- **NÃO EXECUTADO por mim:** `tests/integration/rls-catalog-write-isolation.test.ts` e a prova em PG16 relatada no corpo do PR (sem Postgres). No CI o arquivo novo aparece como 46 testes, 45 pulados (esperado: a migration não existe).

## CI do SHA (check-runs `filter=latest`)
- Só 2 checks rodaram: `validate-agent-rules` success e **`SonarQube` failure** — falha em `tests/integration/rls-ci-catalog-proof.test.ts` ("expected 0 to be greater than 100"), o arquivo do #773 que este PR herda.
- `Central Birth Hub 360 / application gate`, Trivy, CodeQL, Semgrep e secret scan **não rodaram** (a base é `agente/13-rls-ci-proof`, não `main`). Não há CI completo para atestar.

## Achados e Pendências
### OBRIGATÓRIO
- **O-1** Bloqueado pelo #773: corrigir lá o teste de integração (ver parecer do #773, O-1/O-2), trazer a correção para esta branch e, quando a base mudar para `main`, obter o `application gate` verde no novo head. Sem isso não há CI verde a atestar.

### OPCIONAL
- **O-2 (ordem de integração)** Os PRs #781 (`landingLeadRetention`) e #783 (`autoAnonymizeDisqualified`) tiram o bypass sobre `Lead` de dois dos 5 chamadores que `EXPECTED_LEAD_BYPASS_CALLERS` congela. Conferi nos heads 9dd93065 e a933d238: o bloco de bypass passa a listar só `Organization` e `prisma.lead.*` sai dele. Quem entrar por último na `main` quebra `bypass-rls-lead-ailog-inventory.test.ts` até a lista ser atualizada. É o comportamento desejado do teste, mas a ordem precisa ser combinada.
- **O-3** `app_is_platform_catalog_writer()` na SQL proposta não fixa `search_path` nem schema; ao virar migration, a 12 deve qualificar (`SET search_path`) para não depender do caminho da sessão.
- **O-4** `KNOWN_OPEN_CATALOG_WRITE_FINDINGS = [...GLOBAL_CATALOG_TABLES]` deixa o teste de escrita negada pulado até alguém esvaziar a lista à mão; registrar no handoff 13→12 que esvaziar a lista faz parte do mesmo PR da migration.

### DECISÃO HUMANA
- **D-1 (Marcelo)** A migration dos catálogos (handoff 13→12) muda quem pode escrever em `Plan`, `Integration`, `JobRole`, `Agent*`, `Capability*` e `Role*Grant`: a partir dela só quem conecta como `prospector_migrator` grava. Seeds e scripts de catálogo precisam passar a usar `DIRECT_URL`. Este parecer não audita essa migration (ela não está no PR).

## Decisão
**BLOQUEADO** (commit b12c5e0dbbcc5df4c4b780a42eabcd9801eb3b62): o conteúdo próprio do PR está correto e os testes unitários passam, mas o PR herda a falha de integração do #773 (vermelho no SonarQube) e, por estar empilhado, não tem `application gate` executado. Reauditar quando o #773 estiver corrigido e este PR tiver CI completo e verde.

- Não atesta testes de integração (NÃO EXECUTADO, sem Postgres) nem a prova em PG16 relatada pelo autor. Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
