# PARECER 09-SILAS — CONSOLIDAÇÃO / PR #567 · `integracao/consolidacao-final` @ `404667b3c4`

Auditor: Agente 09 — Silas. **Runtime da Auditoria: Claude (mesma família do executor; DEC-H06 não atendida; exceção autorizada pelo humano em 2026-12-03).** Critérios não afrouxados.
SHA auditado: `404667b3c457c5f22736a2381e2f48814d30d79c` (head do PR #567). Base real: `origin/main` `057b25f44a`. Qualquer mudança após este hash invalida o parecer. **A Tess tem 2 commits de workflow locais ainda sem push** (`7d8db1e370` nome de branch, `33ebc5ab45` schemathesis) que podem mudar o SHA final; nesse caso exige-se novo parecer (ou declaração de delta).

## Cadeia de SHAs e deltas verificados (cada um por `git diff --stat`)
`3970593f59` (deps `@opentelemetry/api ^1.10.0`) → `929b93d223` (**só** `sonar-project.properties`, 2 linhas) → `bd07f6c857` / `f8bca79294` (**só** `tests/integration/*`: F1, F2, emailReply, bitrix) → `ac980eea17` (**config/testes de CI Sonar**: `sonarqube.yml`, 2 scripts `scripts/ci`, 3 testes unitários; nenhum código de produto) → `404667b3c4` (**1 arquivo de teste**: `afterEach` restaura `inboundEventsEnabled:true`, +6 linhas).

## Evidências por etapa (SHA em que foi medido → aplicabilidade ao final)
| Gate | SHA medido | Resultado | Aplicável ao `404667b3c4` |
|---|---|---|---|
| tsc 0 · biome lint 0 · check:hotspots 0 · lint:architecture 0 violações · architecture-coverage/baseline · security 40/40 · security:gate 40/40 · build exit 0 · gitleaks | `3970593f59` | verde (gitleaks: 2 falsos positivos já no `.gitleaksignore`) | sim — deltas posteriores são config Sonar/CI e testes de integração (não entram em src/build) |
| Unit completa (4 fatias, 1 worker) | `3970593f59` | **8.822 ok, 0 falhas, 1 pulado** | sim; testes de integração não pertencem ao runner unit |
| 3 testes unitários do delta Sonar | `ac980eea17` | **42/42** | sim (delta de CI) |
| **`test:integration` completo** (Postgres 17 real, banco isolado `audit09_integ_test`, migrate deploy + bootstrap-app-role, Redis db 9, 1 worker) | `f8bca79294` | 407 arquivos, **853 ok, 1 falha, 4 puladas declaradas** (2 `db-restricted-table-privileges`, 2 `proposalVersioning`) | a única falha foi corrigida em `404667b3c4` |
| Arquivo da falha restante `bitrix-webhook-inbound.consumer` | `404667b3c4` | **5/5 ok** | direto |
| Baseline | `origin/main` | os 4 arquivos de integração pré-existentes passavam 21/21 (2 rodadas) | — |
| `npm audit` | `3970593f59` | 2 HIGH (`tar`, DOMPurify) **pré-existentes**, mesmas versões na `origin/main` | sim |

Histórico das falhas de integração (todas defeitos de TESTE, produto correto; corrigidas pelo 00): F1 cadência/follow-up sem relógio fixo frente à janela comercial W1; F2 `EmailMessage` agora cifrado (busca por igualdade em `toEmail/fromEmail`); F3 `Lead` auditável → soft delete + índice único `Lead_organizationId_bitrixLeadId_key`; F4 estado vazado de `inboundEventsEnabled=false` entre testes.
Integridade do merge com a main: apenas manifestos/lockfiles, resolução da landing `ul>li>Reveal` e um comentário de teste diferem do merge automático (verificado em `480ff8eb43`).

## Pendências (registradas, fora do alcance de código)
| # | Classe | Item |
|---|---|---|
| P1 | **OBRIGATÓRIO** | `test:e2e` **NÃO EXECUTADO** por ninguém em nenhum SHA da cadeia (precisa app + browsers Playwright) |
| P2 | OBRIGATÓRIO (CI) | `validate-agent-rules`: nome da branch `integracao/consolidacao-final` fora do padrão; correção local da Tess (`7d8db1e370`) **sem push** — depende do humano |
| P3 | OBRIGATÓRIO (CI) | jobs vermelhos por cota de artefatos do Actions (Semgrep rodou 0 findings; secret scan "no leaks"), `33ebc5ab45` (schemathesis) sem push; Schemathesis/latência também vermelhos na main |
| P4 | DECISÃO HUMANA | dependency review sem GHAS; aceitar os 2 HIGH pré-existentes ou PR de bump; SONAR_TOKEN novo a colar pelo humano |
| P5 | OPCIONAL | `verify:ownership` sem handoff para `pnpm-workspace.yaml`; L5 (visual/a11y) e ONDA-046 fora do PR, como declarado |

## Decisão
**APROVADO COM RESSALVAS** — válido exclusivamente para `404667b3c4`, parecer de mesma família de runtime (exceção humana de 2026-12-03).
Código estático, unit completa (8.822/0 falhas), integração real contra Postgres/RLS (853 + a falha corrigida = 0 falhas), build e segredos estão verdes e todos os deltas foram verificados. As ressalvas são P1–P4 acima: **o e2e não foi executado e há gates de CI vermelhos (nome de branch, cota, GHAS) que dependem de decisão/ação humana** — enquanto P1–P3 não forem resolvidos ou formalmente aceitos pelo humano, a entrega não deve ser tratada como pronta para merge.

Este parecer não autoriza merge, push nem deploy.
