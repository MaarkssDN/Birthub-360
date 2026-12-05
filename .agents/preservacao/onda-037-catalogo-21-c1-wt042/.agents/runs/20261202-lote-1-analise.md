# ANÁLISE — LOTE 1 (Segurança e LGPD P0) — 2026-12-02

- **Agente:** 99 — Vito (AppSec/SAST/Secret Scanning) — missão SOMENTE LEITURA
- **Base de todos os lotes:** `integracao/onda-025-main` @ `ca8662b68a`
- **Método:** análise por refs (`git cherry`, `merge-base`, `diff --stat`, `merge-tree --write-tree`, `patch-id` implícito via cherry), gitleaks 8.30.1 por range, `status --porcelain` das worktrees listadas, pareceres 09 em `.agents/reviews/`.
- **Lock:** `.agents/MISSAO_ATIVA-LOTE-1-ANALISE.md`

## 1. Tabela consolidada

| Branch | HEAD | commits novos (+) | já equivalentes (−) | arquivos | conflitos previstos (merge-tree) | parecer 09 | categoria | motivo |
|---|---|---|---|---|---|---|---|---|
| `onda-045/pend180-pii-auditlog-dlq` | `5e1c374a4e` | 3 | 0 | 6 (+298/−13) | nenhum | APROVADO_COM_RESSALVAS (leva3, `20261201-agente09-reauditoria-leva3-followups`) | **ENTRA** | Superset auditado de `pii-logs`: inclui fix do gap de class-instances apontado no parecer 991efe6 + correção de formato que reprovou `35382321` na leva2. Ressalvas não bloqueantes (9 arquivos same-as-base fora de formato; vitest indisponível no ambiente do auditor). |
| `onda-029/pii-logs` | `991efe6f83` | 1 | 0 | 6 (+261/−13) | nenhum | APROVADO COM RESSALVAS (`09-parecer-ONDA-029-991efe6`) | **FORA** | Duplicata superada: `pend180` contém o mesmo patch T03 **mais** o fix do gap de sanitização em instâncias de classe (ressalva nº 2 do próprio parecer) e o format fix. Manter as duas reintroduziria o gap. |
| `onda-015/pend186-mobile-security` | `dcd650838d` | 1 | 0 | 11 (+416/−9) | `src/features/bug-reports/bugReport.api.ts` (content) | APROVADO_COM_RESSALVAS (leva2-a, item 3) | **ENTRA** | Scrubbing PII/credenciais em bugReport/Sentry/PostHog + purge de tokens legados. Conflito trivial de merge (mesma região de regex tocada por PEND-171 formatting na base) — resolvível semanticamente. Dono: Agente 88 (src/mobile/security) + 84/85/89 adjacentes; missão PEND-186 autorizada. |
| `fix/mobile-p0-pend181-183` | `b818dbfa7d` | 2 | 0 | 14 (+513/−35) | nenhum | APROVADO_COM_RESSALVAS (leva2-c, item 1) | **ENTRA** (último grupo — lockfile) | Plugins Capacitor + contratos PEND-181/183. Toca `package.json`/`package-lock.json` → entra por último com `npm install`/`npm ci` validado. |
| `agente/50-dailyplan-idor-s50` | `a08e841a0c` | 1 | 0 | 5 (+635/−9) | `dailyPlanRoutes.ts`, `dailyPlan.service.ts` | nenhum | **FORA** | Superada pelo porte `notes-main` (`2e70165aa7`), que adapta o mesmo trabalho à base atual de main (POS4 já cobre `completeDailyPlanItem`) e adiciona cobertura de leitura de notas + tenancy de `leadId`. Worktree C: não pôde ser verificada (timeout de I/O) — registrado. |
| `agente/50-dailyplan-idor-notes-main` | `2e70165aa7` | 1 | 0 | 6 (+696/−14) | nenhum | nenhum | **ENTRA COM PARECER** | Porte para main do IDOR residual (notas/leitura/entityType/leadId). Conteúdo correto e cirúrgico; precisa de parecer 09 no SHA `2e70165aa7` antes de entrar. Risco de conflito par-a-par com `pend170` em `dailyPlan.service.ts` (ver §4). |
| `onda-027/pend170-bitrix-resolvers` | `9bddcecf90` | 1 | 0 | 9 (+449/−38) | nenhum | **APROVADO** (leva2-b, ref 3) | **ENTRA** | Resolução fail-closed de conexão multi-portal nos resolvedores Bitrix (PEND-170). Único APROVADO pleno do lote. Toca `dailyPlan.service.ts` — ver risco par-a-par com `notes-main`. |
| `onda-045/p0-seguranca` | `c6edaf20cc` | 1 | 0 | 2 (+18/−51) | `.trivyignore.yaml` (content) | nenhum | **FORA** | Remove apenas 10 waivers expirados — superada por `pend185` (remove todos os `expired_at: 2026-11-30` + AUDIT_WAIVERS) e por `res045-waivers-trivy` (37 remoções). Escopo parcial e mais antigo. |
| `onda-029/security-alerts` | `0b31100bb4` | 3 | 0 | 9 (+1044/−2076) | `pnpm-lock.yaml`, `src/features/notifications/templates/sanitizer.ts` | APROVADO_COM_RESSALVAS (leva2-a, item 5) | **ENTRA** (último grupo — lockfile) | SSRF em `cnpj.ts` (fetchWithTimeout + allowedHosts + 14 dígitos), ReDoS em sanitizers, bump otel auto-instrumentations + override `effect`. Worktree agora limpa (as mudanças soltas apontadas no parecer `8b9d305` foram commitadas em `a5cd8b9b`/`0b31100bb`). Toca `package.json` (dono Agente 00) + lockfiles → último, com npm validado. Conflito em `sanitizer.ts` e `pnpm-lock.yaml` a resolver no merge. |
| `agente/95-res045-dependabot-remediation` | `28a1898c45` | 1 | 0 | 4 (+1876/−4711) | `pnpm-lock.yaml` (content) | nenhum | **ENTRA COM PARECER** (último grupo — lockfile) | Remedia alertas Dependabot #111/#112/#118–#121 (otel sdk/exporter, react-router, overrides glob/minimatch). **Não é duplicata** de `security-alerts` (alertas/pacotes distintos), mas sobrepõe `package.json`/lockfiles → sequenciar depois de `security-alerts` e regenerar locks; conflito par-a-par provável. Sem worktree; análise só por ref. |
| `agente/99-res045-waivers-trivy` | `041b3aa349` | 1 | 0 | 1 (+24/−163) | `.trivyignore.yaml` (content) | nenhum | **FORA** | Duplicata do follow-up de waivers já contido em `pend185` (mesma remoção dos 37 expirados). Único delta: statements mais ricas nos 3 waivers `picomatch` ativos — candidato a harvest manual, não a merge. Não atualiza `AUDIT_WAIVERS.md` (fonte de verdade ficaria inconsistente). |
| `agente/99-waivers-saneamento-20261201` | `081f2c795d` | 1 | 0 | 4 (+147/−87) | `.github/workflows/ci.yml`, `dependency-review.yml` (content) | nenhum | **ENTRA COM PARECER** | Fecha exatamente a pendência deixada por `pend185`: remove entradas obsoletas de "Waivers ativos" em `AUDIT_WAIVERS.md` e sincroniza `allow-ghsas` nos 2 workflows. Depende semanticamente de `pend185` (ou estado equivalente do `.trivyignore.yaml`) → integrar depois dele. Conflitos de workflow a resolver. |
| `onda-016/pend185-compose-secrets` | `4fdf2bdbe8` | 5 | 0 | 13 (+355/−210) | `.trivyignore.yaml` (content) | APROVADO_COM_RESSALVAS (leva3, item `4fdf2bdbe8`) | **ENTRA** | Segredos fail-closed nos composes + TLS Postgres runtime + Trivy bloqueante no docker-publish + remoção dos waivers expirados. Dono: Agente 93 (compose/docker) + 94 (workflow). Ressalva: fechamento formal de Waivers/allow-ghsas pendente → coberto por `waivers-saneamento`. |

## 2. Varredura de segurança (gitleaks 8.30.1, range `ca8662b68a..<branch>`)

**Todas as 13 branches: `no leaks found`.** Nenhum segredo introduzido.

PII em fixtures/seeds: nenhuma branch adiciona arquivos de fixtures/seeds/dumps. Os testes novos contêm PII **sintética intencional** (CPF/e-mail/telefone de exemplo em `auditSanitizer.test.ts`, `sentryScrub.test.ts`, `posthogSanitize.test.ts`, `dailyPlan*.test.ts`) — padrão correto, sem dados reais.

Worktrees (somente `status --porcelain`, sem conteúdo):
- Limpas (0 alterações): `onda-045-pend180`, `onda-029-pii-logs`, `onda-015-pend186`, `agente81-mobile-p0`, `wt-50-dailyplan-main`, `onda-027-pend170`, `onda-045-p0`, `onda-029-security-alerts`, `agente-99-waivers-saneamento-20261201`, `onda-016-pend185`.
- **Não verificada:** `C:/Github/Birthub-360-worktrees/squads/squad-50/wt-50-dailyplan` (branch `agente/50-dailyplan-idor-s50`) — `git status` excedeu ~10 min sem resposta (I/O do junction C:→D: no SSD USB). Sem evidência de sujeira; registrar para o Agente 00.
- SEM WORKTREE: `agente/95-res045-dependabot-remediation`, `agente/99-res045-waivers-trivy` — analisadas só por ref, conforme regra.

## 3. Duplicatas resolvidas no lote

| Par | Escolhida | Descartada | Justificativa |
|---|---|---|---|
| `pend180-pii-auditlog-dlq` × `pii-logs` | **pend180** (`5e1c374a4e`) | `pii-logs` | pend180 = T03 + fix do gap class-instance (ressalva do parecer) + format fix que reverteu o REPROVADO da leva2. Estritamente superior e mais recente. |
| `dailyplan-idor-s50` × `dailyplan-idor-notes-main` | **notes-main** (`2e70165aa7`) | `s50` | notes-main é o porte oficial do mesmo trabalho para a base de main (merge-base `45b8e16e` vs `1960064d`), sem conflitos, com testes próprios. s50 conflita na base atual e cobre superfície já tratada pelo POS4. |
| `security-alerts` × `res045-dependabot` | **ambas ENTRA COM PARECER**, sequenciais | — | Não são duplicatas: alertas Dependabot distintos (#111–#121 vs effect/otel-instrumentation-http do PEND-179). Sobreposição só em manifests/locks → `security-alerts` primeiro, `res045` depois com locks regenerados. |
| `p0-seguranca` × `res045-waivers-trivy` × (follow-up de) `pend185` | **pend185** (`4fdf2bdbe8`) | `p0-seguranca`, `res045-waivers-trivy` | Três branches fazem saneamento de waivers expirados. pend185 tem parecer APROVADO_COM_RESSALVAS e é o mais completo (compose secrets + Trivy + remoção de todos os expirados + histórico em AUDIT_WAIVERS). `res045-waivers-trivy` é duplicata funcional sem atualização do AUDIT_WAIVERS; `p0-seguranca` é a versão parcial (10 de 37). Harvest opcional: statements enriquecidas dos 3 waivers picomatch de `res045-waivers-trivy`. |

## 4. Ordem proposta de integração no lote

Dependências primeiro; lockfiles por último; `waivers-saneamento` após `pend185`.

1. `onda-027/pend170-bitrix-resolvers` (APROVADO, sem lockfile)
2. `onda-045/pend180-pii-auditlog-dlq` (APROVADO_COM_RESSALVAS)
3. `onda-015/pend186-mobile-security` (APROVADO_COM_RESSALVAS; resolver conflito trivial em `bugReport.api.ts`)
4. `agente/50-dailyplan-idor-notes-main` — **após parecer 09**; atenção ao conflito par-a-par com item 1 em `dailyPlan.service.ts` (sugerido: pend170 → notes-main, rebase/resolve se necessário)
5. `onda-016/pend185-compose-secrets` (APROVADO_COM_RESSALVAS; resolver `.trivyignore.yaml`)
6. `agente/99-waivers-saneamento-20261201` — **após parecer 09**; só depois do item 5 (fecha a pendência formal dele); resolver `ci.yml`/`dependency-review.yml`
7. `onda-029/security-alerts` (APROVADO_COM_RESSALVAS; **lockfile** — npm validado; resolver `sanitizer.ts`/`pnpm-lock.yaml`)
8. `fix/mobile-p0-pend181-183` (APROVADO_COM_RESSALVAS; **lockfile** — npm validado)
9. `agente/95-res045-dependabot-remediation` — **após parecer 09**; **lockfile** — regenerar locks sobre o resultado do item 7; conflito par-a-par provável em `package.json`/`pnpm-workspace.yaml`

## 5. Riscos

- **Tenancy/IDOR:** `notes-main` e `pend170` tocam `dailyPlan.service.ts`/rotas Bitrix — ambos fail-closed, mas a ordem importa; após mergear um, revalidar o outro (testes `dailyPlan*`). Donos a consultar: **50 — Atlas** (Bitrix), **07 — Íris** (LGPD) para o par PII.
- **LGPD:** `pend180` é o saneamento canônico de AuditLog/DLQ — entra antes de qualquer outro lote que toque logs; PII já persistida NÃO é sanitizada retroativamente (registrado no parecer — escopo de onda futura, dono 07/08).
- **Segredos/compose:** `pend185` muda `docker-compose*.yml`, `.env.example`, `docker/postgres/*` e workflow `docker-publish.yml` — dono **93 — Max**/**94 — Tess**; validar que nenhum valor real de segredo entrou (gitleaks limpo; `.env.example` só placeholders — verificado no diff).
- **Contratos/manifests:** três branches de lockfile (`security-alerts`, `mobile-p0`, `res045-dependabot`) — `package.json` é propriedade do **Agente 00**; merges devem ser sequenciais com `npm install` + `npm ci` limpo e `npm audit` reexecutado. `pnpm-lock.yaml`/`pnpm-workspace.yaml` são espelhos legados (skip-files do gate) mas divergem — risco de drift.
- **CI/gates:** `waivers-saneamento` altera `allow-ghsas` dos workflows de dependency-review — após entrar, PRs que tocam deps waivadas devem ser revalidados; dono **94 — Tess** + **99 — Vito**.
- **Worktree não verificada:** `wt-50-dailyplan` (C:) — possível trabalho não commitado invisível; Agente 00 deve verificar antes de qualquer ação sobre `s50`.
- **Sem parecer 09 (bloqueio de entrada):** `notes-main` (`2e70165aa7`), `waivers-saneamento` (`081f2c795d`), `res045-dependabot` (`28a1898c45`) — ENTRA COM PARECER; não mergear sem auditoria do SHA exato.

## 6. Consultas recomendadas

- **07 — Íris:** confirmar que `pend180` fecha V-01/V-02 da ONDA-009-T06 e registrar pendência de sanitização retroativa.
- **96 — Nera:** validar scrub de credenciais do `pend186` (Sentry/PostHog/bugReport) e o purge de tokens legados.
- **50 — Atlas:** validação funcional do IDOR de notas (`notes-main`) e fail-closed de resolvers (`pend170`).
- **93 — Max / 94 — Tess:** sanidade do `pend185` em staging antes do merge do workflow docker-publish.
- **00 — Astra:** decisão sobre harvest das statements picomatch de `res045-waivers-trivy` e verificação da worktree C: travada.

---
*Relatório gerado por Agente 99 — Vito, missão de análise somente-leitura. Nenhum commit, branch, merge ou escrita em worktree foi realizado.*
