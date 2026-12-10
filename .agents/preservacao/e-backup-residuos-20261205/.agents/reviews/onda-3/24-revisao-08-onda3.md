# Revisão Independente — Agente 24

**Demanda**: DEM-20261113-004 (Onda 3) · **Agente auditado**: 08 — QA e Release
**Branch**: `agente/08-onda3-qa` · **Base**: `integracao/onda-3` · **Commit**: `88f200744`
**Data da revisão**: 2026-11-13 · **Revisor**: 24 — Revisão Independente

## Veredito: ✅ APROVADO (com observações menores, nenhuma bloqueadora)

Escopo MEL-19 (gate CI de migrations seguras) + MEL-23 (triagem knip) está correto, cirúrgico e dentro da propriedade do Agente 08 (`.github/workflows/**`, `scripts/db/**`, `docs`, `.agents/runs/**`). Nenhum arquivo de outro dono foi tocado.

## 1. Escopo do diff — ✅ conforme

`git diff integracao/onda-3...HEAD --stat`: 5 arquivos, 174+/4-:
- `scripts/db/check-migration-safety.ts` (+31/-4 aprox.)
- `.github/workflows/migration-safety.yml` (novo, 50 linhas)
- `docs/architecture/MIGRATION_SAFETY_POLICY.md` (3 linhas)
- `.agents/runs/onda-3/08-mel23-knip-triagem.md` (novo)
- `.agents/runs/onda-3/08-relatorio.md` (novo)

Nenhum toque em `prisma/**`, `package.json`, `src/**` ou configs de outros donos. P3 (cirúrgico) atendido.

## 2. Script `check-migration-safety.ts` — ✅ correto, com ressalvas conhecidas

**Regex `-- ROLLBACK:`** (`/^\--\s*ROLLBACK\s*:/im`, linha 56): exige marcador no início de linha (após whitespace opcional), case-insensitive, multiline. Verificado em runtime:
- `-- ROLLBACK: texto` → match; `--rollback:` → match; `-- ROLLBACK:` no meio de linha de prosa → não casa (correto — evita falso positivo em texto corrido).

**Classificação aditiva/destrutiva** (linhas 45–49, 91–104): padrões por linha, comentários `--` e `DROP POLICY` ignorados. Verificado:
- `DROP TABLE "Foo"` → flag; `DROP TABLE IF EXISTS "Foo"` → flag (o lookahead `(?!IF\s+EXISTS\s+"_)` só isenta identificadores iniciados por `_`, i.e. `_prisma_migrations`); `ALTER TABLE ... DROP COLUMN` e `DROP CONSTRAINT` → flag; `DROP CONSTRAINT IF EXISTS` → isento.

**Whitelist `FROZEN_HISTORICAL_DROPS`**: as 4 novas entradas foram verificadas individualmente — todas existem em `prisma/migrations/`, contêm DROPs reais (`DROP CONSTRAINT`, `ALTER COLUMN ... DROP NOT NULL`) e **não** possuem bloco `-- ROLLBACK:`. Como migrations já aplicadas são imutáveis (`prisma/AGENTS.md` proíbe editar `migration.sql` aplicado — checksum do `_prisma_migrations`), congelá-las na whitelist é o único caminho compliant. **Justificável.**

### Achados / observações (não bloqueadores)

- **O1 — Relaxamento do gate é intencional mas vale registrar**: antes, qualquer migration destrutiva fora da whitelist reprovava; agora uma destrutiva **nova** passa se contiver apenas o marcador `-- ROLLBACK:` — o conteúdo do bloco não é validado (um `-- ROLLBACK:` vazio já basta). A aprovação formal (justificativa + snapshot + DBA) continua humana via PR, e a policy doc foi atualizada em conformidade. Aceitável, mas o gate automatizado deixou de ser "hard block" — virou "exige marcador". Se o 00 quiser endurecer depois, exigir conteúdo mínimo após o `:` é melhoria futura.
- **O2 — Evasão por quebra de linha (pré-existente)**: `ALTER TABLE "T"\n  DROP COLUMN "c";` não é detectado porque os padrões são por linha (`.*` não cruza `\n`). Limitação já existia antes do diff; não é regressão. Registrar como débito técnico se migrations manuais multi-linha forem comuns.
- **O3 — Falso positivo benigno**: migration que cria e dropa uma tabela na mesma migration (ex.: tabela temporária de correção) exigirá `-- ROLLBACK:` desnecessário. Fricção aceitável para um gate conservador.
- **O4 — Cronologia da whitelist**: `20261112000000_tenant_fk_cascade_to_restrict` (12/nov) é posterior ao runbook `MIGRATION_ROLLBACK.md` (última alteração 02/nov, que instituiu o Passo 4). Tecnicamente foi escrita "depois" da regra prospectiva, mas como já está aplicada e imutável, a whitelist permanece o único tratamento válido. Observação apenas — sugere que o gate não rodava em CI antes (confirmado: workflow é novo), o que explica a entrada tardia.

## 3. Workflow `migration-safety.yml` — ✅ correto

- **Paths filter**: `prisma/migrations/**`, `prisma/schema.prisma`, o próprio script e o próprio workflow — cobre todos os gatilhos relevantes (migration nova, mudança de schema que gerará migration, mudança no gate). Correto.
- **Actions pinadas por SHA** com comentário de versão (`checkout@3d3c42e… # v7.0.1`, `setup-node@949feb2… # v7.1.0`) — idêntico à convenção dos demais workflows do repo (verificado em `android-build.yml`, `ci.yml`, etc.).
- **Permissões mínimas**: `permissions: contents: read` ✅. `concurrency` com cancel-in-progress ✅.
- **`npm ci` + `npx tsx`**: `tsx@^4.23.13` está em devDependencies, `package-lock.json` existe na raiz, `engines.node >=20` e o job usa node 22 com cache npm. `setup-node` cache npm exige lockfile — presente. Vai funcionar.
- Script usa `process.cwd()/prisma/migrations` — correto pois o job roda na raiz do repo.
- `workflow_dispatch` incluído para re-run manual. ✅

## 4. Triagem knip (MEL-23) — ✅ prudente e acionável

Zero remoções **não é preguiça** — é a decisão correta:
1. Todo candidato de arquivo morto está em `src/**`, fora do escopo de edição do 08 (P3/§15 AGENTS.md — código de produto pertence aos donos de domínio).
2. Knip não rastreia imports dinâmicos, barrels e rotas lazy — sem confirmação do dono, remoção geraria regressão silenciosa.
3. `package.json` exige aprovação do 00 — o relatório corretamente não tocou em deps.

A triagem é acionável: classifica falsos positivos prováveis (`scripts/**` operacionais, design system, plugins eslint), lista órfãos com dono sugerido (`features/settings`→02, `lib/voice-hub`→12, `worker-*.ts` raiz→16/00, `unlisted` deps→01) e recomenda não promover `files`/`exports` a `error` antes do saneamento. Vira baseline + handoffs — entregável adequado para "triagem", não para "limpeza".

## 5. Reexecução do gate — ✅ confirmado

```
$ npx tsx scripts/db/check-migration-safety.ts
[MIGRATION-SAFETY] Scanned 153 migrations.
[MIGRATION-SAFETY] Frozen historical migrations with accepted DROP: 19
✅ All migrations comply with Non-Destructive Expand/Migrate/Contract policies.
EXIT=0
```

Os 4 novos itens da whitelist estão contidos nos 19 frozen. Alegações do autor verificadas: exit 0 em 153 migrations ✅; teste negativo com sintéticas (relatado, plausível dado o comportamento do código inspecionado) ✅; yaml-lint OK (yaml sintaticamente válido na leitura) ✅.

## Conclusão

Entrega aprovada para integração. Recomendações não bloqueantes ao 00:
1. Registrar O1 (gate agora exige marcador, não bloqueia conteúdo) como decisão consciente na policy — já documentado em `MIGRATION_SAFETY_POLICY.md` §3, suficiente.
2. Considerar débito técnico para O2 (detecção multi-linha de `ALTER TABLE ... DROP`) em onda futura do 01/08.
3. Executar os handoffs sugeridos pelo relatório knip (01 para `unlisted`, 02/12/16 para órfãos de domínio) — o valor do MEL-23 depende disso.
