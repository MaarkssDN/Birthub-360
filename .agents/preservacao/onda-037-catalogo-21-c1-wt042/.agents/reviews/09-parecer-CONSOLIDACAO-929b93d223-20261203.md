# PARECER 09-SILAS — CONSOLIDAÇÃO / PR #567 · `integracao/consolidacao-final` @ `929b93d223`

Auditor: Agente 09 — Silas. **Runtime da Auditoria: Claude (mesma família do executor; DEC-H06 não atendida; exceção autorizada pelo humano em 2026-12-03).** Critérios não afrouxados.
SHA auditado: `929b93d223496888f11421e01501b21e9eb7322c`. Pais: `3970593f59` (delta verificado: **só `sonar-project.properties`**, 2 linhas — projectKey/organization; sem código). Base real: `origin/main` `057b25f44a`. Qualquer mudança após este hash invalida o parecer.
Evidências: `.agents/runs/20261203-evidencia-09-claude-consolidacao-3970593f59.md` (gates estáticos/unit/build — aplicáveis a `929b93d223` por delta só de config), `.agents/runs/20261203-evidencia-09-claude-integration-929b93d223.md` e `...-integration-3files-929b93d223.md`. Parecer anterior (BLOQUEADO, `3970593f59`): `09-parecer-CONSOLIDACAO-3970593f59-20261203.md`.

## Resultado dos gates
| Gate | Resultado |
|---|---|
| tsc 0 · lint 0 · hotspots 0 · lint:architecture 0 violações · coverage/baseline OK · security 40/40 · build 0 · gitleaks (2 falsos positivos já no `.gitleaksignore`) | verde em `3970593f59`; delta para `929b93d223` é só config Sonar |
| Unit completa (4 fatias, 1 worker) | **8.822 ok, 0 falhas, 1 pulado** (`3970593f59`) |
| **`test:integration` (Postgres 17 real, banco isolado `audit09_integ_test`, migrate deploy + bootstrap-app-role, Redis db 9, 1 worker) em `929b93d223`** | **EXIT 1 — 844 passaram, 10 FALHARAM, 4 puladas (407 arquivos)** |
| `test:e2e` | NÃO EXECUTADO (precisa app + browsers Playwright; não montei) |
| `npm audit` | 2 HIGH pré-existentes (tar, DOMPurify; mesmas versões na `origin/main`) |

## Falhas de integração (reproduzidas em isolamento, 2x; banco recriado limpo)
Baseline: os mesmos 4 arquivos que já existem na `origin/main` (`cadenceRun.worker`, `followUp.worker`, `cold-email-optout`, `emailReplyTracking`) **passam 21/21 na `origin/main`** (rodado 2x no mesmo banco/ambiente) ⇒ são **regressões da consolidação**, não preexistentes.
| # | Arquivo (testes) | Causa raiz (evidência) | Natureza |
|---|---|---|---|
| F1 | `cadenceRun.worker` (2), `followUp.worker` (2) | `WARN: Envio de WhatsApp bloqueado: fora do horário comercial permitido para o destinatário` — a flag `enforceBusinessWindow:true` (W1, `CadenceDispatchers.ts:249`, `followUp.worker.ts:78`) é correta e aprovada, mas os testes de integração **não fixam o relógio**; passam só dentro do horário comercial. Rodado às 23:50 (BRT) | defeito de teste (dependente de hora) |
| F2 | `cold-email-optout` (1), `emailReplyTracking` (1) | ONDA-022/P1-02 passou a **cifrar** `EmailMessage.fromEmail/toEmail/subject/body` (`encryptedModelFields.ts`); os testes fazem `findFirst({where:{toEmail:…}})` por igualdade → `null`. O próprio código documenta "nenhum código faz WHERE de igualdade sobre estes campos" | defeito de teste (desatualizado frente à cifra LGPD, que é correta) |
| F3 | `bitrix-webhook-inbound.consumer` (4 de 5) — arquivo **novo** (+355) | `Unique constraint failed on Lead_organizationId_bitrixLeadId_key` no `prisma.lead.create()` das fixtures: o 1º teste passa e os demais colidem (limpeza entre testes não remove o Lead). Com o `integration-setup.ts` da main o resultado é o mesmo | defeito de teste novo |
Nenhuma das 10 falhas indica defeito de produto; todas indicam **suíte de integração não atualizada/não validada** para as mudanças integradas — exatamente o que o CI deveria ter pegado.

## Achados
| # | Classe | Achado |
|---|---|---|
| O1 | **OBRIGATÓRIO** | `test:integration` vermelho (10 falhas, F1–F3) — gate do `AGENTS.md §28`/§32. Corrigir: (F1) fixar relógio/janela nos testes de cadência e follow-up (ou injetar horário comercial); (F2) buscar por `providerMessageId` ou comparar após `decrypt`; (F3) limpar `Lead` por `bitrixLeadId` em `afterEach`/ids únicos por teste |
| O2 | OBRIGATÓRIO | `validate-agent-rules` vermelho: branch `integracao/consolidacao-final` fora do padrão (`^agente/NN-` / `^integracao/onda-N`) — Tess/94 + 00 |
| O3 | OBRIGATÓRIO | `test:e2e` não executado por ninguém neste SHA; CI com jobs vermelhos por cota de artefatos (infra) |
| O4 | DECISÃO HUMANA | dependency review sem GHAS; aceitar os 2 HIGH pré-existentes ou PR de bump; CI vermelho por cota (exceção formal ou re-run) |
| O5 | OPCIONAL | `verify:ownership` sem handoff para `pnpm-workspace.yaml` |

## Decisão
**REPROVADO** para `929b93d223`. Código estático, unit completa, build e segredos estão verdes e o delta Sonar é inócuo; porém a suíte de integração real **falha em 10 testes de 5 arquivos que passam na main** (regressões de teste da consolidação, causas F1–F3 comprovadas) e há gates de governança/CI vermelhos. Pelo §40, falha de teste obrigatório não é aprovação.

Reabertura: corrigir F1–F3 (arquivos de teste — donos 03/04 e 56/44; `tests/integration/**`), reexecutar `test:integration` completo (posso rodar de novo no novo SHA em ~15 min com o banco isolado), resolver O2/O3/O4, e pedir nova revisão. Qualquer commit invalida este parecer.

Observações de método (para reprodução): rodei em C:, banco novo `audit09_integ_test` (dropado ao fim), `.env.test` local removido; Redis db 9 (chaves residuais inofensivas). O guard de `integration-setup.ts` exige "test" no nome do banco.

Este parecer não autoriza merge, push nem deploy.
