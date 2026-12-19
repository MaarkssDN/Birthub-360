Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo (RLS e isolamento multi-tenant) — contagem de RLS do `PromptExperiment` (testes unitários), no escopo do PR #567
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/13-rls-prompt-experiment-567-v2 (commit já incorporado ao #567 e, por ele, à `main`)
Hash/Commit Auditado: 6000b27616ef938c657cfc8caeb64ee395cda557 (escopo: git show 6000b276, 2 arquivos, +6/−1; pai 6000b276^)

## Arquivos auditados (sha256, 16 primeiros hex, no commit)
- `tests/unit/db/rls-coverage.test.ts` — 5e5491cf973ac7bd
- `tests/unit/lib/tenant-scoping-parity.test.ts` — 989268fa7f74d075
- Apoio lido: `prisma/migrations/20261208120000_prompt_experiment/migration.sql` — 6ca844edb355f8c6 e `src/features/intelligence/services/promptAbTesting.service.ts` — 492e97eae61f1544 (no mesmo commit).

## Verificações de Gate
- [x] P1-P4: mudança mínima de teste: `tenantScopedCount` 149 → 150 e inclusão de `PromptExperiment` em `KNOWN_RLS_ONLY_MODELS`, com comentário.
- [x] Propriedade: testes de RLS são do domínio 13 (Nilo).
- [x] Segurança/LGPD/Tenancy: a migration do mesmo commit cria a tabela com `organizationId NOT NULL`, FK para `Organization`, `ENABLE`+`FORCE ROW LEVEL SECURITY` e a policy `tenant_isolation_policy` (`app.current_tenant_id = organizationId` ou bypass explícito), no mesmo padrão de `AIGuardrailEvent`. Ver a ressalva O-1.
- [x] Evidências: testes executados por mim no SHA exato (abaixo).

## Evidências reproduzidas (auditor)
- Worktree isolada no commit exato; `vitest run -c vitest.unit.config.ts tests/unit/db/rls-coverage.test.ts tests/unit/lib/tenant-scoping-parity.test.ts` → **2 arquivos / 8 testes passam**.
- A contagem 150 é coerente com o repositório: a migration e o `model PromptExperiment` (`prisma/schema.prisma:1920`) estão presentes no commit, e o teste estático chega a 150 tabelas com escopo de tenant.
- O arquivo `tests/unit/db/rls-coverage.test.ts`, o `tenant-scoping-parity.test.ts` e a migration são **idênticos** no tip do #567 que auditei (68c197cd), onde a suíte unitária completa (9547 testes), o check "RLS — cobertura de Row Level Security (bloqueante)" e o application gate passaram.
- NÃO EXECUTADO por mim: o teste de integração do RLS (precisa de banco; ver o parecer do commit 9ee09181). Este commit não tem check-runs próprios (commit de branch lateral).

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** O comentário novo diz que "Toda escrita passa organizationId explícito (promptAbTesting.service)". No commit auditado isso vale para `create` e `findMany`, mas `update` e `findUnique` filtram só por `id` (`where: { id }`): a barreira de tenant nesses caminhos é só a RLS. Isso foi endurecido depois por `74522e675` ("promptAbTesting filtra experimento por organizationId"), já na `main`, onde a leitura passa a ser `findFirst({ id, organizationId })`. Sem efeito hoje; o comentário era impreciso no momento do commit.
- **O-2** Este commit, sozinho, deixa o teste de integração (`tests/integration/rls-coverage.test.ts`) esperando 149 enquanto o banco passa a ter 150 tabelas com escopo de tenant: ele só é consistente junto do commit `9ee09181` (item seguinte da fila). Em um histórico de branch, os dois deveriam ser um commit só.

### DECISÃO HUMANA
- A decisão de tratar `PromptExperiment` como "RLS-only" (sem injeção automática de `organizationId` pelo cliente tenant-scoped) é de arquitetura, igual à de `AILog`/`AIGuardrailEvent`; registrada no comentário. Não vi objeção técnica.

## Decisão
**APROVADO** (commit 6000b27616ef938c657cfc8caeb64ee395cda557), no escopo de testes unitários e da lista RLS-only.

- A aprovação vale para o conteúdo do commit; o conjunto só fecha com `9ee09181` (O-2), que está na fila e é aprovado no parecer próprio.
- Qualquer alteração depois deste SHA invalida a aprovação. Este parecer não autoriza merge.
