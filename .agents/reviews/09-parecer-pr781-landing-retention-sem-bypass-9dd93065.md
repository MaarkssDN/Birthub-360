Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 40 Ravi — `landingLeadRetention` lê `Lead` por tenant, sem bypass de RLS (B-10) — PR #781 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/40-landing-retention-sem-bypass → main
Hash/Commit Auditado: 9dd930656183a23df1dec2ba76d9fbb0acb9c9d3 (1 commit; merge-base 00d0a6cf8; 3 arquivos, +275/−66). Head lido pela API no início e no fim da auditoria: o mesmo (último commit às 23:32 UTC de 11/12). A `main` atual é 7f34e45d4.
Parecer: APROVADO (com ressalva de CI: o único passo vermelho é "Verify AI" por cota externa do Groq)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/features/lgpd/jobs/landingLeadRetention.worker.ts` — a3c1907a2a60b14e
- `tests/unit/features/lgpd/landingLeadRetention.worker.test.ts` — abb5fdac63c90c68
- `tests/integration/landing-lead-retention-sweep.test.ts` — 3cba82f0cfbf87f8

## Verificações de Gate
- [x] Escopo: só o worker do dono (40) e seus testes; executa o handoff 13→40 do #780. Nenhum schema, migration ou allowlist tocado.
- [x] Mérito RLS: o bypass passa a cobrir só `prisma.organization.findMany({ select: { id } })` (`Organization` está em `BYPASS_RLS_ALLOWED_MODELS`). Busca de leads elegíveis, leitura do contato, guarda `activeOtherLead` e `eraseDataSubject` rodam dentro de `requestContext.run({ tenantId })`, com `organizationId` explícito no `where` da busca. `Lead` não é mais lido sob bypass neste worker.
- [x] Critério de retenção inalterado: `source = landing_360`, `status = Lead_Recebido`, `updatedAt <= 90 dias`, mesma guarda de contato com outro lead ativo, mesmo atalho para contato já anonimizado.
- [x] Isolamento de falha: erro numa organização é logado, conta em `failedOrganizations` e não aborta as demais; erro na listagem de organizações continua propagando (o job falha e cai na DLQ como antes).
- [x] Testes: unit 4/4 passam (bypass só na listagem, A/B sem vazamento, falha em A não impede B, erro na descoberta propaga). Integração nova com dois tenants sintéticos em Postgres real: verde no CI.

## CI do SHA (check-runs `filter=latest`, run 48898730463, tentativa 1)
- `Central Birth Hub 360 / application gate`: failure **só no passo 28 "Verify AI"**: `Groq: HTTP 429 … tokens per day` (cota externa). No mesmo job passaram lint, format, type check, arquitetura, RLS, **unit com cobertura (1132 arquivos, 9801 testes)**, **integração (123 arquivos, 856 testes, inclui `landing-lead-retention-sweep`)**, build, smoke e E2E. Não reproduzi neste SHA a falha de limite de cobertura citada para o #781 numa rodada anterior: aqui o passo de unit passou.
- `build`: failure só por consolidar o `application gate`.
- Demais checks (SonarQube, Schemathesis, Trivy, CodeQL, Semgrep, secret scan, dependency review, SBOM, Visual Regression, bundle budget, governança): verdes.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1 (ordem de integração)** O teste de inventário `bypass-rls-lead-ailog-inventory.test.ts` do #780 lista este worker em `EXPECTED_LEAD_BYPASS_CALLERS`. Quem entrar por último na `main` (este PR ou o #780) precisa tirar `landingLeadRetention.worker.ts` da lista, senão aquele teste quebra. O autor já registrou isso.
- **O-2** `failedOrganizations > 0` só gera log; o job termina com sucesso. Considerar uma métrica ou alerta, para que uma organização falhando toda noite não passe despercebida.
- **O-3** `catch (err: any)` repete o padrão antigo do arquivo; `unknown` seria mais seguro (não bloqueia).

### DECISÃO HUMANA
- **D-1 (Marcelo)** Mudança de comportamento: o lote de 100 (`BATCH_SIZE`) passa a valer **por organização**, não para a varredura inteira. Uma rodada pode anonimizar mais de 100 titulares no total. O critério de quem é anonimizado não muda, só quantos por noite.

## Decisão
**APROVADO** (commit 9dd930656183a23df1dec2ba76d9fbb0acb9c9d3): o worker deixa de ler `Lead` sob bypass, mantém o critério de retenção, isola falhas por tenant e tem prova A/B em unit e em Postgres real (CI). O único vermelho do gate é a cota diária do Groq no "Verify AI".

- Ressalva: o gate está formalmente vermelho (Groq 429). Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge (exige ordem expressa do Marcelo).
