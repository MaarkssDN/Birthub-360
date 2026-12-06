# DEM-20261123-001 — Comparativo de integração baseline × candidato

**Data:** 2026-11-23 · **Executor:** Devin (Agente 00) · **Autorização:** parecer ChatGPT/orquestrador

## Condições

| Item | Baseline | Candidato |
|---|---|---|
| SHA | `0d790443d10fed5c9da20394b29e43188a07b467` | `c286185c13bca42ff70c5c95bd15495ec44e794a` |
| Checkout WSL | `/root/birthub-base` | `/root/birthub-edge-final` |
| Banco | `prospectordb_base_test` (criado nesta sessão, isolado) | `prospectordb_test` |
| Node/deps | node_modules compartilhado (symlink → birthub-candidate) | idem |
| Comando | `linux-runtime/integration-base.sh` → `npm run test:integration` | `linux-runtime/integration.sh` (gates.sh) → `npm run test:integration` |
| Log | `gate-linux-integration-base.log` (workspace Codex) | `gate-linux-integration.log` (workspace Codex) |
| Duração / EXIT | 1476,53s / EXIT 1 | 2417,64s / EXIT 1 |
| Resumo | 95 arquivos falhos/25 ok (120); **35 testes falhos, 785 pass, 11 skip (831)** | 95 arquivos falhos/25 ok (120); **34 testes falhos, 663 pass, 134 skip (831)** |

Correção de registo: `gate-linux-integration.log` já era a execução em `c286185c` — o `gates.sh` rodou build→integração→E2E→visual sequencialmente em `/root/birthub-edge-final`; SHA confirmado por `gate-linux-final-build.log` (rev-parse `c286185c`).

## Reconciliação 35 × 34

**Nível de teste (marcados ×):** os 34 testes falhos do candidato são **subconjunto estrito** dos 35 da baseline. O único teste que falhou na base e passou no candidato:

- `tests/integration/proposalVersioning.test.ts` › CYC-005 › "RLS: a rota pública enxerga e atualiza um documento de QUALQUER organização (o publicToken é a credencial, não o tenant)" — falhou na base (1.827ms), passou no candidato. Classificação: **flake ou corrigido incidentalmente** — não é regressão do candidato (o candidato está igual ou melhor).

**Nível de arquivo/suíte (erros de setup, beforeAll, coleção):** ambos os runs têm 95 arquivos falhos, mas a **composição difere** (~30 arquivos em cada direção). O candidato tem 5 falhas de suíte ausentes na base:

- `access-request.test.ts` › Cross-Role Authorization + Aprovações (PROMPT 7)
- `agent-bus.test.ts` › Agent Bus + Handoffs (PROMPT 8)
- `agent-execute.test.ts` › agent.execute — ToolExecutor genérico
- `capability-engine.test.ts` › Capability & Permission Engine (PROMPT 3+3B)
- `role-supervisor.test.ts` › Supervisores de Cargo (PROMPT 5)

Essas falhas de suíte não entram na contagem de testes falhos — seus testes aparecem como **skipped**, o que explica 134 skip no candidato vs 11 na base. São erros de setup não determinísticos (contexto RLS/fixtures/timeouts), não regressões de asserção.

## Investigação das 5 suítes (autorizada pelo parecer ChatGPT)

**Causa-raiz identificada — ambiental, não regressão de código:**

1. `linux-runtime/integration.sh` (candidato) executa `playwright install --with-deps chromium` **em background** (`browser_pid`, linhas ~14-22) simultâneo a `npm run test:integration`. O install de deps de sistema (apt) + download do browser satura CPU/IO/disco durante toda a suíte.
2. `linux-runtime/integration-base.sh` (baseline) **não tem** esse passo paralelo — execução limpa.
3. As 5 suítes afetadas são exatamente as que chamam `runMultiCargoSeed()` no `beforeAll` — o seed mais pesado da suíte. Sob contenção, estouram o `hookTimeout` de 30s → todos os testes da suíte viram skipped.
4. **Prova numérica exata:** access-request(14) + agent-bus(21) + agent-execute(39) + capability-engine(37) + role-supervisor(12) = **123 testes** = exatamente a diferença de skipped (134−11=123).
5. Corrobora: a execução do candidato durou 2417s vs 1476s da base (+64%) — mesma contenção.

**Validação isolada (primeira rodada, DB sujo `prospectordb_test`):**
- `gate-five-suites.log`: 5 arquivos FAIL no nível de arquivo, mas **apenas 5 testes falhos / 104 pass / 14 skip (123)** — nenhum `beforeAll` estourou sem contenção.
- agent-bus: 5 testes de idempotência falharam por **timeout de teste de 30s** (testes vizinhos levaram 19-27s cada — suite toda levou 611s). Assinatura de lentidão, não de asserção.
- Os outros 4 arquivos falharam no **teardown** (`deleteOrganizationsAsOwner` → FK `Activity_organizationId_fkey`) — resíduo de dados de execuções anteriores no mesmo DB.

**Validação isolada — RESULTADO FINAL (`gate-five-suites-freshdb.log`, EXIT 1 apenas por teardown):**

- **123/123 testes PASSARAM, 0 falhos, 0 skipped** em `c286185c`, sem a contenção do `playwright install` paralelo. Duração 1555s.
- Nenhum `beforeAll` estourou. Os 5 testes de idempotência do agent-bus que falharam na 1ª rodada isolada (resíduo de carga) passaram nesta.
- As 5 arquivos ainda constam como FAIL no nível de arquivo por **erro de teardown pré-existente**: `deleteOrganizationsAsOwner` viola FK `Activity_organizationId_fkey` (`tests/helpers/integration-setup.ts:146`) — o helper não cobre `Activity` em `RESTRICT_FK_TABLES`. **O mesmo erro aparece 2× na baseline e 2× no candidato** no run completo — dívida de infraestrutura de teste herdada, não regressão P0.
- Caveat honesto: o vitest carrega `.env.test` no próprio config (`vitest.integration.config.ts:11`), portanto a rodada usou `prospectordb_test` (mesmo DB do run original), não o `prospectordb_5suite_test` recém-criado (meu migrate falhou por `APP_DB_PASSWORD` ausente no bootstrap — DB ficou com 0 tabelas, não usado). Isso não invalida a conclusão: o objetivo era eliminar a contenção de CPU, e o estado de dados é idêntico ao do run original.

## Conclusão das 5 suítes

| Pergunta | Resposta |
|---|---|
| Regressão de código? | **NÃO** — 123/123 testes passam no candidato sem contenção |
| Causa dos hook timeouts no run completo | `playwright install --with-deps` paralelo em `integration.sh` (ausente em `integration-base.sh`) |
| Causa dos 123 skipped extras | Exatamente os testes das 5 suítes (14+21+39+37+12=123) |
| Falhas de arquivo no isolado | Teardown FK `Activity` — pré-existente em ambos os runs |
| Correção necessária | **Nenhuma no produto.** Recomendação de harness (ownership Agente 02/04): mover `playwright install` para antes da suíte ou para job separado; adicionar `Activity` ao cleanup do helper. Não aplicado — fora do escopo P0 e requer coordenação. |

## Matriz de falhas de teste (nível ×)

| Arquivo | Testes falhos | Base | Candidato |
|---|---|---|---|
| `cadence-schedule-meeting.routes.test.ts` | 8 (400/404/422 ISO, RLS cross-tenant, VISUALIZADOR, confirmação manual, lead sem e-mail, vincula CadenceRun) | ✗ | ✗ |
| `cadence-start.routes.test.ts` | 16 (sequences CRUD, runs start/pause/resume/stop, RLS, requireRole, unique constraint) | ✗ | ✗ |
| `cadenceRun.worker.test.ts` | 4 (varredura cross-tenant, opt-out gating, touches malformado, despacho WhatsApp) | ✗ | ✗ |
| `auto-anonymize-sweep-idempotency.test.ts` | 1 | ✗ | ✗ |
| `landing-lead-retention-sweep.test.ts` | 1 | ✗ | ✗ |
| `lgpd-erasure-cross-tenant.test.ts` | 1 | ✗ | ✗ |
| `prospecting-rls.test.ts` | 2 (dedupe CNPJ formatação + isolamento tenant) | ✗ | ✗ |
| `remed05-outbox-schema.test.ts` | 1 (SKIP LOCKED concorrente) | ✗ | ✗ |
| `db-owner-role-separation.test.ts` | 1 (prospector_app não desliga RLS) | ✗ | ✗ |
| `voice-hub-rls.test.ts` | suíte (erros de setup) | ✗ | ✗ |
| `rls-tenant-isolation.test.ts` | suíte | ✗ | ✗ |
| `rbac-e2e-crm-write-routes.test.ts` | suíte | ✗ | ✗ |
| `proposalVersioning.test.ts` | 1 (RLS rota pública publicToken) | ✗ | ✓ |

## Classificação

- **Regressões introduzidas pelos P0: NENHUMA detectada.** Todo teste falho do candidato falha igualmente na baseline `0d790443d`.
- Falhas de teste: **dívida técnica herdada** (RLS 42501, fixtures, Postgres real) — NÃO é gate aprovado.
- Falhas de suíte/setup: **ruído ambiental não determinístico** — recomendo estabilização futura (fixtures de contexto RLS), fora do escopo P0.
- Diferença 35×34 = 1 teste base-only (proposalVersioning, provável flake) + ruído de suítes.
