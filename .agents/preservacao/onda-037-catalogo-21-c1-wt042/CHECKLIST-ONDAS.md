# Checklist de Execução por Onda — Operação Global Birthub 360

Gerado em 2026-11-29 a partir dos relatórios consolidados em
`D:\PRESERVACAO\BIRTHUB360_OPERACAO_GLOBAL_CONSOLIDACAO_E_EXECUCAO\32-ONDAS-DE-EXECUCAO\`
cruzados com verificação do estado real do repositório `D:\Github\Birthub-360`
(git log, worktrees, branches, arquivos entregues).

## Legenda

- 🟢 **Cumprido** — tarefa executada e relatório entregue
- 🟡 **Precisa de melhoria / parcial** — executada com ressalvas, bloqueio parcial ou pendência de deliberação/integração
- 🔴 **Não feito / bloqueado** — não executada ou bloqueada por dependência externa

> Nota de verificação: status extraídos dos relatórios consolidados; pontos-chave
> foram conferidos no repo (commits `2f7feeaa2c`, `3516394b12`, `257428c5d2`,
> branches `onda-033-docker-hardening`, `onda-035/*`, worktrees, arquivos de
> documentação e pareceres do Agente 09 em `.agents/reviews/`).

---

## Sessões especiais (não-onda)

### Prompt Mestre — Agente 00 (`mighty-veil`)

| Item | Status | Evidência |
|---|---|---|
| Conduzir 17 ondas / 136 tarefas até homologação | 🟡 | Ondas 001–017 executadas; homologação global = **NÃO HOMOLOGADO** (ONDA-017-T08) |
| Fonte única de verdade em `D:\PRESERVACAO\...` | 🟢 | 35 artefatos-mestre + 32-ONDAS presentes e atualizados |
| Coordenação sem executar tarefas | 🟢 | Relatórios consolidados por onda emitidos |
| Atualizar `29-ESTADO-GLOBAL` / inventário de pendências | 🟡 | Atualizado, mas inventário ainda lista pendências abertas das ondas |

### PEND-140 — Preservação integral (`plume-fright`)

| Item | Status | Evidência |
|---|---|---|
| Manifesto SHA-256 do delta (368 arquivos) | 🟢 | `D:\PRESERVACAO\PEND140-DELTA-20261129\` existe |
| Commits temáticos por frente (sem merge/push) | 🟡 | ONDA-035 em execução: `onda-035/governanca-agents` (1 commit `faf96b0335`), `onda-035/integracoes-p0` (branch criada, 0 commits) |
| Triagem de segredos / quarentena | 🟡 | `PEND140-SENSIVEIS-LOCAL` referenciado; `SEGREDOS-BLOQUEADOS.csv` ainda não emitido |
| Relatório consolidado ONDA-035 + MAPA-COMMITS.csv | 🔴 | Não existe ainda — sessão em andamento |

### Preservar trabalho não commitado (`unleashed-eggplant`)

| Item | Status | Evidência |
|---|---|---|
| Preservar working tree (81 M + 1 ??) sem perda | 🟢 | Manifesto PEND140-DELTA gerado com cópias fiéis + patches |
| Commits temáticos por domínio | 🟡 | Em curso via ONDA-035 |

### Agente 09 — revisões independentes (`expensive-reader`)

| Item | Status | Evidência |
|---|---|---|
| Pareceres em `.agents/reviews/` | 🟢 | 8 pareceres ONDA confirmados: 001, 002 (×2), 003, 008, 009, 017 + amostras |
| Pendências que exigem auditor real fora do executor | 🟡 | ONDA-018-T07 e ONDA-019-T06 ficaram como AUTO-AVALIAÇÃO — auditoria real ainda pendente |

---

## ONDA-001 — Fechamento da Desmobilização Git

Sessão: `delicate-quasar` (+ `mighty-porkpie` em `D:\`) · Relatório: `RELATORIO-CONSOLIDADO-ONDA-001.md` · Parecer 09: **APROVADO**

| # | Tarefa | Agente | Status | Verificação |
|---|---|---|---|---|
| T01 | Fase B — remoção de worktrees | 00-Astra | 🟢 | 38 remoções, zero falhas; hoje `git worktree list` = 122 (novas waves recriaram) |
| T02 | Revisar WT-042 | 101-Rafael | 🟢 | Classificado como wipe (0 bytes), sem trabalho real |
| T03 | Inventariar 8 worktrees órfãs | 101-Rafael | 🟢 | Todas DESCARTAR; remoção física aguarda deliberação |
| T04 | Converter stash a6cbe11 em preservação | 12-Vera | 🔴 | **BLOQUEADA (D-E)** — stash ainda presente (`stash@{0}`); procedimento pronto |
| T05 | Auditar "15 commits temáticos" | 09-Silas | 🟢 | Premissa refutada e documentada (snapshots d3ccc717/621edb38fd) |
| T06 | Reconciliar tags e bundles | 12-Vera | 🟢 | Refs `preservacao-20261127/*` confirmadas no repo |
| T07 | Upload Drive de 2 arquivos | 29-Lia | 🟢 | SHA-256 idênticos reportados |
| T08 | Varredura M/A das worktrees | 101-Rafael | 🟢 | 15 TRABALHO_REAL_PROVAVEL identificadas p/ resgate |

**Resumo:** 7🟢 · 0🟡 · 1🔴

## ONDA-002 — Destino das deleções + governança do checkout

Sessão: `sulky-castanet` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-002.md` · Parecer 09: APROVADO_COM_RESSALVAS

| # | Tarefa | Agente | Status | Verificação |
|---|---|---|---|---|
| T01 | Destino das 1.518 deleções + triagem M/?? | 94-Tess | 🟢 | Commit `2f7feeaa2c` confirmado (HEAD~2); triagem em `TRIAGEM-M-UNTRACKED-T01.csv` |
| T02 | Commitar governança documental | 00-Astra | 🟢 | Commit `3516394b12` confirmado; 2 PROTOCOLOs normativos excluídos (destino pendente) |
| T03 | Journal 24–28/11 | 00-Astra | 🟢 | `docs/orchestration/journal/00.md` existe |
| T04 | Reconciliar handoffs abertos | 00-Astra | 🟢 | `RECONCILIACAO-20261128.md` emitido |
| T05 | Homologar DEM-002 / escalar DEM-003 | 00-Astra | 🟢 | DEM-20261128-001/002 emitidos (aguardam humano) |
| T06 | Padronização de grafia | 39-Tina | 🔴 | **BLOQUEADA (D-U)** — depende de deliberação |
| T07 | Recopiar roadmap p/ `D:\Outros` | 39-Tina | 🟢 | SHA-256 idêntico reportado |
| T08 | Clone canônico / travar C:/F: | 90-Hélio | 🔴 | **BLOQUEADA (D-J)** — depende de deliberação |

**Resumo:** 6🟢 · 0🟡 · 2🔴

## ONDA-003 — CI: Schemathesis, SonarQube, CodeQL, E2E

Sessão: `candy-pulsar` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-003.md` · Parecer 09: APROVADO_COM_RESSALVAS

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Schemathesis fuzz | 04-Téo | 🟢 |
| T02 | SonarQube coverage/duplication | 99-Vito | 🟢 (gate PASSED: 86.2% cov, 0.7% dup) |
| T03 | Application gate + build | 111-Valentina | 🟢 (diagnóstico: flake, causa raiz) |
| T04 | CodeQL findings | 99-Vito | 🟢 (0 alerts no head; #4 corrigido) |
| T05 | E2E command-palette | 05-Luma | 🟢 |
| T06 | Baselines regressão visual | 05-Luma | 🟡 (14 PNGs reclassificados; ressalva registrada) |
| T07 | Re-auditoria Silas PR #549 | 09-Silas | 🟢 (`.agents/reviews/09-onda003-pr549-pos-correcao-19b7794f.md` confirmado) |
| T08 | Merge-readiness PR #549 | 01-Ória | 🟢 (veredito: NÃO merge — deliberação humana) |

**Resumo:** 7🟢 · 1🟡 · 0🔴

## ONDA-004 — Integração de splits de hotspots

Sessão: `valiant-brook` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-004.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Integrar splits hotspots Squad 30 | 31-Noa | 🔴 BLOQUEADA |
| T02 | Integrar splits Squads 40/43 | 41-Cadu | 🔴 BLOQUEADA |
| T03 | Integrar splits Squad 50 | 51-Bela | 🔴 BLOQUEADA |
| T04 | Integrar splits Squad 60 | 60-Aurora | 🔴 BLOQUEADA |
| T05 | Integrar splits Squad 70 | 70-Orion | 🔴 BLOQUEADA |
| T06 | Parecer Agente 09 (leva hotspots) | 09-Silas | 🔴 BLOQUEADA (sem leva auditável) |
| T07 | Promover `integracao/onda-8` | 94-Tess | 🔴 BLOQUEADA (sem autorização) |
| T08 | Fast-forward main + push docs | 94-Tess | 🔴 BLOQUEADA (premissa desatualizada) |

**Resumo:** 0🟢 · 0🟡 · 8🔴 — onda inteira bloqueada por deliberações pendentes.

## ONDA-005 — Auditoria AOC + plano de execução

Sessão: `marmalade-syzygy` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-005.md` + `PLANO-EXECUCAO-ONDAS-AOC.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Auditoria commit e025618 | 09-Silas | 🟢 APROVADO_COM_RESSALVAS |
| T02 | Classificar 20 ondas AOC | 00-Astra | 🟢 |
| T03 | Plano execução ondas AOC | 100-Catarina | 🟢 |
| T04 | Checklist repo privado + segredos | 98-Safira | 🟢 |
| T05 | Revalidar "53 testes" | 104-Marina | 🟡 (premissa não reproduzível; baseline real: 44/44) |
| T06 | Homologação P0 AOC | 01-Ória | 🟢 HOMOLOGADO_COM_CONDIÇÕES |
| T07 | Varredura segredos no histórico | 99-Vito | 🟢 (0 segredos reais) |
| T08 | Prontidão AOC | 100-Catarina | 🟢 (NO-GO p/ novas ondas de código) |

**Resumo:** 7🟢 · 1🟡 · 0🔴

## ONDA-006 — Design System / Identidade Visual (L1–L10)

Sessão: `tricolor-melon` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-006.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Tokens L1–L2 | 33-Célia | 🟢 |
| T02 | Componentes L3 | 33-Célia | 🟢 |
| T03 | Superfícies L4 | 31-Noa | 🟢 |
| T04 | Motion L5 | 35-Mia | 🟢 |
| T05 | Brandbook L6 | 39-Tina | 🟡 (doc pronto; aguarda revisão humana) |
| T06 | Telas prioritárias | 38-Nara | 🟡 (implementada; aguarda aprovação visual) |
| T07 | QA visual + a11y | 34-Ari | 🟡 (a11y verde; QA visual bloqueado por ambiente) |
| T08 | Homologação/integracão | 01-Ória | 🟡 (parecer emitido; H1–H24 incompleta) |

**Resumo:** 4🟢 · 4🟡 · 0🔴

## ONDA-007 — Ambiente local, Docker, OmniRoute, preflight

Sessão: `chocolate-promise` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-007.md` — veredito NO-GO/PARCIAL

| # | Tarefa | Agente | Status | Evidência |
|---|---|---|---|---|
| T01 | Runbook exclusão Defender + subida | 93-Max | 🟡 | `docs/deploy/RUNBOOK-DEFENDER-EXCLUSAO-E-SUBIDA-LOCAL.md` existe; exclusão não executada (admin) |
| T02 | Smoke test ambiente completo | 02-Bento | 🔴 | BLOQUEADA (Docker/portas fora) |
| T03 | OmniRoute integração | 70-Orion | 🔴 | BLOQUEADA (`api_keys`=0, `/v1/*`=401 — D-R pendente) |
| T04 | Doc risco Docker 2375 | 98-Safira | 🟡 | `docs/security/DOCKER_API_2375_RISCO_E_MITIGACAO.md` existe; PEND-027 aberta |
| T05 | Preflight Windows checklist | 02-Bento | 🟢 | `docs/operations/PREFLIGHT-AMBIENTE-WINDOWS.md` existe |
| T06 | Inventário skills/MCPs | 00-Astra | 🟢 | Inventário completo emitido |
| T07 | Health check containers/IA | 17-Remo | 🟡 | OmniRoute ok; containers sem listener (Docker parado) |
| T08 | Relatório de prontidão | 90-Hélio | 🟢 | Consolidado emitido |

**Resumo:** 3🟢 · 3🟡 · 2🔴

## ONDA-008 — Gates de qualidade CI (integração, RLS, flakes, k6)

Sessão: `ambitious-opossum` · Relatório: `RELATORIO-CONSOLIDADO-ONDA008.md` · Parecer 09 emitido

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Gate test:integration via CI | 04-Téo | 🟢 |
| T02 | RLS/tenancy no CI | 13-Nilo | 🟢 |
| T03 | Eliminar flake unit timeouts | 02-Bento | 🟢 |
| T04 | k6 load baseline | 16-Cora | 🟢 (via CI) |
| T05 | Mapa cobertura por módulo | 03-Nina | 🟢 |
| T06 | Plano fechamento gaps | 01-Ória | 🟢 |
| T07 | Avaliar mutation testing | 03-Nina | 🟡 (piloto não executado — governança) |
| T08 | Quality status digest | 01-Ória | 🟢 |

**Resumo:** 7🟢 · 1🟡 · 0🔴

## ONDA-009 — Segurança: Docker 2375, repo privado, RLS, LGPD, secrets

Sessão: `possible-stove` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-009.md` · Parecer 09 emitido

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Plano fechamento Docker 2375 | 98-Safira | 🟢 (plano; execução humana pendente) |
| T02 | Auditor independente runtime distinto | 09-Silas | 🟡 (proposta pronta; DEC-H06 pendente) |
| T03 | Repo privado + secret scanning | 99-Vito | 🟡 (scanning ativo; repo segue PUBLIC) |
| T04 | Auditoria RLS cross-tenant | 13-Nilo | 🟡 (estático+unit 99/100; dinâmico bloqueado sem banco) |
| T05 | Recheck inventário LGPD B-13 | 07-Íris | 🟢 (`docs/lgpd/inventario-dados.md` §4 confirmado) |
| T06 | Sanitização PII logs/dumps | 08-Dora | 🟢 (6 vazamentos V-01..V-06 mapeados) |
| T07 | npm audit + trivy pré-gate | 99-Vito | 🟡 (npm ok; trivy indisponível — Docker parado) |
| T08 | Parecer segurança consolidado | 09-Silas | 🟢 (10 riscos residuais R-01..R-10) |

**Resumo:** 4🟢 · 4🟡 · 0🔴

## ONDA-010 — UX/Frontend: landing, auth, onboarding, dashboards, a11y

Sessão: `cyber-exception` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-010.md` + `PACOTE-APROVACAO-VISUAL/`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Auditoria landing | 36-Léo | 🟢 |
| T02 | Login/Auth WCAG | 34-Ari | 🟢 |
| T03 | Onboarding | 37-Suri | 🟢 |
| T04 | Dashboards/dataviz | 38-Nara | 🟡 (3 arquivos prod editados, sem commit) |
| T05 | App shell/estados | 31-Noa | 🟢 |
| T06 | Tokens/Aurora Glass | 33-Célia | 🟢 |
| T07 | Sweep WCAG axe-core | 34-Ari | 🟢 (via CI run 46196444714) |
| T08 | Pacote aprovação visual | 30-Violeta | 🟢 |

**Resumo:** 7🟢 · 1🟡 · 0🔴

## ONDA-011 — Backend: contratos, rate limit, filas, billing, N+1

Sessão: `bedecked-sidewalk` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-011.md` — onda de auditoria (sem correções por desenho)

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | OpenAPI×Zod×frontend | 21-Zara | 🟢 (PEND-047 → PARCIAL) |
| T02 | Rate limiting/quotas | 25-Tália | 🟢 (PEND-048 → PARCIAL) |
| T03 | BullMQ resiliência | 23-Pina | 🟢 (PEND-049 → PARCIAL) |
| T04 | Billing/entitlements | 26-Dália | 🟢 (PEND-050 → PARCIAL) |
| T05 | Importação/onboarding | 28-Milo | 🟢 (PEND-051 → PARCIAL) |
| T06 | Exports/webhooks HMAC | 29-Lia | 🟢 (PEND-052 → PARCIAL) |
| T07 | Query tuning/N+1 | 16-Cora | 🟢 (PEND-053 → PARCIAL) |
| T08 | Parecer consolidado | 20-Ciro | 🟢 |

**Resumo:** 8🟢 — diagnóstico completo; correções de código ficam para ondas seguintes.

## ONDA-012 — Integrações externas (Bitrix24, WhatsApp, e-mail, calendário, CNPJ)

Sessão: `whimsical-expansion` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-012.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Sync/webhooks Bitrix | 53-Vega | 🟢 (desvio de caminho documentado) |
| T02 | Batch/rate-limit Bitrix | 52-Lino | 🟢 |
| T03 | De-para campos Bitrix | 54-Rita | 🟢 |
| T04 | WhatsApp sessões/anti-ban | 56-Luna | 🟢 |
| T05 | E-mail SMTP/IMAP | 55-Ícaro | 🟢 |
| T06 | Calendário G/Outlook | 57-Nico | 🟢 |
| T07 | Enriquecimento CNPJ/ERP | 58-Elisa | 🟢 (desvio de escopo) |
| T08 | Reconciliação/drift | 59-Ruy | 🟢 |

**Achados críticos abertos:** `bitrixSyncStatus='syncing'` sem TTL; `detectBitrixLocalDrift` sem chamadores.
**Resumo:** 8🟢 (achados viraram pendências P1)

## ONDA-013 — Voz, telefonia e mensageria omnichannel

Sessão: `quill-samba` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-013.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Voice Hub UI | 65-Lena | 🟢 |
| T02 | STT/diarização | 63-Lira | 🟡 (streaming sem heartbeat; diarização = código morto) |
| T03 | Comandos de voz B-07 | 64-Tito | 🟡 (**B-07 permanece bloqueador** — guarda anti-simulação perdida no HEAD) |
| T04 | Gravação/armazenamento áudio | 62-Sol | 🟢 (retenção parcial) |
| T05 | Inbox unificado | 66-Kiko | 🟢 (**Inbox não existe** — decisão de produto pendente) |
| T06 | Templates/sanitização | 67-Teca | 🟡 (**P0**: regressão do sanitizer anti-PII — commit aprovado fora da branch; 15/18 testes falhando) |
| T07 | Notificações realtime | 68-Paco | 🟡 (WebSocket é casca; SSE ok; sem Web Push) |
| T08 | Opt-out/compliance canal | 69-Eli | 🟡 (STOP WhatsApp ignorado sem Lead aberto — P0) |

**Resumo:** 3🟢 · 5🟡 · 0🔴 — onda de auditoria com 3 achados P0 abertos.

## ONDA-014 — IA, autômoes e enxame

Sessão: `burly-wool` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-014.md` + RELATORIOS/

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Runtime do enxame | 71-Clara | 🟢 |
| T02 | Tool calling (B-08) | 72-Ada | 🟡 (B-08 PARCIAL/bloqueado — zero tools em produção; split-brain) |
| T03 | RAG/PgVector | 73-Numa | 🟡 (concluída c/ limitação; evals anexados) |
| T04 | Copiloto comercial | 74-Luca | 🟡 (ressalvas) |
| T05 | Resumo/sentimento | 75-Yara | 🔴 PARCIAL |
| T06 | Motor de autmações | 76-Dex | 🟡 (ressalvas) |
| T07 | Guardrails de IA | 77-Gaia | 🟡 (ressalvas) |
| T08 | FinOps/evals | 78-Oz | 🟡 (ressalvas) |

**Resumo:** 1🟢 · 6🟡 · 1🔴

## ONDA-015 — Mobile (Capacitor, Android, iOS, push, offline, segurança)

Sessão: `lively-sprint` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-015.md`

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Capacitor config/plugins | 81-Enzo | 🟡 (plugins JS não registrados nos nativos — gap P0) |
| T02 | Build Android/signing | 82-Davi | 🔴 BLOQUEADA (sem JDK/Android SDK na máquina) |
| T03 | Build iOS/provisioning | 83-Ceci | 🔴 PARCIAL/BLOQUEADA (sem macOS, sem DEVELOPMENT_TEAM) |
| T04 | Push e deep links | 84-Pia | 🔴 INCOMPLETO — PEND-081 não coberto (push inexistente end-to-end) |
| T05 | Offline-first/sync | 85-Bóris | 🟡 (outbox maduro mas regressão crítica: entregas anteriores ausentes) |
| T06 | Mobile UI/gestos | 86-Alana | 🟢 (auditoria) |
| T07 | Voz/contatos/áudio nativo | 87-Tomás | 🔴 PARCIAL/BLOQUEADA (só VoiceCommandWidget; resto usa Web Speech) |
| T08 | Segurança mobile | 88-Sasha | 🟡 (14 achados, 3 ALTAs: allowBackup, token em URL) |

**Resumo:** 1🟢 · 3🟡 · 4🔴

## ONDA-016 — Infra, SRE e segurança aplicada + release gate

Sessão: `bitter-astronomy` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-016.md` + docs auxiliares (AUTH-B03, BACKUP-DR, CHECKLIST-GO-PRODUCAO, IA-GAP, OBSERVABILIDADE)

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | IaC AWS | 91-Terra | 🟢 |
| T02 | Helm/K8s | 92-Kora | 🟢 |
| T03 | Docker builds/compose | 93-Max | 🟢 |
| T04 | CI/CD pipelines | 94-Tess | 🟢 |
| T05 | Observabilidade | 95-Íon | 🟢 |
| T06 | Auth/sessões B-03 | 96-Nera | 🟡 PARCIAL (mitigado; SessionService pendente de decisão) |
| T07 | Backup/DR drill | 19-Bruno | 🟡 PARCIAL (bloqueio formal documentado; drill real impossível) |
| T08 | Release readiness gate | 100-Catarina | 🟡 PARCIAL — **NO-GO para produção** (C1–C8 pendentes) |

**Resumo:** 5🟢 · 3🟡 · 0🔴 — dependência "Ondas 001–015" não satisfeita.

## ONDA-017 — Auditoria global + homologação

Sessão: `rogue-offer` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-017.md` · Parecer 09 emitido

| # | Tarefa | Agente | Status |
|---|---|---|---|
| T01 | Auditoria leva Git/Preservação | 09-Silas | 🟢 (001 APROVADO_C/RESSALVAS; 002/004 SEM_EVIDENCIA) |
| T02 | Auditoria leva CI/Integração | 09-Silas | 🟢 |
| T03 | Auditoria leva Segurança/Qualidade | 09-Silas | 🟢 |
| T04 | Auditoria leva Produto/Backend/Int. | 09-Silas | 🟢 |
| T05 | Auditoria leva Mobile/Infra/IA | 09-Silas | 🟢 |
| T06 | Auditoria do AOC | 09-Silas | 🟢 (objeto `c2c5811` aprovado; integração bloqueada) |
| T07 | gc/prune e limpeza | 12-Vera | 🟢 (DECISÃO: manter congelado; proposta 4 fases) |
| T08 | Homologação global | 01-Ória | 🟢 (**NÃO HOMOLOGADO PARA GO-LIVE**) |

**Resumo:** 8🟢 — todas as auditorias executadas; veredito global negativo é o entregável.

## ONDA-033 — Recuperação de ambiente (health, RLS dinâmico, smoke, trivy, backup drill, OmniRoute)

Sessão: `vintage-aurora` · Relatório: `RELATORIO-CONSOLIDADO-ONDA-033.md` + 7 relatórios T01–T07 + `PREVOO-UNSHALLOW.md`

| # | Tarefa | Agente | Status | Evidência |
|---|---|---|---|---|
| T01 | Health check da stack | — | 🟢 GO | 6 containers dev verificados |
| T02 | Suíte RLS/tenancy dinâmica | — | 🟡 | 25/29 pass; 4 falhas de código + 1 known-issue |
| T03 | Smoke ambiente :3024 | — | 🟢 GO c/ ressalvas | Achado: tabela `FeatureFlag` inexistente (P2021) → pendência Squad 10 |
| T04 | Trivy FS + imagens | — | 🟡 | FS GO; imagens NO-GO c/ CVEs |
| T05 | PEND-185 Docker P0/P1 | — | 🟢 | Commit `257428c5d2` na branch `onda-033-docker-hardening` **confirmado** |
| T06 | Backup/restore drill real | — | 🟢 GO c/ ressalvas | pg_dump→pg_restore→integridade |
| T07 | OmniRoute `ollama-local` | — | 🟡 | Upstream OK; falta API key (D-R humana) |
| T08 | Consolidação | — | 🟢 | Consolidado emitido |

**Resumo:** 5🟢 · 3🟡 · 0🔴 — primeira onda com Docker/DB reais funcionando.

## ONDA-035 — Commits Temáticos de Preservação (PEND-140) — EM EXECUÇÃO

Sessão: `seasoned-nose` (hoje, 11:12) · Sem consolidado ainda · Branches confirmadas no repo

| # | Item | Status | Evidência |
|---|---|---|---|
| 1 | Worktree/branch `onda-035/integracoes-p0` | 🟡 | Branch criada em `2f7feeaa2c`, **0 commits** até agora |
| 2 | Worktree/branch `onda-035/governanca-agents` | 🟢 | Commit `faf96b0335` confirmado (docs .agents/.claude/orchestration + relatórios) |
| 3 | Tema `privacidade-whatsapp` | 🔴 | Não iniciado |
| 4 | Tema `saneamento-homologacao` | 🔴 | Não iniciado |
| 5 | Tema `security-suite` | 🔴 | Não iniciado |
| 6 | Tema `identidade-visual` | 🔴 | Não iniciado |
| 7 | Tema `mobile-pwa` | 🔴 | Não iniciado |
| 8 | Tema `testes-e-evidencias` | 🔴 | Não iniciado |
| 9 | Tema `misc-triagem` | 🔴 | Não iniciado |
| 10 | `SEGREDOS-BLOQUEADOS.csv` (gitleaks por tema) | 🔴 | Não emitido |
| 11 | `RELATORIO-CONSOLIDADO-ONDA-035.md` + `MAPA-COMMITS.csv` | 🔴 | Não existe — sessão possivelmente ainda ativa |
| 12 | Lock `.agents/MISSAO_ATIVA-ONDA-035.md` | 🔴 | Não encontrado (há locks de outras ondas) |

**Resumo:** 1🟢 · 1🟡 · 10🔴 — onda recém-iniciada; 2/9 temas com branch criada, 1 com commit.

---

## Quadro-resumo

| Onda | 🟢 | 🟡 | 🔴 | Veredito |
|---|---|---|---|---|
| ONDA-001 | 7 | 0 | 1 | Substancialmente concluída (D-E pendente) |
| ONDA-002 | 6 | 0 | 2 | Maioria concluída (D-U, D-J pendentes) |
| ONDA-003 | 7 | 1 | 0 | Concluída; merge aguarda deliberação |
| ONDA-004 | 0 | 0 | 8 | **Totalmente bloqueada** |
| ONDA-005 | 7 | 1 | 0 | Concluída (NO-GO p/ novas ondas de código) |
| ONDA-006 | 4 | 4 | 0 | Parcial — aguarda aprovação visual humana |
| ONDA-007 | 3 | 3 | 2 | NO-GO ambiente (Docker/Defender/OmniRoute) |
| ONDA-008 | 7 | 1 | 0 | Concluída |
| ONDA-009 | 4 | 4 | 0 | Parcial — repo público, RLS dinâmico pendente |
| ONDA-010 | 7 | 1 | 0 | Concluída; pacote visual aguarda humano |
| ONDA-011 | 8 | 0 | 0 | Auditoria completa (sem correções por desenho) |
| ONDA-012 | 8 | 0 | 0 | Auditoria completa; achados P1 abertos |
| ONDA-013 | 3 | 5 | 0 | Auditoria com **3 achados P0** (B-07, sanitizer PII, STOP) |
| ONDA-014 | 1 | 6 | 1 | Parcial — B-08 bloqueado |
| ONDA-015 | 1 | 3 | 4 | Majoritariamente bloqueada (ambiente mobile) |
| ONDA-016 | 5 | 3 | 0 | **NO-GO produção** (C1–C8) |
| ONDA-017 | 8 | 0 | 0 | Auditorias ok; **NÃO HOMOLOGADO p/ go-live** |
| ONDA-033 | 5 | 3 | 0 | Melhor onda de ambiente; 3 parciais |
| ONDA-035 | 1 | 1 | 10 | Em execução (1/9 temas com commit) |

## Bloqueadores críticos transversais (verificados)

1. **Deliberações humanas pendentes**: D-E (stash a6cbe11 — confirmado ainda em `stash@{0}`), D-U, D-J, D-R (OmniRoute API key), DEC-H06, D-C amostra SHA-256.
2. **B-07 voz**: guarda anti-simulação perdida no HEAD (ONDA-013-T03).
3. **Sanitizer anti-PII**: regressão — commit `047de6f4ca` fora da branch; 15/18 testes falhando (ONDA-013-T06).
4. **STOP WhatsApp**: ignorado sem Lead aberto (ONDA-013-T08, P0).
5. **B-08 tool calling**: zero tools em produção, split-brain (ONDA-014-T02).
6. **Mobile**: push inexistente, sem JDK/SDK Android, sem macOS p/ iOS (ONDA-015).
7. **PR #549 / commits de correção**: fixes existem em branches (`chore/onda-020-security-suite`, `onda-033-docker-hardening`, `onda-035/*`) **não mergeados ao HEAD** — confirmado via `git branch --contains`.
8. **Auditorias reais pendentes**: ONDA-018-T07 e ONDA-019-T06 são auto-avaliações; auditor independente real ainda não emitido.
9. **Working tree atual**: 278 arquivos modificados/não rastreados — delta maior que o manifesto PEND140 (368 itens) sugere novas alterações pós-003432.
