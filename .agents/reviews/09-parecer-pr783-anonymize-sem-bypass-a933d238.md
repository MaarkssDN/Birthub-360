Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 08 Dora — anonimização automática de desqualificados lê `Lead` sob o tenant, sem bypass de RLS (B-10) — PR #783 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/08-anonymize-sem-bypass-lead → main
Hash/Commit Auditado: a933d238aa731183e50b388f293c86bece61a2d2 (1 commit; merge-base 00d0a6cf8; 3 arquivos, +432/−67). Head lido pela API no início e no fim da auditoria: o mesmo (último commit às 23:34 UTC de 11/12). A `main` atual é 7f34e45d4.
Parecer: APROVADO (com ressalva de CI: dois checks vermelhos, nenhum causado pelo PR — ver abaixo)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/crm/jobs/autoAnonymizeDisqualified.worker.ts` — 9170e6209cfc58ff
- `src/features/crm/jobs/__tests__/autoAnonymizeDisqualified.worker.test.ts` (novo) — baa7c89550e34f36
- `tests/integration/auto-anonymize-sweep-tenant-isolation.test.ts` (novo) — 66fb01ac55d22e32

## Verificações de Gate
- [x] Escopo: só o worker e seus testes; executa o handoff 13→08 do #780. Nenhum schema, migration ou allowlist tocado.
- [x] Mérito RLS: o bypass cobre só `prisma.organization.findMany({ select: { id } })`. Para cada organização, `Lead` e `Contact` são lidos dentro de `requestContext.run({ tenantId })`, com `organizationId` explícito no `where` de `Lead`. `Lead` não é mais lido sob bypass neste worker.
- [x] Critério inalterado: `status = Negocios_Perdidos`, `updatedAt <= 90 dias`, pula lead sem contato e contato já anonimizado. A string literal antiga foi trocada pela constante `ANONYMIZED_CONTACT_NAME`, que conferi ter o mesmo valor (`dataSubjectErasure.service.ts:35`).
- [x] Falhas: erro numa organização vai para `failedOrganizationIds` e não interrompe as demais; erro na listagem de organizações propaga (o job falha e o BullMQ/DLQ tratam, como antes). Retorno aditivo.
- [x] Testes: `vitest.unit.config.ts src/features/crm/jobs tests/unit/bootstrap/workers.test.ts` — 9 passam (6 novos com Prisma falso que simula RLS: A/B sob o próprio tenant, nada de A no escopo de B, falha em A não impede B, idempotência, falha na listagem). Integração nova com dois tenants reais: verde no CI.

## CI do SHA (check-runs `filter=latest`)
- `Central Birth Hub 360 / application gate`: failure **só no passo 28 "Verify AI"**: `Groq: HTTP 429 … tokens per day` (cota externa). No mesmo job passaram lint, format, type check, arquitetura, RLS, **unit (1133 arquivos)**, **integração (124 arquivos, inclui `auto-anonymize-sweep-tenant-isolation`)**, build, smoke e E2E.
- `build`: failure só por consolidar o `application gate`.
- **`Critical endpoint latency (k6)`: failure** — estourou só o `p(99)<800ms` de `leads_list` (máx. 2,06 s) e `companies_list` (máx. 982 ms); p95 ficou em 40 ms e 29 ms, contra limite de 500 ms; 0% de erro. Este PR não toca essas rotas (só um job agendado) e o mesmo workflow também falhou na `main` b196584f7 (run 48891529047). Leio como variação de latência do runner, não como regressão do PR.
- Demais checks (SonarQube, Schemathesis, Trivy, CodeQL, Semgrep, secret scan, dependency review, SBOM, Visual Regression, bundle budget, governança): verdes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1 (ordem de integração)** O teste de inventário do #780 lista este worker em `EXPECTED_LEAD_BYPASS_CALLERS`. Quem entrar por último na `main` (este PR ou o #780) precisa tirar `autoAnonymizeDisqualified.worker.ts` da lista. O autor já registrou isso.
- **O-2** Antes, qualquer erro fazia o job falhar (e ir para a DLQ na última tentativa). Agora uma organização falhando só gera log de erro e o job termina com sucesso. Considerar métrica ou alerta sobre `failedOrganizationIds`, para que uma falha persistente não fique invisível.
- **O-3** `catch (err: any)` repete o padrão antigo; `unknown` seria mais seguro (não bloqueia).

### DECISÃO HUMANA
- **D-1 (Marcelo)** Mudança de comportamento: o limite de 100 leads por rodada passa a valer **por organização**, não no total. Uma rodada pode anonimizar mais de 100 titulares. O critério de quem é anonimizado não muda.

## Decisão
**APROVADO** (commit a933d238aa731183e50b388f293c86bece61a2d2): o worker deixa de ler `Lead` sob bypass, mantém o critério e a idempotência, isola falhas por tenant e tem prova A/B em unit e em Postgres real (CI). Os dois vermelhos não vêm do PR: Groq 429 no "Verify AI" e p99 do k6 em rotas que o PR não toca (também vermelho na `main`).

- Ressalva: dois checks formalmente vermelhos. Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
