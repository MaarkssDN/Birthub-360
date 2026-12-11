De: 13 — Nilo
Para: 12 — Vera (cc 10 Mara, 94 Tess)
Onda: DEM-20261211 (freeze — correção de tenancy autorizada pelo Marcelo)
Status: aberto
Prioridade: alto
Bloqueador-ref: B-10
Sprint destino: próxima migration disponível

## Problema
Os 9 catálogos globais (JobRole, AgentDefinition, AgentVersion, RoleAgentGrant, CapabilityDefinition, AgentCapabilityGrant, RoleCapabilityGrant, Plan, Integration) têm policy `FOR ALL USING (true) WITH CHECK (true)` (migrations 20260917180000 e 20260925000001/20261010000000). Qualquer tenant, conectado como `prospector_app`, consegue INSERT/UPDATE/DELETE no catálogo de todos.

## Arquivo(s) envolvido(s)
- Proposta pronta: `.agents/handoffs/onda-dem-20261211/13-para-12-catalog-write-policy.sql` (SQL estático, idempotente; leitura global, escrita só para quem é membro de `prospector_migrator` via função `app_is_platform_catalog_writer()`).
- Destino: nova pasta `prisma/migrations/<timestamp>_global_catalog_write_policy/migration.sql` (dona: 12).

## Evidência
- Postgres 16 efêmero (roles `prospector_app`/`prospector_migrator` sem BYPASSRLS, tabelas FORCE RLS): ANTES `prospector_app` fez INSERT/DELETE em `JobRole` com sucesso; DEPOIS (com `app.current_tenant_id` e `app.bypass_rls=on` setados) INSERT → `new row violates row-level security policy`, UPDATE/DELETE → 0 linhas, SELECT global funciona; `prospector_migrator` faz INSERT/UPDATE/DELETE; reaplicar é idempotente.
- `tests/unit/security/rls-policy-analysis.test.ts` prova que, aplicada a proposta sobre o histórico de migrations, os 9 catálogos ficam sem achado.

## Alteração necessária
1. Revisar e aplicar o SQL como migration (expand-only; rollback documentado no cabeçalho).
2. Pré-requisito operacional: nenhum caminho de PRODUÇÃO grava catálogo como `prospector_app` (callers de `upsertAgentDefinition`/`grantAgentToRole`/`grantCapabilityTo*`/`seedCanonicalJobRoles` são só scripts: `scripts/seed-multi-cargo.ts`, `scripts/import-agent-catalog.ts`). Confirmar que rodam com `DIRECT_URL` (migrator); se algum rodar com `DATABASE_URL`, abrir handoff para o dono do script antes do deploy. Plan/Integration: confirmar o caminho de seed (bootstrap) com 10 Mara.
3. Depois de aplicada: avisar 13 para esvaziar `KNOWN_OPEN_CATALOG_WRITE_FINDINGS` (o gate `verify:rls-coverage` FALHA se uma tabela já corrigida continuar listada).

## Teste esperado
`npm run verify:rls-coverage` (sem avisos de catálogo) + `tests/integration/rls-catalog-write-isolation.test.ts` (ativa sozinho quando a lista de achados abertos esvaziar): como `prospector_app`, escrita em cada catálogo negada com tenant A e A/B; leitura OK.

## Contexto adicional
Plan/Integration usam hoje nomes de policy `Global Read/Write ...` (a proposta dropa por nome).
