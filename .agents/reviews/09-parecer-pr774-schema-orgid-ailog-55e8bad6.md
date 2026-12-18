Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 11 Pietro — schema: `organizationId` NOT NULL em Prompt/AIPendingAction, AILog `success`/`errorCode`, AgentMemory `leadId` (DEM-20261211-010; LGPD/tenancy) — PR #774 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/11-schema-orgid-ailog → main
Hash/Commit Auditado: 55e8bad6b7c750c0b89fc2b5e11560be85f4fd25 (base main@583171166; 1 commit; 5 arquivos, +152/−6: 1 schema + 4 handoffs). A `main` atual (00d0a6cf8) avançou.

## Arquivos auditados (sha256, 16 primeiros hex)
- `prisma/schema.prisma` — 06e108f617670ce9
- `.agents/handoffs/dem-20261211-010/11-para-07-08-lgpd-agentmemory-ailog.md` — a3213a6bd7a73a07
- `.agents/handoffs/dem-20261211-010/11-para-12-migracao-orgid-ailog-agentmemory.md` — 77c8c035c43c3628
- `.agents/handoffs/dem-20261211-010/11-para-13-rls-orgid-ailog.md` — 148b36ef0e3d79f3
- `.agents/handoffs/dem-20261211-010/11-para-70-60-codigo-ailog-agentmemory.md` — b74ede1760e95db7

## Verificações de Gate
- [x] Propriedade: `prisma/schema.prisma` é do Agente 11 (autor); migração fica com o 12 por handoff (AGENTS §15); `verify:ownership` OK (5 arquivos, 4 handoffs).
- [x] Escopo/P3: só 4 models; comentários explicam o porquê.
- [ ] **B-05 / gate de migração: schema avança SEM a migração (ver O-1).**
- [x] Evidências: reproduzidas por mim (abaixo).

## Evidências reproduzidas (auditor)
- `npx prisma validate`: schema válido. `npx prisma generate` com o schema do PR + `npx tsc --noEmit`: **exit 0** (nenhum escritor em `src/` quebra com `organizationId` obrigatório). Nota: `tsconfig` só inclui `src` e `server.ts`; por isso li os escritores fora dele — `tests/integration/tenant-isolation-db001.test.ts` e `rls-bypass-allowlist.test.ts` criam Prompt/AIPendingAction **sempre com `organizationId`**; não achei `INSERT` raw nem seed que grave essas tabelas sem tenant, nem leitor que dependa de `organizationId: null` nelas. (Restaurei o cliente Prisma compartilhado a partir da `main` depois do teste.)
- **Prova do conteúdo da migração (sem banco):** `prisma migrate diff --from-schema <schema da main> --to-schema <schema do PR> --script` gera exatamente 4 `ALTER TABLE` (Prompt/AIPendingAction `SET NOT NULL`; AgentMemory `ADD COLUMN "leadId"`; AILog `ADD COLUMN "errorCode"` + `"success" BOOLEAN NOT NULL DEFAULT true`) e `CREATE INDEX "AgentMemory_organizationId_leadId_idx"`. **O SQL do handoff 11→12 (expand A + contract B guardado) corresponde 1:1 a esse diff** e o nome do índice confere.
- **(1) NOT NULL seguro sem backfill? — Só com a guarda.** O handoff prevê bloco `DO $$` que ABORTA com `RAISE EXCEPTION` se houver órfão, e pré-checagem somente leitura. Isso evita corromper dado, mas num deploy real o abort deixa a migração marcada como falha e **bloqueia os `migrate deploy` seguintes até resolução manual** (comportamento do Prisma). Se existir linha `NULL`, não há como eu saber: **não tenho acesso a homologação/produção** (NÃO VERIFICÁVEL). Recomendo A e B em **migrações separadas**, para o "expand" poder entrar sem depender do resultado da pré-checagem.
- **(2) Risco de main com schema sem migração — CONFIRMADO como bloqueador de merge isolado.** O cliente gerado seleciona/retorna todas as colunas do model: sem a migração, `AILog.success/errorCode` e `AgentMemory.leadId` **não existem no banco** e qualquer leitura/criação de `AILog`/`AgentMemory` falha em runtime (`usage-log.ts` grava `AILog`; há testes de integração que tocam AILog/AgentMemory: `ailog-rls`, `ai-budget`, `ai-org-budget`, `tenant-isolation-db001`…). O passo `verify:migration-drift` do CI é **`continue-on-error: true`** (ci.yml:290-307), então o CI **não** barraria o drift por esse passo — o risco só aparece como falha de integração/produção. É o mesmo padrão do incidente DATA-007 citado no próprio `ci.yml`.
- **(3) `verify-handoffs-checklist.cjs`:** o script varre `.agents/handoffs/**/*.md` e afirma `196` documentos; na `main` já há **846** (849 com o PR), logo **já está quebrado hoje e fora do CI** (`package.json`/workflows não o chamam; também exige Chrome real). O PR não introduz quebra nova de CI por isso.
- **CI do SHA:** 2 em andamento, 11 na fila, 2 skipped, 2 success no fechamento; nada concluído para o gate de integração. Não atesto.
- **NÃO EXECUTADO por mim:** `lint`, testes e `migrate diff` contra banco real (sem Postgres); autor também não.

## Achados e Pendências
### BLOQUEIO REAL (dependência de outro proprietário + decisão humana)
- **B-1 (O-1)** A migração do Agente 12 (Vera) **não existe**; mesclar este PR sozinho deixa a `main` com schema à frente do banco (B-05). Condição: a migração (A e, após a pré-checagem, B) precisa existir e ser mesclada **antes ou junto** (mesma entrega validada por `prisma migrate diff --exit-code` em banco efêmero e pelo meu parecer sobre o SHA exato dela).
- **B-2 (DECISÃO HUMANA / acesso externo)** Contagem de linhas `organizationId IS NULL` em `Prompt` e `AIPendingAction` em homologação/produção, por quem tem acesso (papel dono/bypass, pois RLS esconde órfãos); se > 0, decisão de reatribuir ou expurgar (LGPD) antes da migração B.

### OPCIONAL
- **O-2** Separar a migração em duas (expand/contract), como acima.
- **O-3** Os handoffs 13, 07/08 e 70/60 não trazem `Sprint destino` (e o 70/60 também não traz `Bloqueador-ref`) e nenhum traz seções "Evidência"/"Contexto adicional" exigidas pelo §18; só o 12 tem `Sprint destino`.
- **O-4** Os handoffs são claros e acionáveis (inclusive os não-obrigatórios por motivo: AILog sem tenant, AgentMemory ramo `null`, Setting, KnowledgeChunk); manter.

## Decisão
**BLOQUEADO** (commit 55e8bad6b7c750c0b89fc2b5e11560be85f4fd25). O conteúdo do schema e dos handoffs está correto e coerente (SQL do handoff = diff real; `tsc` verde; nenhum escritor quebra), mas **não pode avançar isoladamente**: sem a migração (B-1) a `main` quebra em runtime, e o NOT NULL depende de uma pré-checagem que só um humano com acesso ao banco pode fazer (B-2).

- Reavaliação: após a migração do 12 existir (SHA exato) e a pré-checagem, emito novo parecer sobre o conjunto. Este parecer não autoriza merge (exige ordem expressa do Marcelo).
