Auditor (Agente 09): Silas
Runtime da Auditoria (Devin/Claude/etc): Claude (sessão cloud, distinta dos autores)
Agente Avaliado (ID): 08 Dora — `retentionPurge` por tenant (RLS), falhas visíveis e matriz de retenção (DEM-20261211-008, B-13) — PR #779 (draft)
Runtime do Avaliado: não informado (commit com autor "Claude")
Onda/Branch: agente/08-retention-matrix → main
Hash/Commit Auditado: dd23372daa342fd57a130e6a7b5281814efd1b91 (1 commit; merge-base 00d0a6cf8; 4 arquivos, +466/−137). Head lido pela API no início e no fim da auditoria: o mesmo. A `main` atual é 7f34e45d4.
Parecer: APROVADO (com ressalva de CI: o único passo vermelho é "Verify AI" por cota externa do Groq)

## Arquivos auditados (sha256, 16 primeiros hex)
- `src/shared/services/retentionPurge.service.ts` — 3e749c123ef97f27
- `tests/unit/services/retention-purge-load.test.ts` — a63f36aa100a78af
- `docs/lgpd/MATRIZ_RETENCAO.md` (novo) — eead2ff8329ccf65
- `.agents/handoffs/onda-consolidacao-567/08-para-23-agendar-retention-purge.md` (novo) — 293a62c39fe401e5

## Verificações de Gate
- [x] Escopo: um serviço que **nenhum código de produção chama** (só testes), sua cobertura, uma matriz documental e um handoff. Nenhum agendamento, schema ou migration; nenhum prazo novo entra em vigor (90 d `AILog` e 60 d logs de sync já estavam no código).
- [x] Mérito RLS: antes, `findMany`/`deleteMany` rodavam fora de contexto de tenant e, com `FORCE ROW LEVEL SECURITY` em `AILog`/`ExternalCrmSyncLog`, o purge era um no-op silencioso. Agora a listagem de organizações usa `bypassRls` só sobre `Organization` (que está em `BYPASS_RLS_ALLOWED_MODELS`) e cada tabela é apagada dentro de `requestContext.run({ tenantId })`, com `organizationId` também no `where` do `findMany` e do `deleteMany`. Dado de tenant nunca é tocado sob bypass.
- [x] Mérito falhas: cada tabela de cada organização tem `try/catch` próprio; falhas voltam em `failures` (com `organizationId: null` para falha na listagem) e o log sai como "COM FALHAS" em vez de "concluído com sucesso".
- [x] `auditLogDays`/`cutoffDates.auditLog` removidos: o corte não era usado em nenhum `DELETE` e `AuditLog` é append-only por trigger. Conferi com `git grep`: nenhum consumidor fora do próprio serviço e dos testes.
- [x] Segurança/LGPD: a matriz marca prazos novos como "A VALIDAR" e escreve "SEM PROPOSTA" onde não há fonte; não inventa prazo. Varredura do diff (CPF, e-mail, telefone, chave): nada encontrado; fixtures sintéticas.
- [x] Testes: `vitest.unit.config.ts tests/unit/services/retention-purge-load.test.ts` — 10 passam (sucesso, falha por tabela, falha na listagem, A/B com banco falso que simula RLS, `bypassRls` só na listagem, purge sob `tenantId`).

## CI do SHA (check-runs `filter=latest`)
- `Central Birth Hub 360 / application gate`: failure **só no passo 28 "Verify AI"**: `Groq: HTTP 429: Rate limit reached … tokens per day` (cota externa, não defeito do PR). Lint, format, type check, arquitetura, OpenAPI, RLS, **unit (1132 arquivos)**, relatório de cobertura por domínio (todos os pisos ✓), AI resilience, migrations, **integração (123 arquivos)**, build, smoke e **E2E** passaram no mesmo job.
- `build`: failure só por consolidar o `application gate`.
- Verdes: SonarQube, SonarCloud, Schemathesis, Trivy (3), CodeQL (3), Semgrep, secret scan, dependency review (2), `validate-agent-rules`, RLS, SBOM, Visual Regression e Gate, Frontend bundle budget.

## Achados e Pendências
Nenhum achado OBRIGATÓRIO.

### OPCIONAL
- **O-1** NÃO EXECUTADO por mim nem pelo autor: o purge contra Postgres real com RLS. Os testes usam banco falso que simula a RLS. Antes do agendamento (handoff 08→23), incluir um teste de integração A/B em Postgres que prove que o purge sob o tenant A apaga só linhas de A.
- **O-2** `BitrixSyncLog` também tem `ENABLE` + `FORCE ROW LEVEL SECURITY` (migration `20260810000100_bitrix_sync_log_rls`), mas o serviço e a matriz citam só `AILog` e `ExternalCrmSyncLog` como afetadas pelo no-op. A correção já cobre as três; vale ajustar o texto.
- **O-3** O primeiro ciclo após o agendamento apagará de uma vez todo o acúmulo acima de 90/60 dias (o próprio autor aponta). O handoff ao 23 deveria pedir medição do volume e, se for grande, um `batchSize`/pausa conservadores no primeiro run.

### DECISÃO HUMANA
- **D-1 (Marcelo/controlador)** Retenção de voz: o ROPA diz 90 dias e `inventario-dados.md`/`storage.ts` dizem 7 anos. As três fontes conflitam; decidir qual vale.
- **D-2 (Marcelo/controlador)** Demais prazos marcados "A VALIDAR"/"SEM PROPOSTA" na seção 4 da matriz (`AuditLog`, `SwarmAuditLog`, `Session`/`Verification`, `Contact` inativo, corpo de mensagens e transcrições, `DataSubjectRequest`, `AILog` com `organizationId` nulo).
- **D-3** O commit registra exceção de propriedade ("autorizado pelo 00 por ordem do Marcelo") para `retentionPurge.service.ts`, sem dono na matriz. NÃO VERIFICÁVEL por mim (autorização fora do repositório). A revisão de Olavo (15) e Íris (07) sobre a matriz não foi feita, segundo o próprio autor.

## Decisão
**APROVADO** (commit dd23372daa342fd57a130e6a7b5281814efd1b91): o purge passa a funcionar sob RLS sem expor dado de tenant a bypass, falhas ficam visíveis, o corte fictício de `AuditLog` sai, e a matriz não cria prazo. CI verde em todos os passos de código; o único vermelho é a cota diária do Groq no "Verify AI".

- Ressalva: o gate está formalmente vermelho (Groq 429). Não atesta execução contra Postgres real. Qualquer alteração depois deste SHA invalida a aprovação. Não autoriza merge nem agendamento (exige ordem expressa do Marcelo).
