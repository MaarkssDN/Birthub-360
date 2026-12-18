Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores) — reauditoria
Agente Avaliado (ID): 11 Pietro — schema `organizationId` NOT NULL em Prompt/AIPendingAction, AILog `success`/`errorCode`, AgentMemory `leadId` + migrações expand/contract (DEM-20261211-010; LGPD/tenancy) — PR #774 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/11-schema-orgid-ailog → main
Hash/Commit Auditado: 2bb8128a2a35994c46ddca1581b87b2590503aac (merge de origin/main 7f34e45d4 sobre 65acadc22; merge-base = main atual 7f34e45d4; 7 arquivos, +351/−6: 1 schema + 2 migrações + 4 handoffs).
Parecer anterior: 09-parecer-pr774-schema-orgid-ailog-55e8bad6.md (BLOQUEADO por B-1 migração ausente e B-2 pré-checagem).
Parecer: APROVADO COM CONDIÇÃO (B-2, pré-checagem e decisão do Marcelo, ANTES do merge)

## Arquivos auditados (sha256, 16 primeiros hex)
- `prisma/schema.prisma` — 06e108f617670ce9 (idêntico ao do SHA 55e8bad6 já auditado)
- `prisma/migrations/20261211230000_dem010_ailog_success_agentmemory_leadid_expand/migration.sql` — d02241788cddc0ad
- `prisma/migrations/20261211230100_dem010_prompt_aipendingaction_orgid_not_null_guarded/migration.sql` — 9097993854a6b288
- `.agents/handoffs/dem-20261211-010/11-para-07-08-lgpd-agentmemory-ailog.md` — 59674b75aa3eb349
- `.agents/handoffs/dem-20261211-010/11-para-12-migracao-orgid-ailog-agentmemory.md` — 608757bd0f291a49
- `.agents/handoffs/dem-20261211-010/11-para-13-rls-orgid-ailog.md` — 53bd076b79ced4bc
- `.agents/handoffs/dem-20261211-010/11-para-70-60-codigo-ailog-agentmemory.md` — 879902589a11d86b

## Verificações de Gate
- [x] **B-1 resolvido:** as migrações existem no mesmo PR; schema e banco andam juntos.
- [x] **O-2 atendido:** separadas em expand (A, aditiva) e contract (B, guardada).
- [x] Propriedade: `npm run -s verify:ownership` OK (7 arquivos, 4 handoffs). As migrações foram escritas pelo 11 no lugar da 12 "a pedido do Marcelo" (declarado no cabeçalho do SQL e no handoff 11→12); a revisão da 12 segue listada como pendente no handoff — não bloqueia este parecer, que revisou o SQL.
- [x] **O-3 atendido:** os handoffs ganharam Sprint destino/Evidência/Contexto adicional.

## Evidências reproduzidas (auditor, worktree detached no SHA)
- `npx prisma validate`: válido. Schema sem mudança desde 55e8bad6 (mesmo sha256), então valem o `prisma generate` + `tsc --noEmit` exit 0 e a leitura de escritores do parecer anterior; a main entrou por merge limpo.
- `prisma migrate diff --from-schema <schema da main 7f34e45d4> --to-schema <schema do PR> --script`: 2× `SET NOT NULL` (Prompt, AIPendingAction), `ADD COLUMN "leadId"`, `ADD COLUMN "errorCode"` + `"success" BOOLEAN NOT NULL DEFAULT true`, `CREATE INDEX "AgentMemory_organizationId_leadId_idx"`. **A soma A + B corresponde 1:1** (A: colunas + índice com `IF NOT EXISTS`; B: os dois `SET NOT NULL`). Ordem de timestamp OK (após a última da main, 20261208120000).
- Leitura do SQL: A é aditiva e metadata-only (default constante; nullable sem default), idempotente, `lock_timeout` 3s, rollback documentado. B: contagem com `RAISE EXCEPTION` + `SET NOT NULL` dentro de `EXCEPTION WHEN not_null_violation` (o Postgres emite 23502 ao validar NOT NULL com nulos, varrendo a tabela física sem RLS) — cobre o caso em que o papel da migração não enxerga órfãos sob FORCE RLS. Nada é apagado, reatribuído ou inventado. Correto.
- **CI (tentativa anterior do `application gate`, job 150435507650, mesmo SHA):** o log mostra "Applying migration `20261211230000_…_expand`" e "`20261211230100_…_guarded`" num banco novo, e o passo de deriva (`prisma migrate diff --from-config-datasource --to-schema … --exit-code`) imprime **"No difference detected."**; "Run Unit Tests", "Run Integration Tests", integrações e smoke do build **verdes**. Única falha: "Verify AI (Hub de IA — geração real)" com HTTP 429 / "Too Many Requests" do Groq (cota externa, não do PR). Re-execução em andamento (job 150478986002); não atesto o resultado. Demais 20 checks concluídos verdes.
- Não reproduzi o teste com órfão em Postgres (sem banco no meu ambiente); o autor declara no handoff 11→12 ter provado em Postgres efêmero o abort da B com órfão, a 2ª camada sob dono sem BYPASSRLS, a recuperação via `migrate resolve` e a idempotência. Leitura do SQL é compatível com isso.

## Achados e Pendências
### OBRIGATÓRIO
- Nenhum no código.

### CONDIÇÃO (decisão humana / acesso externo) — B-2 herdado
- **B-2 (Marcelo)** Antes do merge (o `migrate deploy` aplica A e B juntas): contar, com papel dono/BYPASSRLS, `SELECT count(*) FROM "Prompt" WHERE "organizationId" IS NULL` e o mesmo em `"AIPendingAction"`, em **staging e produção**. Se ambos = 0, o merge pode seguir. Se > 0, decidir reatribuir ou exportar/expurgar (LGPD) antes; do contrário a B aborta e **trava os `migrate deploy` seguintes** até `prisma migrate resolve` (não corrompe dado, mas para a esteira). NÃO VERIFICÁVEL por mim.
- Alternativa, se o Marcelo quiser destravar já: entregar A num PR e B depois da contagem — mas isso exige o schema sem os `NOT NULL` no primeiro PR (mudança de escopo, decisão dele).

### OPCIONAL
- **O-5** `CREATE INDEX` sem CONCURRENTLY em `AgentMemory` (lock SHARE durante a construção); o SQL já documenta o caminho manual se o volume pedir.
- **O-6** Revisão da 12 (dona de `prisma/migrations/**`) pendente no handoff; recomendável, não bloqueante.

## Decisão
**APROVADO COM CONDIÇÃO** (commit 2bb8128a2a35994c46ddca1581b87b2590503aac). O bloqueio B-1 caiu: migrações corretas, equivalentes ao diff do schema, sem deriva no CI e com guarda segura. Escolho "aprovado com condição" e não "bloqueado" porque o que falta não é código, é a contagem em staging/produção (B-2) — mas **é condição prévia ao merge**, não posterior: sem a contagem = 0 (ou a decisão sobre os órfãos), não mesclar.

- O vermelho atual do gate é só o "Verify AI" por cota do Groq; reconfirmar o gate verde na re-execução antes do merge.
- Qualquer alteração depois deste SHA exige novo parecer. Não autoriza merge (exige ordem expressa do Marcelo).
