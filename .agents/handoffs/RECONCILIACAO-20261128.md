# RECONCILIAÇÃO DE HANDOFFS — 2026-11-28 (T04 / ONDA-002)

**Escopo:** todos os arquivos em `.agents/handoffs/**` cujo `Status:` era aberto/em-andamento/parcial/adiado/bloqueado/entregue ou equivalente (~165 candidatos identificados por varredura de 829 `.md` recursivos).
**Vereditos:** `resolvido` · `em-andamento-real` (ainda aberto, com justificativa) · `obsoleto` (snapshot/decisão superada).
**Método:** evidência em código (`origin/main` e working tree), pareceres `.agents/reviews/**`, runs `.agents/runs/**`, e o estado canônico `.agents/ESTADO_ATUAL.md` (atualizado 2026-11-28).

Legenda de evidência: `code:` = verificado em código; `review:` = parecer Silas/agente; `state:` = ESTADO_ATUAL.md; `doc:` = documento de run/handoff posterior.

---

## A. RESOLVIDO (status atualizado no arquivo)

| Arquivo | Evidência |
|---|---|
| `onda-3/31-para-00-skiplink-ordem-merge.md` | code: `MainLayout.tsx` renderiza `<SkipLink/>`+`#main-content` em origin/main; review: APROVADO slot31/34 |
| `onda-3/22-para-43-tasks-idor-contexto.md` | code: `tasks.routes.ts` em main valida sessão/tenant/userId; review: APROVADO `2fc7570d0` |
| `onda-3/21-para-00-paths-fantasma-openapi.md` | code/doc: 15 paths removidos + Postman ressincronizado (`af91a3e0d`, APROVADO slot21) |
| `onda-3/21-para-94-schemathesis-origin-flag.md` | code: `API_BASE_URL=…:3000/api` em `api-schema-fuzz.yml` (main); review: APROVADO `767f856aa` |
| `onda-3/45-para-04-atividades-agenda-bugs.md` | doc: respondido por `41-para-45-atividades-bugs-resolvidos.md`; review: APROVADO slot41 |
| `onda-3/45-para-05-prospecting-tasks-authz.md` | review: corrigido pelo 43 (`2fc7570d0`, citado no parecer) |
| `onda-3/43-para-50-hubtasks-bitrix-authz.md` | review: APROVADO `parecer-50-hubtasks-authz-5a1e85605` |
| `onda-3/45-para-06-hubtasks-bitrix.md` | idem (mesma entrega do 50) |
| `onda-3/50-para-00-hubtasks-authz.md` | review: APROVADO; campo Status estava inconsistente ("em-andamento") — corrigido |
| `onda-3/10-para-11-12-modelos-auditaveis-sem-deletedby.md` | code: `deletedBy`/`deleteReason` em schema+migration `20261124120000`; review: APROVADO squad10-11-12 |
| `onda-3/20-para-11-12-modelos-auditaveis-sem-deletedby.md` | idem |
| `onda-3/20-para-11-10-timelineevent-auditavel.md` | code: `TimelineEvent` em `AUDITABLE_MODELS` (interceptors ~L190, nota cita este handoff) + soft delete |
| `onda-3/34-para-30-skiplink-adocao-layout.md` | code: SkipLink adotado no MainLayout em main |
| `onda-3/34-para-40-crm-kanbanboard-a11y.md` | review: débitos tratados na entrega do Squad 40 (APROVADO slot40) |
| `onda-3/96-para-97-rbac-observations.md` | code/review: `enforceRole` fail-closed (APROVADO slot97) |
| `onda-saneamento-20261110/17-para-07-optout-ausente-no-start-sdr-cadence.md` | code: trava de opt-out em `actionExecutor.service.ts` ~L95-127 |
| `backlog-5/18-para-08-schemathesis-ci.md` | code: `api-schema-fuzz.yml` ativo em CI (MEL-39/PR #400) |
| `08-para-08A-schemathesis-workflow-aprovacao.md` | doc: pipeline consolidado executou E2E 2026-11-22 (`operations.tested=571`) |
| `auditoria-20261115/05-para-15-ssrf-webscraper.md` | review: APROVADO `24-review-pr401-agente05-aud1-ssrf` |
| `squad-10/10-para-11-12-proposta-deletedby-deletereason.md` | code/review: proposta aplicada e APROVADA (Opção A) |
| `squad-10/11-para-12-schema-deletedby.md` | code: schema+migration em main |
| `squad-10/12-para-11-conferencia-migration.md` | code: migration `20261124120000` presente |
| `squad-40/47-para-40-roundrobin-tenant-entregue.md` | review: APROVADO `09-dem-20261123-squad40-47-dec247af4` |
| `squad-40/48-para-40-dedup-score-e-merge-plan.md` | review: APROVADO `squad-40-48-jade-dedup-20261124` |
| `onda-2-10-para-11-12-soft-delete-activity-timeline.md` | code: `Activity`/`TimelineEvent` com soft delete + `onDelete: Restrict` em main |
| `onda-1/02-para-03-gamified-orb-button-name.md` | code: `Gamified3DOrb.tsx` emite `aria-label` nos dois modos (main) |
| `devin-para-00-continuidade-suite-swarm-central-20261120.md` | doc: sessão CONCLUÍDO, entrega commitada `eea55a8` |

Já constavam resolvidos/concluídos (sem alteração de status): `00-para-08-mesa-tratamento-e2e-jornada`, `16-para-00-debt-0003` (parcial — ver em-andamento), `21-para-01-dsr-canal-publico-lgpd`, `executor-f3-para-00-orquestracao-auditoria`, `onda-16/06-para-01-vinculos-externos-crm`, `onda-7/06-para-12-3cx-webhook`, `onda-landing-360-auditoria/02-para-01`, `onda-pos4/99-para-00`, `onda-review-20261119/08-para-00`, `roadmap-v2-onda-3/03-para-04`, `release-readiness-20261119/10-para-00`, `trilha-c/17-para-00`, `onda4/44-para-00`, `onda4/69-para-00`, `onda4/85-para-00`.

## B. EM-ANDAMENTO-REAL (aberto confirmado, com justificativa)

| Arquivo | Justificativa |
|---|---|
| `00-para-04-10-08-relatorios-forecast.md` | Inventário/medições de relatórios e forecast sem evidência de conclusão |
| `00-para-08-cobertura-testes-modulos.md` | Parcial declarado: mesa-tratamento fechada; demais módulos abertos |
| `00-para-12-17-voicehub-reactivacao.md` | code: `/api/voice-hub` ainda atrás de `legacyModuleGate` em origin/main (routes.ts ~L223) |
| `00-para-21-22-triagem-schemathesis-571-findings.md` | Triagem dos 571 findings pendente (confirmado em doc Genesis 11-22; sem run de triagem posterior) |
| `03-para-00-continuidade-design-tokens-v2...` | Programa identidade unificada segue NO-GO (docs 11-27/28) |
| `05-para-01-outbound-tenant-schema-decisao.md` | Item 2 aguarda decisão do Agente 01 |
| `08-para-00-cobertura-modulos-gaps-produto.md` | Gaps de produto confirmados pelo próprio 08 (sem implementação para testar) |
| `11-para-00/15/24` (brand-system ×3) | Decisões humanas D-brand pendentes; revisão §40 e segredo `.env` fora do git aguardam ação humana |
| `15-para-00-rotacao-segredos-devstack-2375.md` | state: C-04 ativo — rotação depende de ação humana |
| `16-para-00-debt-0003-worker-outbound-consumers.md` | Código resolvido; severidade real pendente de decisão humana |
| `25-para-08-gitleaks-allowlist-atlasgr__D2.md` | code: padrão `atlasgr__D2` ausente de `.gitleaks.toml` |
| `onda-0/00-para-15-segredos-desktop-env.md` | Segredo em Desktop fora do git; ação humana pendente |
| `onda-1/00-para-01-legacy-services-repo-migration.md` | Item 3 pendente (resolvido-parcial declarado) |
| `onda-1/00-para-09-silas-auditoria-independent-experience360.md` | Auditoria §40 ainda não emitida (sem parecer Silas do Experience 360) |
| `onda-1/00-para-33-ratificar-aria-label-gamified-orb.md` | Ratificação de propriedade pendente (defeito a11y em si sanado — ver 02-para-03) |
| `onda-1/03-para-04`, `03-para-12`, `03-para-13` (contraste ×3) | Débitos de contraste sem evidência de correção |
| `onda-1/14-para-01-swarm-audit-log-schema.md` | code: `SwarmAuditLog` ainda ausente de `schema.prisma` |
| `onda-1/14-para-07-swarm-audit-service-e-404-agentes.md` | Consequência do item acima (500 em `/api/agent/characters/activity`) |
| `onda-3/01-para-24-revisao.md` | Revisão independente da entrega 01-Onda3 sem parecer localizado |
| `onda-3/20-para-00-ownership-api-inexistente.md` | Decisão de governança pendente (confirmado por Silas slot20) |
| `onda-3/21-para-08-teste-conformidade-security-openapi.md` | Nenhum teste de conformidade `security`×mounts encontrado em `tests/unit/contracts/` |
| `onda-3/22-para-01`, `22-para-05`, `22-para-20`, `22-para-25` | Handoffs diagnósticos roteados a donos; defeitos não executados (review slot22 declara explicitamente que permanecem abertos) |
| `onda-3/34-para-30-a11y-paths-sem-owner`, `34-para-36`, `34-para-38`, `34-para-60` | Débitos a11y de landing/charts/voicehub sem evidência de correção |
| `onda-3/41-para-00-integracao-notas-activities.md` | Notas de integração aguardando deliberação do 00 |
| `onda-3/42-para-04-kanban-transicoes-sem-maquina-de-estados.md` | Máquina de estados de pipeline ausente (confirmado no escopo do handoff) |
| `onda-3/43-para-00-prospecting-ownership-divergencia.md` | Divergência de ownership aguarda deliberação |
| `onda-3/65-para-00-voicehub-503-gate.md` | Gate 503 segue fechado em main; reabertura é decisão do 00 |
| `onda-3/96-para-00-cookie-secure-producao.md` | `resolveSecureCookiesEnabled()` existe, mas decisão de env/deploy pendente |
| `onda-3/96-para-00-session-service-morta.md` | Integrar ou remover `session.service.ts` — decisão pendente |
| `onda-4/06-para-50-dailyplan-complete-note-idor.md` | Fix IDOR commitado em `agente/50-dailyplan-idor-s50` (`a08e841a0c`) — NÃO mergeado em HEAD/main |
| `onda-4/06-para-50-dailyplan-idempotencia-pii.md` | Idem (notas/PII no mesmo pacote do 50) |
| `onda-6/16-para-00-mel41-47-48-decisoes.md`, `16-para-12-livesupervisor-sse.md`, `onda-6-20261114/18-para-00-api-versioning-headers-e-v1.md` | Entregas APROVADAS (review onda6), mas handoffs carregam decisões pendentes do 00/12 |
| `onda-6/16-para-08`, `16-para-10` (adiado) | Adiados — sem evidência de execução posterior |
| `onda-8/09-para-08-10` (adiado) | Adiado — verificação de domínio/deep-link pendente |
| `onda-liquidacao-debitos/05-para-01-emailmessage-cold-email-schema.md` | code: `EmailMessage` existe mas SEM `legalBasis`/`dataSource`/`campaignId` pedidos |
| `onda-liquidacao-debitos/10-para-08A-deploy-ec2-scripts.md` | Adiado |
| `onda-ownership-100-agentes/03-para-00-agents-md-paths-reservados-inexistentes.md` | code: `src/lib/db/rls` ainda inexistente; paths reservados não criados |
| `onda-reconciliacao-20261114/` trio (scanner-seguranca ×2, agendar-security-sweep) | `runSecuritySweep()` não é invocado por worker/fila (sem refs em `src/lib/queue`/`src/workers`/bootstrap) |
| `onda-trilha-e/04-para-07-start-cadence-status-canonico.md` | code: `aiPendingAction.service.ts:270` ainda faz `updateMany status:'Cadencia_Iniciada'` direto (metade do 07 do DEBT-0017 aberta — confirmado no review `debt0017-0019-crm`) |
| `onda-v4-fase2/00-para-01-estruturacao-banco-rls.md` | Bloqueado por scope freeze; entidades do core de vendas ainda ausentes do schema |
| `onda4/69-para-17`, `69-para-56`, `72-para-12` | Handoffs dependentes abertos declarados nos próprios relatórios onda4 |
| `pos4/` ×8 (17-cadence-tz, 63-stt ×2, 64-stt-adapter, 69-optout ×2, 85-idem ×2) | Trabalhos entregues/implementados aguardando auditoria independente (09) e/ou integração de branches — sem parecer localizado |
| `audit-ach/` ×2 (adiado) | Adiados sem evidência de execução |
| `saneamento-onda-3/01-para-08-ci-migrate-diff-gate.md` | Adiado |
| `squad-20/20-para-00-status-squad20-plano-ownership.md`, `20-para-22-disposicao-ordem-middlewares.md` | Decisões de governança/ownership pendentes (lidas integralmente) |
| `squad-40/40-para-00-ownership-gaps`, `40-para-25-prospecting-ratelimit` | Gaps de ownership/rate-limit abertos (rate-limit sem evidência de aplicação) |
| `squad-50/50-para-00-relatorio-sessao-coordenacao.md` | Missão parcialmente executada declarada |
| `squad-60/60-para-00-decisoes-voice-hub.md` | Aguardando deliberação humana; squad PREPARAÇÃO |
| `squad-80/` ×2 | Inventario entregue p/ revisão; matriz de features mobile aberta |
| `techdebt-2026-09-29/` ×2 | Verificação anterior marcou DUVIDA; sem evidência de resolução — mantidos abertos |
| `consolidacao-20261124/00-para-04-integracao-rls.md` | state: C-01 — gate test:integration depende de CI/ambiente (ÚNICO aberto real segundo ESTADO_ATUAL) |
| `consolidacao-20261124/` hotspots ×6 (00-para-30/40/50/60/70 + 40-para-43) | Status corrigido de "resolvido" para em-andamento: splits NÃO integrados em origin/main e sem parecer 09 (state: C-05, exceções Trivy vencem 30/11) |
| `release-readiness-audit-2026-11-18/handoffs/` ×18 | Handoffs de trilha da auditoria de release (11-18); sem evidência de execução dedicada por trilha — follow-up parcial existe via ondas 3/4, mas não verificável item a item |
| `devin-para-00-continuidade-preservacao-homologacao-20261122.md` | Homologação bloqueada (auditor independente + integridade do repo) — state: C-02/C-09 |

## C. OBSOLETO (snapshot/decisão superada — status atualizado no arquivo)

| Arquivo | Justificativa |
|---|---|
| `devin-para-00-continuidade-ambiente-local-docker-20261120.md` | Snapshot de sessão encerrada; pendências absorvidas por consolidações posteriores |
| `devin-para-00-continuidade-ambiente-local-docker-20261121.md` | Idem (bloqueio Docker tratado depois) |
| `devin-para-00-continuidade-central-auditoria-e-handoffs-20261120.md` | Idem (D-01..D-07 → planos de deliberação atuais) |
| `devin-para-00-continuidade-consolidacao-global-20261120.md` | Idem |
| `devin-para-00-continuidade-experience-360-baseline-20261122.md` | Pendência §40 migrada para `00-para-09-silas-...` (segue aberto lá) |
| `devin-para-00-continuidade-genesis-consolidacao-20261122.md` | Consolidação executada depois (`consolidacao-20261124/`) |
| `devin-para-00-continuidade-landing-consolidacao-20261120.md` | Idem |
| `devin-para-00-continuidade-orquestracao-merge-waves-20261120.md` | Idem |
| `devin-para-00-continuidade-orquestrador-ux-consolidacao-20261121.md` | Idem |
| `devin-para-00-continuidade-reconciliacao-git-e-prs-20261120.md` | Idem |
| `devin-para-00-continuidade-v2-consolidacao-no-go-20261120.md` | Idem |
| `00-para-00-continuidade-conflito434-merge511-deliberacao487-20261121.md` | Deliberação/merges superados pela promoção da Onda 3 a main |
| `00-para-00-continuidade-consolidacao-global-20261120.md` | Idem |
| `00-para-00-continuidade-despacho-paralelo-wave-a-b-20261120.md` | Idem (PRs mergeados depois) |
| `encerramento-genesis-consolidacao-20261122.md` | "Aguardando consolidação" — consolidação ocorreu em 20261124 |
| `onda-0/101-para-102-auditoria-missao-0005-teste.md` | Artefato de teste do Agent Bus; não é handoff acionável |
| `README.md` (raiz) e `pre-formatacao-20261111/README.md` | Índices de pasta, não handoffs — sem status de ciclo de vida |

## D. NÃO VERIFICÁVEL ITEM A ITEM (registrado honestamente)

Os 18 handoffs `release-readiness-audit-2026-11-18` e parte dos `pos4/`/`onda4/` dependentes têm status mantido como **em-andamento-real** por ausência de evidência de resolução — não por verificação positiva de cada item. Recomenda-se rodada de verificação dedicada quando as branches `agente/50-dailyplan-idor-s50` e pacote pos4 forem integradas.
