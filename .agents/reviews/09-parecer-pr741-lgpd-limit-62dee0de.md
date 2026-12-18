Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 08 Dora — sanear `?limit=` em `GET /api/lgpd/audit-logs` (ST101 pré-existente da main) — PR #741 (draft)
Runtime do Avaliado: não informado
Onda/Branch: agente/08-lgpd-limit-clamp → main
Hash/Commit Auditado: 62dee0de9199cdd9785922adc7bbc7f904237667 (base main@3ca0d2eca; 1 commit; 2 arquivos, +44/−1)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/lgpd/lgpd.routes.ts` — dff44461f80c4f89
- `tests/unit/features/lgpd/lgpd.routes.test.ts` — fd932597104c464b

## Verificações de Gate
- [x] P1-P4: 1 linha de produção (`Math.min(clampQueryLimit(req.query.limit), 100)`) + import; reutiliza `clampQueryLimit` de `src/shared/http/queryLimit.ts` (sem duplicar, §34). O teto histórico de 100 da rota é preservado (o helper limita em 200).
- [x] Propriedade: `verify:ownership` OK. Exceção registrada no commit ("rota LGPD sem dono explícito na matriz (dono HTTP: agente 22); autorizado pelo 00 por ordem do Marcelo").
- [x] Segurança/Tenancy: `where: { tenantId: organizationId }` com tenant do usuário autenticado, intocado; `requireRole(['ADMIN','GESTOR'])` intocado.
- [x] Evidências: reproduzidas por mim.

## Evidências reproduzidas (auditor)
- `vitest.unit.config.ts tests/unit/features/lgpd`: **6 arquivos, 42 testes passam**. `npx tsc --noEmit`: exit 0. `biome format`/`lint` nos 2 arquivos: sem erro. `verify:ownership`: OK.
- **Controle negativo (teste falha sem a correção):** restaurei `lgpd.routes.ts` da `main` mantendo o teste novo: **1 falha de 14** — `limit negativo (?limit=-5) → take 50` (o código antigo repassa `take: -5`). Os demais casos do `it.each` (zero, NaN, ausente, válido, >100) passam também no código antigo, como esperado (a regressão é só o negativo).
- **RBAC 403 sem tocar o banco** (pergunta do 00): o teste `VISUALIZADOR → 403` com `?limit=-5` afirma `auditLogFindMany` não chamado — passa; `requireRole` roda antes do handler.
- **Sonda minha em `clampQueryLimit` + teto 100** (valores de borda): o valor exato do fuzz (`-31064589335158673408`), `-0`, `''`, `NaN`, `Infinity`, `null`, `undefined`, objeto, array (`limit=5&limit=6`), `1e3`, `30.7`, `0x10`, ` 7`, dígito árabe e `99999999999999999999` → **sempre inteiro positivo ≤ 100** (negativos/inválidos → 50). Nota de comportamento (aceitável): `1e3` agora vira `1` (parseInt) e array de valores vira 50; antes `Number('1e3')` dava 1000→100.
- **Limite do teste:** unit com Prisma mockado; o "HTTP 500" real do Postgres com `take` negativo **não foi reproduzido** por mim (sem banco local). A correção evita enviar `take` negativo ao Prisma, o que o teste prova.
- **Schemathesis (pergunta do 00): NÃO VERIFICÁVEL neste SHA.** O workflow `api-schema-fuzz.yml` só dispara em PR por `paths:` (`src/features/**/routes/**`, `src/shared/**`, `docs/openapi.yaml`…) e `src/features/lgpd/lgpd.routes.ts` não casa; confirmei que **não há check/execução do Schemathesis neste SHA** (20 checks, nenhum Schemathesis). Logo "o job fica sem o ST101" não pôde ser provado por CI. Além disso, no job da `main` (`149519151956`, base 3ca0d2eca) o gate bloqueou por **3 ST101 em outras operações** (`GET /api/public/data-subject-request` → `{"ok":false,"error":"unavailable"}`, um POST público idêntico e um 500 "Worksheet name … cannot include any of the following characters" em sequência de documentos), **nenhuma delas é a rota deste PR** — portanto mesmo com `audit-logs` corrigido o job do fuzz seguirá vermelho enquanto esses 3 existirem (e o ST101 de `audit-logs` do job do #726 pode não repetir em toda semente). Pergunta aberta: acionar `workflow_dispatch` do fuzz neste branch ou incluir o caminho em `paths:` (decisão do 94/00).
- CI do SHA no fechamento: 20 checks, `application gate`, SonarQube, Visual Regression, CodeQL JS em andamento; sem falha concluída. Não atesto os pendentes. NÃO EXECUTADOS por mim: integration, e2e, build, `npm audit`.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** Teste de integração (HTTP + Postgres) para `?limit=-5` provaria o 200 real; hoje só unit com mock.
- **O-2** Considerar incluir `src/features/lgpd/**` (ou `src/features/**/*.routes.ts`) em `paths:` do workflow do fuzz — hoje mudanças em rotas fora de `**/routes/**` não disparam o fuzz.
- **O-3** O teto 100 poderia ser constante nomeada; irrelevante.
- **O-4** Outros 3 ST101 da main (acima) pedem donos: `public/data-subject-request` (500 "unavailable"), POST público irmão e nome de aba do Excel com caracteres inválidos (`documents`/export) — handoffs ao dono, não deste PR.

### DECISÃO HUMANA
Nenhuma.

## Decisão
**APROVADO** (commit 62dee0de9199cdd9785922adc7bbc7f904237667), restrito à correção do saneamento do `limit` nesta rota.

- Não atesta o job Schemathesis (não executado neste SHA; e há 3 outros ST101 bloqueantes na `main`) nem o CI pendente. Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
