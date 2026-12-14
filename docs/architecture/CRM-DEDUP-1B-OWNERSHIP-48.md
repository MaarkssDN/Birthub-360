# Consolidação ownership + preparação de execução — Dedup fatia 1b (Jade 48)

- Base: desenho `CRM-DEDUP-DESIGN-48.md` (`b45475b2`, G4 Silas APROVADO
  COM RESSALVAS), fatia 1a núcleo puro (`6cf83b5c`), clone
  `blueprint-dedup-jade`, branch `agente/48-dedup-crm`.
- Revisões consolidadas: Pietro 11 (schema,
  `JADE-1B-SCHEMA-PIETRO-DESENHO.md`), Vera 12 (migração), Nilo 13
  (RLS), Dora 08 (LGPD/retenção,
  `preparacao/08-revisao-lgpd-jade-teca.md`). Todas APROVADO COM
  RESSALVAS como desenho; nenhuma execução de código/schema ainda.
- Escopo 1b: índice cego E.164 em `Contact` + executor de merge de
  **contato** com journal persistido, ignore e alias externo. Lead e
  empresa são fatias seguintes; schema nasce genérico por `entityType`.

## 1. Decisões da Jade sobre as perguntas abertas

1. **Preview stateless na 1b: confirmado.** `DedupPlan` persistido fica
   fora (divergência do §5.1 do desenho registrada e aceita); preview
   devolve grupos + `planHash` com tenant e expiração de 30 min, e as
   decisões por grupo vão na requisição de execução. Fila persistida só
   na fatia 2, se a UI pedir.
2. **SHA-256 no fingerprint persistido: aceito.** O FNV-1a de 32 bits da
   1a serve só para preview efêmero; fingerprint de `DedupIgnore` e
   `planHash` gravado no journal são SHA-256 calculados no servidor
   sobre os componentes (tenant, ids ordenados, chaves fortes). Troca
   entra antes do primeiro ignore persistido, sem migração depois.
3. **DecisionMaker entre empresas distintas: bloquear na 1b.** Grupo
   continua visível como B com aviso (Dora), mas a execução recusa com
   `CROSS_COMPANY_DECISION_MAKER` quando o duplicado tem `DecisionMaker`
   e as empresas diferem. Mover `companyId` junto é fatia seguinte com
   prova própria; não improvisar sobre FK composta.
4. **FK de organização do journal: RESTRICT** (posição Vera), não
   Cascade — trilha de auditoria não some em cascata; exclusão de tenant
   passa pelo expurgo explícito antes. `DedupMovedRelation`,
   `DedupExternalAlias` e `DedupIgnore` seguem Cascade do journal/org.
5. **Snapshot nullable + `snapshotPurgedAt`** (Pietro/Vera): expurgo
   visível no dado, sem placeholder cifrado.
6. **FK composta journal×filhas: aceita** (Nilo) — `@@unique([id,
   organizationId])` no journal e FK `(journalId, organizationId)` nas
   filhas, para relação de outro tenant ser impossível no banco.

## 2. Ressalvas incorporadas como requisito de execução

- **Vera**: tabelas aditivas com RLS FORCE; `map:` em todo índice
  customizado/parcial (sem drift de nome no Prisma); rótulos físicos dos
  enums conferidos; índice E.164 nullable e **não-unique**; backfill por
  script auditado **fora** da migração; medir `Contact` para o limiar
  CONCURRENTLY (~1M linhas/~500MB) antes de aplicar índice.
- **Nilo**: executor **sem bypass** (`Contact`/`Company` fora de
  `BYPASS_RLS_ALLOWED_MODELS`, nada novo na allowlist); organização vem
  da sessão via `requireTenant`, nunca do payload; rotas ADMIN/GESTOR;
  worker itera organizações com escopo por tenant; uniques compostos
  com tenant; journal de outro tenant invisível e revert cross-tenant
  responde 404, com teste de integração sob RLS real; índice E.164 no
  mecanismo existente (`piiIndex.ts`, mesma chave); backfill escopado
  por tenant, sem PII em log/resposta; revert valida `organizationId`
  de cada relação antes de mover de volta; atomicidade provada em
  integração (falha no meio + retomada idempotente), sem presumir
  `$transaction` externo; plano de outro tenant/ator sem papel é
  recusado mesmo com hash válido.
- **Dora**: janela de reversão de **30 dias aprovada**; snapshot
  minimizado (só campos tocados/resgatados + ids de relações), cifrado
  pelo mecanismo existente, leitura ADMIN/GESTOR auditada, nada de PII
  em log; fim da janela = expurgo automático do snapshot (sweep com
  dono Olavo 15, **dentro da fatia**, não depois), restando metadado
  para auditoria; DSR de eliminação alcança snapshot e fingerprint do
  ignore mesmo dentro da janela (reversão inviável registrada); alias
  externo segue a retenção do metadado; ROPA/base legal do journal com
  Íris 07 (não bloqueia execução sintética, bloqueia ligar com PII real
  sem registro).
- **Pietro**: E.164 só em `Contact`, dois campos com o mesmo domínio
  HMAC `contact-phone-e164:v1:` (phone de um casa whatsapp do outro),
  sem guardar E.164 em claro/cifrado; normalização única
  (`normalizePhoneToE164` da Jade consumida pelo interceptor via
  `computeContactPiiIndexes`); regra E.164 só liga com pendentes do
  backfill zerados; journal nasce antes de tocar dado, relação gravada
  como intenção antes de mover; TOCTOU conferido relendo `updatedAt`
  (hash não é prova); lock por par; teste que enumera FKs para `Contact`
  para relação nova não passar silenciosa; um duplicado por journal.

## 3. Ownership por arquivo/frente

| Frente | Dono | Arquivos/escopo | Revisa |
|---|---|---|---|
| Schema (campos E.164, 4 tabelas, enums, uniques, `map:`) | Pietro 11 | `prisma/schema.prisma` | Vera, Nilo |
| Migração aditiva + rollback + medição CONCURRENTLY | Vera 12 | `prisma/migrations/**` | Pietro, Nilo |
| Policy RLS das tabelas novas + prova cross-tenant | Nilo 13 | SQL da migração (policy), testes integração RLS | Pietro |
| Índice cego E.164 no interceptor + backfill | Pietro 11 | `src/lib/crypto/piiIndex.ts`, interceptor, script de backfill | Jade (normalizador), Íris (PII) |
| Executor contato (preview/merge/revert/ignore) + SHA-256 | Jade 48 | `src/features/crm/deduplication/**`, service de aplicação nomeado no despacho | Cadu 41, Nilo |
| Rotas ADMIN/GESTOR + `requireTenant` | Hugo 22 | `src/features/crm/routes/**`, bootstrap | Zara (contrato) |
| OpenAPI/Zod do contrato dedup | Zara 21 | `docs/openapi.yaml`, schemas | Hugo |
| Painel unificado em Configurações | Cadu 41 | `src/features/settings/components/**` | Violeta/Ari |
| Fila do worker (candidatos, sem executar merge) | Pina 23 | `src/features/crm/jobs/deduplication.worker.ts` | Jade |
| Sweep de expurgo snapshot/plano | Olavo 15 | job de retenção | Dora |
| ROPA/base legal do journal | Íris 07 | registro de tratamento | Dora |
| Alias no sync Bitrix (anti-recriação) | Vega 53/Rita 54 | sync/importação — schema já deixa consulta pronta; execução é fatia 5 | Jade |
| G4 / publicação | Silas 09 / Tess 94 | parecer no SHA exato; rascunho p/ CI e merge só regra 007 | — |

Gap conhecido: `crm/application|routes|jobs/**` sem dono formal na
matriz — nesta fatia o dono é o nomeado acima por arquivo; registrar na
matriz é decisão da Astra/Ravi, não bloqueia a execução nomeada.

## 4. Preparação de execução (ordem e lock)

Uma frente de edição por vez na mesma árvore; lock passa só com SHA de
saída + árvore limpa, na branch `agente/48-dedup-crm` do clone
`blueprint-dedup-jade`. Se algum dono bater na trava de clone do
sistema, a frase de confirmação nomeia exatamente esse clone.

1. **Pietro**: schema + interceptor E.164 + backfill (sintético).
   Saída: SHA + `prisma validate/generate` + testes do interceptor.
2. **Vera**: migração aditiva com RLS/`map:`/rollback sobre o schema do
   passo 1. Saída: SHA + prova de migração em PG descartável ou
   declaração honesta de não executada.
3. **Nilo**: revisão da policy + testes RLS cross-tenant (404, journal
   invisível, executor sem contexto falha fechado).
4. **Jade**: executor contato sobre o núcleo 1a (SHA-256, journal,
   ignore, alias, lock por par, TOCTOU, retomada) + casos DEDUP-01..24
   aplicáveis a contato. Saída: SHA + vitest + prova PG dos 14 cenários
   do desenho do Pietro que couberem no ambiente.
5. **Hugo/Zara**: rotas + contrato. **Cadu**: painel. **Pina**: fila do
   worker. **Olavo**: sweep de expurgo. Cada um em commit próprio sob
   lock, sem editar arquivo de outro dono.
6. **Silas G4** no SHA final exato → **Tess** publica rascunho p/ CI →
   merge só com CI verde no head exato (regra 007). Sem push/PR/merge
   antes disso; produção e dado real seguem NO-GO.

Critério de pronto da 1b: merge de contato sintético ponta a ponta com
prévia vinculada, journal persistido, reversão de vínculos provada em
integração sob RLS real, ignore/alias funcionando, expurgo do snapshot
agendado e nenhum PII em claro em log, resposta ou dump das tabelas
novas.

## 5. O que ainda falta decidir (não bloqueia começar)

- Íris 07: ROPA/base legal do journal — bloqueia PII real, não o
  sintético.
- Olavo 15 confirmar o sweep na fatia; Hugo/Zara/Cadu/Pina precisam de
  despacho da Astra nos passos 5.
- G4 do Silas sobre a fatia 1a (`6cf83b5c`) segue pendente de pedido da
  Astra; a 1b empilha sobre ela na mesma branch.
