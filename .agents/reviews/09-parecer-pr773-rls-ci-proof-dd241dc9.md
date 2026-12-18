Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 13 Nilo — gate RLS valida conteúdo das policies + prova no banco migrado (DEM-20261211-014) — PR #773 (draft) — REAUDITORIA
Runtime do Avaliado: não informado (commits com autor "Claude")
Onda/Branch: agente/13-rls-ci-proof → main
Hash/Commit Auditado: dd241dc9033d7026da156fbf8d5a845ce707555a (2 commits sobre o merge-base 583171166; o novo é dd241dc90 sobre 752ceb7e2, já auditado REPROVADO). Head lido pela API no início da auditoria: o mesmo.
Parecer anterior: 09-parecer-pr773-rls-ci-proof-752ceb7e.md (REPROVADO)
Parecer: APROVADO

## Arquivos auditados (sha256, 16 primeiros hex)
- `tests/integration/rls-ci-catalog-proof.test.ts` — c2f711901d6b685d (único arquivo mudado desde 752ceb7e: +18/−8)
- `scripts/security/check-rls-coverage.ts` — 125fe0686ac44220 (igual ao parecer anterior)
- `scripts/security/rls-policy-analysis.ts` — a4d92bc7f8061308 (igual)
- `tests/unit/security/rls-policy-analysis.test.ts` — aed7f536684c326e (igual)

## Verificações de Gate
- [x] **O-1 resolvido.** As duas consultas usam `TARGET_SCHEMA` (parâmetro `schema` da `DATABASE_URL`, default `public`) em vez de `current_schema()` (`rls-ci-catalog-proof.test.ts:19`, `:42`, `:63`). Causa confirmada no repositório: `scripts/db/create-app-role.sql:107` fixa `search_path = pg_catalog, public` para `prospector_app`, então `current_schema()` devolvia `pg_catalog`. Todos os workflows usam `?schema=public` na `DATABASE_URL` (ex.: `.github/workflows/ci.yml:147`).
- [x] **O-2 resolvido.** O teste de policies agora traz todas as policies de tabelas tenant-bearing, calcula `open` por linha e exige `rows.length > 100` antes de afirmar que nenhuma está aberta (`:76-77`). Um filtro errado volta a falhar em vez de passar vazio.
- [x] Escopo: o commit novo só mexe no teste de integração; gate estático e módulo de análise idênticos ao SHA já auditado.

## Evidências reproduzidas (auditor, worktree em detached HEAD no SHA)
- `vitest.unit.config.ts tests/unit/security/rls-policy-analysis.test.ts`: 12/12 passam.
- Biome: os arquivos de `tests/` são ignorados pela configuração do repositório ("No files were processed"); nada a checar.
- `tsc`: não rodei neste SHA; o passo "Run Type Check" do `application gate` passou.
- **NÃO EXECUTADO por mim:** a integração (sem Postgres). Resultado abaixo é do CI.

## CI do SHA (check-runs `filter=latest`)
- Todos verdes: `Central Birth Hub 360 / application gate`, `build`, `SonarQube`, `SonarCloud Code Analysis`, Trivy (3), CodeQL (3), Semgrep, secret scan, dependency review (2), SBOM, "RLS — cobertura de Row Level Security", `validate-agent-rules`, Visual Regression Gate. Pulados só os manuais/semanais.
- No log do `application gate` (job 150436799944) e do `SonarQube` (job 150434448277): `✓ tests/integration/rls-ci-catalog-proof.test.ts (3 tests)`, nenhum pulado — as duas guardas `> 100` rodaram e passaram.

## Achados e Pendências
### OBRIGATÓRIO
- Nenhum.

### OPCIONAL (herdados, sem mudança)
- **O-3** `isTrue` só reconhece o literal `true` (o mesmo vale para o `regexp_replace` da integração); `1=1`/`… OR true` passam. Registrar a limitação ou ampliar.
- **O-4** `scripts/security/*.ts` fora do formato do biome (fora do alcance de `format:check`).
- **O-5** O #780 está empilhado sobre esta branch; depois do merge deste, a base do #780 precisa ir para `main`.

## Decisão
**APROVADO** (commit dd241dc9033d7026da156fbf8d5a845ce707555a): O-1 e O-2 corrigidos com a causa real identificada, guarda de cardinalidade nos dois testes e CI completo verde com a prova executada.

- Não atesta integração por execução própria (sem Postgres; uso o log do CI). Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
