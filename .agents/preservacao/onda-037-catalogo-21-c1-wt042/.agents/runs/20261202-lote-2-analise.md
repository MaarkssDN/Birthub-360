# RELATÓRIO DE ANÁLISE — LOTE 2: DADOS, SCHEMA E MIGRATIONS

- **Data:** 2026-12-02
- **Analista:** Agente 11 — Pietro (Schema Prisma e Modelagem, Squad 10)
- **Natureza:** Análise SOMENTE LEITURA. Nenhum commit, branch, worktree ou ref foi criado/modificado.
- **Base de todos os lotes:** `integracao/onda-025-main` @ `ca8662b68a` (verificado: `git rev-parse` = `ca8662b68a`)
- **Lock:** `.agents/MISSAO_ATIVA-LOTE-2-ANALISE.md` (criado 14:35Z, expira 18:35Z, encerrado com adendo)
- **Worktree inspecionada (somente leitura):** `D:/Github/Birthub-360-worktrees/onda-035-dados-migracoes` — HEAD `9b2236451f` confere com o mapa. `git status --porcelain`: **12.821 entradas, TODAS ` D` (deleção na working tree), 0 modificadas, 0 untracked** — é a ilusão de worktree esparsa `--no-checkout` já documentada no parecer 09 da ONDA-035 ("armadilha": índice completo, working tree vazia). **Nenhum conteúdo real não commitado**; nada disso entra no lote. As outras duas branches são SEM WORKTREE e foram analisadas exclusivamente por refs.

## Verificação de HEADs (PASSO obrigatório)

| Branch | HEAD esperado | HEAD real (`rev-parse --short=10`) | Merge-base com `ca8662b68a` | Status |
|---|---|---|---|---|
| `onda-035/dados-migracoes` | `9b2236451f` | `9b2236451f` ✅ | `2f7feeaa2c` | confere |
| `fix/pend140-infra-migrations-resilience` | `8eae5d001e` | `8eae5d001e` ✅ | `2f7feeaa2c` | confere |
| `harvest/044-b-swarm70-ia-lgpd` | `7285f09e46` | `7285f09e46` ✅ | `ae395c348e` (ancestral da base ✅) | confere |

## Tabela por branch

| Branch | HEAD | Commits novos (+) | Já equivalentes (−) | Arquivos (delta real vs base) | Conflitos previstos (`merge-tree`) | Parecer 09 | Categoria | Motivo |
|---|---|---|---|---|---|---|---|---|
| `onda-035/dados-migracoes` | `9b2236451f` | 1 (`9b2236451f`, chore preservação PEND-140/ONDA-035) | 0 | 2 — `prisma/migrations/20261120120000_swarm_audit_log/migration.sql` e `.../20261124120000_add_deletedby_deletereason_4_models/migration.sql` (**byte-idênticas às já existentes em `ca8662b68a`**; `git diff ca8662b68a <branch> -- prisma/migrations/` = vazio) | **Nenhum** (merge-tree limpo, tree `d21bc9b6ec`) | **APROVADO COM RESSALVAS** (preservação) — `.agents/reviews/09-parecer-ONDA-035-PEND140.md` e `09-silas-parecer-onda035-preservacao-pend140-20261129.md`; ressalva: deliberação de ownership Squad 10/11 | **JÁ DENTRO** | Conteúdo 100% já presente e idêntico na base: `schema.prisma` já contém `model SwarmAuditLog` (l.6131) e todos os `deletedBy`/`deleteReason`; as 2 migrations já estão aplicadas na linha da base. Cherry marca "+" por patch-id de commit divergente, mas o diff por arquivo é vazio — merge seria no-op. |
| `fix/pend140-infra-migrations-resilience` | `8eae5d001e` | 1 (`8eae5d001e`, feat(infra) PEND-140, autor MaarkssDN, 2026-11-29) | 0 | 11 — das quais **9 já idênticas à base** (2 migrations, `jobPolicy.ts`, `withRetry.ts`, `idempotencyKey.ts` + 3 testes); `feature-flags.ts` difere só em estilo de aspas (conteúdo equivalente, add/add); **delta real novo: `src/lib/crypto/encryptedModelFields.ts` (+`EmailMessage: ['fromEmail','toEmail','subject','body']`) e `src/lib/crypto/__tests__/piiFields.unit.test.ts` (+teste)** | **1 conflito add/add**: `src/config/feature-flags.ts` (resolução trivial: manter versão da base — mesmo conteúdo, formatação distinta) | **NENHUM** parecer 09 localizado para o SHA `8eae5d001e` | **ENTRA COM PARECER** | Conteúdo novo real = cifragem em repouso de PII de `EmailMessage` (LGPD). Demais arquivos do commit (migrations, retry, idempotencyKey, flags) já estão na base por outras vias. Sem parecer 09 no SHA → entra só após parecer. |
| `harvest/044-b-swarm70-ia-lgpd` | `7285f09e46` | 2 (`0f5d7faa8d` fix intelligence swarm-70; `7285f09e46` docs handoffs) | 0 | 22 — splits de hotspots (`intelligence.routes.ts`→`report.routes.ts`, `marketIntelligenceCompany.service.ts`→`marketIntelligenceSampleData.ts`), `pending-actions.service.ts`, `AIPendingActions*.tsx`, `swarmAudit.service.ts`, `ToolEngine.ts`, `characterRuntime.routes.ts`, 5 handoffs `.agents/`, `HOTSPOT_EXCEPTIONS.md`, 3 testes (`toolEngineTimeout.test.ts` já idêntico à base) | **2 conflitos de conteúdo**: `.agents/handoffs/consolidacao-20261124/00-para-70-hotspots-squad70.md` e `src/features/intelligence/services/swarmAudit.service.ts` | **APROVADO (preservação íntegra)** para ambos os SHAs — `.agents/reviews/09-parecer-ONDA-044-HARVEST-6SHAs-20261201.md`; ressalvas H1–H7 (ver abaixo) | **ENTRA COM PARECER** | Parecer 09 é de **preservação** (fidelidade ao original, segredos, PII), declara explicitamente "não é aprovação funcional nem autorização de integração" (H4: testes/tsc/lint não executados). Há conflitos reais e o conteúdo é majoritariamente Squad 70/74 (IA/voz), fora do tema estrito "dados/schema" do lote — ver risco R3. |

## Detalhamento técnico por branch

### 1. `onda-035/dados-migracoes` @ `9b2236451f` — JÁ DENTRO

- Commit único `9b2236451f` (Devin ONDA-035, 2026-11-29): +84 linhas, somente as 2 migrations.
- Verificação independente: `git diff ca8662b68a 9b2236451f -- prisma/migrations/` → **vazio**. As migrations já existem na base com conteúdo idêntico (incluindo RLS `ENABLE/FORCE ROW LEVEL SECURITY` + policy `tenant_isolation` em `SwarmAuditLog`, e `ADD COLUMN IF NOT EXISTS` idempotente com `lock_timeout` nas 4 tabelas de `deletedBy`/`deleteReason`).
- `prisma/schema.prisma` da base já reflete tudo: `model SwarmAuditLog` (l.6131) e campos `deletedBy`/`deleteReason` nos models correspondentes.
- Classificação das migrations (já na base, registro para Vera/Nilo): **ADITIVA/expand-only**, zero downtime B-05, sem rewrite de tabela, RLS preservada. Aderente à regra "migrations só aditivas".
- **Recomendação:** não mergear (no-op). Se o Agente 00 quiser a ancestralidade do commit por rastreabilidade, o merge é limpo (merge-tree sem conflitos), mas não altera nenhum arquivo.

### 2. `fix/pend140-infra-migrations-resilience` @ `8eae5d001e` — ENTRA COM PARECER

- Commit único `8eae5d001e` (MaarkssDN, 2026-11-29): +895 linhas em 11 arquivos.
- **Já equivalente à base (9 arquivos):** as 2 migrations de `prisma/migrations/` (idênticas), `src/lib/queue/jobPolicy.ts`, `src/lib/resilience/withRetry.ts`, `src/shared/middlewares/idempotencyKey.ts` e os 3 arquivos de teste correspondentes — diff tip-to-tip **vazio** para todos.
- **Conteúdo novo real (2 arquivos):**
  - `src/lib/crypto/encryptedModelFields.ts`: adiciona `EmailMessage: ['fromEmail', 'toEmail', 'subject', 'body']` ao mapa `ENCRYPTED_MODEL_FIELDS` (cifra em repouso PII — comentário cita ONDA-022/P1-02/PEND-121, `enc:v1:`, passthrough para legados, `providerMessageId`/`inReplyTo` propositalmente fora por serem identificadores técnicos/chave de idempotência).
  - `src/lib/crypto/__tests__/piiFields.unit.test.ts`: +48 linhas de teste do roundtrip de cifra de `EmailMessage`.
- **Alerta:** o comentário referencia `scripts/security/backfill-emailmessage-pii.ts`, que **não existe** nem na base nem na branch (verificado via `git cat-file -e`) — referência pendente; backfill histórico fica como dívida a registrar.
- `src/config/feature-flags.ts`: a branch "cria" o arquivo (não existia no merge-base `2f7feeaa2c`); a base já tem o mesmo arquivo com conteúdo equivalente (única diferença: aspas simples × duplas) → **conflito add/add trivial**, resolução = manter versão da base.
- **Varredura:** diff do range `ca8662b68a...8eae5d001e` filtrado por padrões de segredo (`sk_live|whsec_|AIza|PRIVATE KEY|ghp_|glpat-|xox|AKIA|password=|secret=|token=`) → **0 ocorrências**. PII nos testes adicionados: apenas e-mails sintéticos (`vendas@empresa.com`, `lead@cliente.com`, `*@example.com`/`@org.com`) — benigno.
- **Dono/consulta:** `src/lib/crypto/**` não tem dono explícito na MATRIZ_PROPRIEDADE (mais próximo: Agente 96/97 — auth/segredos — e Agente 07/08 — LGPD). Obrigatório parecer 09 no SHA `8eae5d001e` antes de entrar; recomendo também ciência de 07 Íris/08 Dora (cifra de PII de e-mail) e 12 Vera (nenhuma migration nova — as 2 já estão na base).

### 3. `harvest/044-b-swarm70-ia-lgpd` @ `7285f09e46` — ENTRA COM PARECER

- 2 commits (`0f5d7faa8d` + `7285f09e46`, MaarkssDN, 2026-12-01), HEAD `7285f09e46`. Merge-base `ae395c348e` é ancestral da base → o diff de 3 pontos é exatamente o delta da branch (22 arquivos, +962/−645).
- Conteúdo: preservação de trabalho das swarms 70 (IA/LGPD) — splits legítimos de hotspots já auditados pelo 09:
  - `intelligence.routes.ts` 1054→934 linhas (extração de `report.routes.ts`), remoção legítima de exceção em `HOTSPOT_EXCEPTIONS.md`;
  - `marketIntelligenceCompany.service.ts` 1016→620 (extração de `marketIntelligenceSampleData.ts` — o 09 comprovou que são os **mesmos 12 CNPJs** já existentes inline na base, sem dado novo);
  - `pending-actions.service.ts` + UI `AIPendingActions*`, `swarmAudit.service.ts`, `ToolEngine.ts` (permission listing), `characterRuntime.routes.ts`, handoffs e testes.
- **Conflitos previstos (merge-tree `1c419b5e14`):** 2 — `.agents/handoffs/consolidacao-20261124/00-para-70-hotspots-squad70.md` (content) e `src/features/intelligence/services/swarmAudit.service.ts` (content). O parecer H1 já previa conflito em `HOTSPOT_EXCEPTIONS.md` entre branches harvest irmãs — **atenção: se `harvest/044-b-swarm60-voz` também entrar neste ou em outro lote, o mesmo conflito se repete**.
- Parecer 09 (`09-parecer-ONDA-044-HARVEST-6SHAs-20261201.md`): **APROVADO** para `0f5d7faa8d` e `7285f09e46`, com ressalvas:
  - H1: conflitos de merge esperados (confirmados);
  - H2: 9 exceções restantes em `HOTSPOT_EXCEPTIONS.md` têm `Reavaliar até: 2026-11-30` **vencidas** → `check-hotspots` reprova na base por isso (pré-existente, dono Agente 00/owners das exceções);
  - H4: **testes/tsc/lint não executados** — homologação funcional pendente;
  - H6: 12 CNPJs reais (dados públicos) como fallback de amostra — pré-existente na base, verificação B-06/§25 fica para Squad 70/43;
  - Gitleaks 8.30.1 nos ranges: **no leaks found**; PII apenas sintética.
- **Escopo:** o conteúdo é de produto IA/voz (Squads 70/74/75/65), não de dados/schema — sua presença no Lote 2 parece ser por agrupamento de "branches pendentes", não por afinidade de domínio. Registrado como observação para o Agente 00 (não é motivo de FORA — o conteúdo é válido e auditado).
- **Donos a consultar:** 70 Orion / 71 Clara / 74 Luca (intelligence, pending-actions), 73 Numa/75 Yara (swarmAudit/RAG-adjacente), 63 Lira/65 Lena (ToolEngine/voice-runtime), 33 Célia se necessário (HOTSPOT_EXCEPTIONS é gate de arquitetura).

## Duplicatas dentro do lote

- `onda-035/dados-migracoes` e `fix/pend140-infra-migrations-resilience` compartilham as **mesmas 2 migrations** (`swarm_audit_log`, `deletedby_deletereason_4_models`) — ambas **byte-idênticas à base**. Não há duplicata a resolver: o conteúdo já está integrado; nenhuma das branches precisa entrar por causa delas. Regra aplicada: como ambas trazem o mesmo conteúdo já equivalente, nenhuma é escolhida para merge por esse motivo.
- Nenhuma outra sobreposição de arquivos entre as 3 branches.

## Ordem proposta de integração dentro do lote

Não há dependências entre as branches (conjuntos de arquivos disjuntos). Nenhuma toca `package.json`/`package-lock.json` → a regra "lockfile por último" **não se aplica**.

1. **`fix/pend140-infra-migrations-resilience`** — após parecer 09 no SHA `8eae5d001e` e aceite do delta `EmailMessage` (LGPD). Único conflito: `feature-flags.ts` add/add → manter versão da base. Como 9/11 arquivos já são idênticos à base, o merge efetivo é pequeno.
2. **`harvest/044-b-swarm70-ia-lgpd`** — após homologação funcional (H4) + parecer de integração + resolução dos 2 conflitos + aval do Squad 70. Independente da anterior.
3. **`onda-035/dados-migracoes`** — **não integrar** (JÁ DENTRO). Merge opcional/no-op apenas por rastreabilidade de ancestralidade, a critério do Agente 00.

## Riscos e donos a consultar

| # | Risco | Severidade | Dono a consultar |
|---|---|---|---|
| R1 | `fix/pend140`: cifra de `EmailMessage` muda comportamento de leitura/escrita de e-mail (PII); comentário promete conversão de busca em `universalEmailTool.ts` — recomendo verificar se essa conversão já está na base ou é pendente | Média (LGPD/dados) | 07 Íris / 08 Dora (LGPD), 96 Nera/97 Rocco (crypto/auth), 09 Silas (parecer) |
| R2 | `fix/pend140`: referência a `scripts/security/backfill-emailmessage-pii.ts` inexistente — backfill histórico de e-mails em texto puro fica sem executor | Baixa-Média | 15 Olavo / 07 Íris |
| R3 | `harvest/044-b`: fora do tema "dados/schema" do lote; conteúdo Squad 70 exige homologação funcional que o parecer de preservação não cobre | Média (escopo/governança) | 00 Astra (re-escopo), 70 Orion/71 Clara |
| R4 | `harvest/044-b`: 2 conflitos de merge + H2 (exceções de hotspot vencidas reprovam `check-hotspots` na base — pré-existente) | Média | 33 Célia / 00 Astra |
| R5 | `harvest/044-b` × `harvest/044-b-swarm60-voz` (outro lote): mesmo conflito em `HOTSPOT_EXCEPTIONS.md` — resolver os dois juntos deixando as 4 exceções removidas | Média | 00 Astra (ordem entre lotes) |
| R6 | Tenancy/RLS: nenhuma branch introduz migration nova além das já integradas; `SwarmAuditLog` já tem RLS FORCE + policy `tenant_isolation` na base — sem risco novo | Baixo | 13 Nilo (ciência apenas) |
| R7 | LGPD: `SwarmAuditLog.ipAddress`/`userAgent` são PII com retenção PENDENTE (decisão humana já registrada na própria migration) | Baixo (já na base) | 07 Íris / 15 Olavo |
| R8 | Nenhum segredo ou PII real encontrado nos diffs das 3 branches (varredura própria no fix; gitleaks do 09 nos harvests; grep do 09 na onda-035) | — | — |

## Consultas a agentes (registro)

- **12 Vera / 13 Nilo:** migrations das 3 branches já estão integralmente na base (`ca8662b68a`); nenhuma migration nova entra pelo lote. RLS de `SwarmAuditLog` verificada no SQL (ENABLE+FORCE+policy). Nenhuma ação pendente para o Squad 10 além do parecer do delta `EmailMessage` (fora de `prisma/`).
- **09 Silas:** necessário parecer novo para `8eae5d001e` (fix/pend140); parecer de integração (não só preservação) para `7285f09e46` se o 00 decidir que o APROVADO de preservação não basta.

## Evidências reproduzíveis (comandos-chave)

```
git rev-parse --short=10 ca8662b68a onda-035/dados-migracoes fix/pend140-infra-migrations-resilience harvest/044-b-swarm70-ia-lgpd
git cherry -v ca8662b68a <branch>            # onda-035: +1 · fix: +1 · harvest: +2
git diff ca8662b68a...<branch> --stat        # deltas desde merge-base
git diff ca8662b68a <branch> -- prisma/migrations/   # VAZIO nas 2 branches de dados
git merge-tree --write-tree ca8662b68a <branch>      # conflitos: fix=1 (feature-flags add/add), harvest=2
git -C D:/Github/Birthub-360-worktrees/onda-035-dados-migracoes status --porcelain  # 12821 " D", 0 reais
```

---
*Fim do relatório — Agente 11 Pietro, 2026-12-02.*
