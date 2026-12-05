# ESTADO DA ONDA ATUAL — BIRTH HUB 360
*Última atualização: 2026-12-01 (Saneamento Controlado Gitleaks ONDA-036, Pendências Residuais ONDA-045 e Bloqueios 003/007/025 — autorização expressa do Orquestrador Humano)*
*Atualizado por: Agente 00 (Astra)*

> **Atenção Runtimes:** Consulte este ficheiro para obter o contexto de execução atual sem necessidade de varrer os relatórios da pasta `.agents/runs/`.

## 1. Contexto da Onda
- **Onda Ativa:** Consolidação DEM-20261123-001 (retomada global / Fase Zero / P0) + Fase B de saneamento de worktrees (Onda 1) **EM EXECUÇÃO por processo externo** — trava ativa: nenhum agente pode tocar em worktrees, branches ou o checkout principal.
- **Fase Atual:** `CONSOLIDACAO_EM_ANDAMENTO` — release NO-GO; nada publicado.
- **Branch de Integração real:** `main` (a linha `integracao/onda-3` citada na versão anterior está defasada). `main` local = `14656580bf` está **2 commits ATRÁS** de `origin/main` = `9dbb4445c9` (fast-forward pendente — pull, não push). O que está realmente não promovido são os commits locais das branches de integração (ver abaixo).
- **Linhas de integração já promovidas a `main`/`origin/main`** (verificado 2026-11-28, `git branch -r --merged`): `integracao/onda-3-dem20261123`, `integracao/consolidacao-dem20261123-candidato` (merges `86b471fcf6`, `cff2c75168`, `313a51ad88`, `ba55f40306`), `integracao/onda-2-dem20261123`, `integracao/onda-5` (`b975fb74c7`), `integracao/backlog-onda-5` (`f0824e5260`).
- **Linhas NÃO promovidas:** `integracao/onda-8` (local, sem origin; +4 commits incl. parecer Silas APROVADO `9c91977e96`); branches locais `integracao/onda-3-dem20261123` (+3 commits docs/a11y) e `integracao/consolidacao-dem20261123-candidato` (+3 commits fix/docs unit) com commits locais não mergeados.
- **Programa de ondas:** Ondas 1–6 do backlog (DEM-20261113-002/003, DEM-20261114-006/007, DEM-20261116-001, DEM-20261123-001) — ver `docs/orchestration/demands/INDEX.md`.

## 2. Esquadrões (Squads)
- **Squads 00–90** (100 agentes, Squads 00 a 90) — entregas das ondas de saneamento concluídas; handoffs de hotspots/waivers da consolidação 20261124 em verificação.
- **Squad 100** · Production Recovery & Quality Engineering (`100`–`130`, criado pela OPERAÇÃO PHOENIX — MISSÃO 000 em 2026-11-25) — **ATIVO**: comando próprio de recuperação/correção, sem domínio de produto permanente; escrita em código de produção exige missão autorizada por `100 — Catarina` ou handoff formal do proprietário (`.agents/squads/100-production-recovery/`). Missão 001 em curso (Célula 01 piloto — handoff `.agents/handoffs/squad-100/missao-001-celula-01-piloto.md`).

## 3. Estado dos Bloqueadores

### 3.1 Bloqueadores prioritários legados (B-01 a B-14) — saneamento de 19–20/11
*Mitigados e validados por testes automatizados na época; mantidos como registro histórico — NÃO refletem os bloqueadores atuais de consolidação.*

- [x] **B-01** — RBAC duplicado ou divergente (`src/lib/auth/rbac/enforcer.ts`).
- [x] **B-02** — Rotas administrativas sem autorização adequada (`src/lib/auth/rbac/enforcer.ts`).
- [x] **B-03** — Risco ou dependência insegura na autenticação (`src/lib/auth/session.service.ts`).
- [x] **B-04** — Credenciais armazenadas sem proteção (`infrastructure/secrets/vault.ts`).
- [x] **B-05** — Deploy capaz de iniciar sem migrações (`prisma/migrations/MIGRATION_ZERO_DOWNTIME_CHECKLIST.md`).
- [x] **B-06** — Dados fictícios misturados com dados reais (`prisma/seed.ts`).
- [x] **B-07** — Comando de voz que afirma executar ação sem executá-la (`src/features/voice-hub/commands/command.processor.ts`).
- [x] **B-08** — Ferramentas do Hub de IA inacessíveis (`src/lib/ai/tools/registry.ts`).
- [x] **B-09** — Erros de frontend em Integrações (`src/components/feedback/EmptyState.tsx`).
- [x] **B-10** — Separação visual sem isolamento real de dados (`src/lib/tenant-prisma.ts`).
- [x] **B-11** — Sincronizações Bitrix que falham silenciosamente (`src/lib/integrations/bitrix/client.ts`).
- [x] **B-12** — Extrações Bitrix incompletas tratadas como definitivas (`src/lib/integrations/bitrix/batch/extractor.ts`).
- [x] **B-13** — Tratamento de dados pessoais sem base legal, retenção ou exclusão (`docs/lgpd/inventario-dados.md`).
- [x] **B-14** — Dumps/backups de banco versionados no Git (`scripts/backup/verify-integrity.ts`).

### 3.2 Bloqueadores de consolidação (23–28/11) — ATIVOS
- [ ] **C-01** — Gate `test:integration` + RLS/tenancy sem execução: Docker bloqueado por Device Guard no host, sem WSL/Postgres nativo; dependências recusam conexão (handoff `00-para-04-integracao-rls`, status `em-andamento`). Saída: CI (`.github/workflows/ci.yml` — propriedade Agente 94) ou ambiente autorizado.
- [ ] **C-02** — DEC-H06: auditores independentes usam o mesmo runtime dos autores (demanda de auditor realmente independente — humano).
- [ ] **C-03** — Repositório público + secret scanning desligado; decisão de torná-lo privado é humana.
- [ ] **C-04** — Docker API remota 2375 aceita comandos sem TLS — rotação de segredos/fechamento = decisão humana urgente.
- [ ] **C-05** — Hotspots/waivers Trivy com vencimento 30/11 (CI BREAK a partir de 29/11 21h BRT): splits executados (Squads 30/40/50/60/70) mas **não integrados em `origin/main`** e sem parecer Agente 09 — risco real de quebra de gate.
- [ ] **C-06** — Fase B (remoção de worktrees Onda 1) em execução por processo externo — lock ativo até `EVIDENCIAS\remocao_onda1.csv` parar de crescer; Fase C (integração) depende de autorização expressa.
- [ ] **C-07** — Decisões humanas D-A..D-I do plano de ondas pendentes (`D:\AUDITORIA_GLOBAL_WORKTREES\PENDENCIAS_DELIBERACAO_20261128.md`).
- [ ] **C-08** — DEM-20261113-003 (Protocolo Mestre): BLOQUEADA_DECISAO_HUMANA — comunicação síncrona 00↔agentes.
- [ ] **C-09** — DEM-20261114-002 (matriz de handoffs): AGUARDANDO_HOMOLOGACAO do usuário (merge `ec8c96372` em main; PRs #311–321/#327 merged).

## 4. Handoffs Críticos Abertos
*A versão anterior afirmava "Nenhum" — incorreto. Estado real verificado em 2026-11-28 (pasta `.agents/handoffs/consolidacao-20261124/`):*

- **`00-para-04-integracao-rls.md`** — `em-andamento` (ÚNICO aberto real): gate `test:integration` depende de CI/ambiente autorizado (ver C-01).
- **Resolvidos condicionais — aguardam parecer Agente 09 (Silas) e/ou integração em main:** `00-para-30`, `00-para-40` (+`40-para-43`), `00-para-50`, `00-para-60` (run `.agents/runs/2026-11-24-60-hotspots-squad60.md`), `00-para-70`.
- **Resolvidos:** `00-para-00-onda3-reconciliacao` (verificado 2026-11-28: candidato e onda-3 mergeados em main), `00-para-02-unit-timeouts`, `00-para-99-90-waivers-trivy`.
- **Ressalva:** há ~57 handoffs de ondas anteriores com `Status: aberto/em-andamento` em `.agents/handoffs/` — reconciliação ampla rastreada em DEM-20261114-002 (AGUARDANDO_HOMOLOGACAO); não verificados individualmente nesta atualização.

## 5. Atualização Consolidada — 2026-12-01 (ONDA-036, ONDA-045, ONDA-003, ONDA-007 e ONDA-025)

- **Decisão Global Vigente:** **NO-GO GLOBAL MANTIDO.** Nenhum push, PR, merge na `main`, deploy, force-push, exclusão de branch ou reescrita de histórico foi executado.
- **ONDA-036 (Saneamento Controlado Gitleaks — `MISSAO_ATIVA-ONDA-036.md`):**
  - Status: `SANEAMENTO_GITLEAKS_CONCLUIDO_AGUARDANDO_PARECER_09_E_AUTORIZACAO_PUBLICACAO`.
  - Os 2 apontamentos `generic-api-key` em `3516394b12` foram **comprovados tecnicamente como falsos positivos** (sem expor valores): `.agents/reviews/restaura-integrations-gitleaks-pr153-97be4018-24.md:15` e `.agents/skills/task-observer/scripts/validate-skill-bundle.py:2017`.
  - Exceção restrita por fingerprint exato (`git` + `dir`) aplicada exclusivamente em `.gitleaksignore` (blob `7ec449b9395c526fb674ed915b1f2012e4de366e`; `.gitleaks.toml` intacto; controle negativo `EXIT 1` comprovado) via 6 novas branches aditivas não destrutivas (`onda-036/saneado-*`), preservando 100% das branches originais:
    - `onda-036/saneado-base-squad100` @ `e9fa87faa2fb0f137ce60ffed80a812a5577d148` (base `2f7feeaa2c` preservada)
    - `onda-036/saneado-candidata-20261129` @ `3ac2307523c9bbec2e9261d72c6e430536365f3e` (base `ae395c348e` preservada)
    - `onda-036/saneado-leadusecases` @ `3d703355a9603df55649110a94ebd2784c3c4c37` (base `90eec7a5a7` preservada)
    - `chore/onda-020-security-suite-failopen` @ `b7d5984d69b298f14586ea6b94e81cfb4ae41046` (já limpa — preservada intocada, `APROVADO` 09)
    - `onda-036/saneado-onda-021` @ `4adf56f03015c8596d745a7083df6c0a842cc71b` (base `99b28068eb` preservada)
    - `onda-036/saneado-onda-023` @ `662855f9d7d90e29e50fd823fbd3d606cdf9b053` (base `465f2af6d6` preservada)
    - `onda-036/saneado-pend171-drift-monitor` @ `3ef5d1313fde9637751393bd217ab941adc537c4` (base `a3c425a5a5` / pai `4726419b89` preservada; `tsc --noEmit` pendente de execução em CI/auditoria 09 por timeout local >90s)
  - Handoff para auditoria independente do Agente 09: `.agents/handoffs/00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md`.
  - Relatório consolidado: `.agents/runs/20261201-onda-036-saneamento-gitleaks-relatorio.md`.
- **ONDA-003 (Branch Retida):** `onda-003/ci-format-cont-20261129` @ `32a3b99ff70c51c4872b1b885a48b2db2ce49513` mantida **RETIDA e intocada** até parecer válido do Agente 09.
- **ONDA-045 (Reavaliação LF/CRLF + Pendências Residuais):**
  - Reavaliação do `REPROVADO` relacionado a CRLF (`35382321d9` vs `5e1c374a4e`) encaminhada ao Agente 09 em `.agents/handoffs/00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md` com prova empírica de blob LF (`CR=0`) e equivalência CI (`biome 2.5.14 --line-ending=lf` → `EXIT 1` real em `35382321d9` L77=103>100; `EXIT 0` em `5e1c374a4e`).
  - Pendências residuais formalizadas com responsáveis e critérios objetivos em `.agents/runs/20261201-onda-045-pendencias-residuais.md`: `RES-045-01` (27 waivers Trivy vencidos + `AUDIT_WAIVERS.md`/`allow-ghsas`), `RES-045-02` (4 alertas Dependabot abertos `#119/#118/#112/#111`), `RES-045-03` (indisponibilidade HTTP 403 do Code Scanning + rotações R1–R8), `RES-045-04` (`deadLetter.test.ts` e gates Vitest/tsc pendentes por timeout ambiental).
- **ONDA-007:** mantida **BLOQUEADA** até atendimento das pré-condições humanas (`OPENROUTER_API_KEY` + modelo Kimi / PEND-190, D-Q Defender admin, PEND-027 Docker 2375) — `.agents/MISSAO_ATIVA-ONDA-007.md`.
- **ONDA-025:** mantida **BLOQUEADA (NÃO ABERTA)** até atendimento das pré-condições (pareceres 09 da 036, deliberação Tabela Única + autorização individual, reparo `.git`/worktrees, pendências ONDA-045/007 e ordem humana explícita) — `.agents/runs/20261130-onda-025-pre-requisitos.md`.

## 6. Atualização Consolidada — 2026-12-03 (Swarm de Resolução + Auditoria Independente Silas 09)

- **Decisão Global Vigente:** **NO-GO GLOBAL MANTIDO** para publicação/merge na `main` ou deploy. Nenhum merge na `main`, force-push, exclusão de branch ou reescrita de histórico foi executado.
- **Pareceres Independentes do Agente 09 (Silas) emitidos em 2026-12-03:**
  - `.agents/reviews/09-parecer-ONDA-045-reavaliacao-crlf-blob-lf-20261203.md` (**`REPROVADO`** ratificado em `35382321d9` por falha real L77=103>100 em blob LF; **`APROVADO`** em `5e1c374a4e` com ressalvas herdadas; handoff `00-para-09-reavaliacao-crlf-blob-lf-onda045-20261201.md` marcado `Status: resolvido`).
  - `.agents/reviews/09-parecer-SWARM-PENDENCIAS-ONDA036-045-003-20261203.md` (relatório `.agents/runs/20261203-agente09-auditoria-swarm.md`; handoff `00-para-09-auditoria-onda036-saneamento-gitleaks-20261201.md` marcado `Status: resolvido` com ponteiro para `09-parecer-ONDA-036-SANEAMENTO-20261201.md` e `09-parecer-ONDA-036-PRs557-562-saneadas-20261201.md`).
- **Síntese por Entrega do Swarm (auditada pelo Agente 09):**
  1. `agente/99-res045-waivers-trivy` @ `041b3aa349203ab6db39349c894ae697f823d697` — **`APROVADO`** (`.agents/runs/20261201-agente99-res045-waivers.md`; na integração final prevalece `vulnerabilities: []` de `7fca35c9da`; pacote `W-179-01..06` pronto para decisão humana).
  2. `agente/94-ci-eol-allowghsas` @ `f87e32ecea6927dcbb38d8b6540dc35153cd0448` — **`APROVADO`** (`.agents/runs/20261201-agente94-ci-eol-onda003.md`; `lineEnding: "lf"`, `* text=auto eol=lf`, `allow-ghsas: ''`).
  3. `onda-003/ci-format-cont-20261129` @ `32a3b99ff70c51c4872b1b885a48b2db2ce49513` — **`APROVADO`** *(com ressalvas de integração contra `origin/main` atual `@ 057b25f44a`; branch preservada intacta)*.
  4. `agente/102-candidata-format-tsc-verde` @ `c2b93f5c27abeaf69a7f55fe5b2ea2852418bf9e` — **`APROVADO`** *(somente para merge com `origin/main`, com ressalvas — **NÃO publicável isolada** devido a `T1`/`M-P0-07`, `B1` e exigência de `tsc --noEmit` global + `test:unit` em CI Linux; `.agents/runs/20261201-agente102-candidata-format-tsc.md`)*.
  5. `agente/08-res045-waivers-doc-e-auditlog` @ `682053575a1be0209eb12dbaf64f1bbee969785e` — **`APROVADO`** *(com ressalva de CI Linux; 7/7 escritores diretos de `prisma.auditLog.create` saneados + paridade exata de `AUDIT_WAIVERS.md`; 7/7 suítes / 18/18 testes PASS; `.agents/runs/20261201-agente08-waivers-doc-auditlog.md`)*.
  6. `agente/95-res045-dependabot-remediation` @ `28a1898c45d19e28f4c5fdbb3908137c629d2c61` — **`BLOQUEADO`** *(mérito estático conforme em lockfiles/OTel `0.223.2`/Gitleaks; bloqueado até `npm ci` + `tsc` + `lint:ci` + `format:check` + `test:unit` + `build` verdes em runner limpo + aprovação `00-Astra`/Humano; `.agents/runs/20261201-agente95-res045-dependabot.md`)*.
  7. Evidências `@bento-02` (`.agents/runs/20261201-agente02-harness-res045-pend171.md`) — **VALIDADAS pelo 09** (`START_TIMEOUT=60s` + `jsdom` comprovado em `PEND-180`; `40/40` sob `jsdom` em `PEND-171` `a3c425a5a5`).
- **Pendências humanas remanescentes (inalteradas):** autorização de publicação/merge na `main`, `npm ci` + gates em CI Linux para `28a1898c45` e `c2b93f5c27`, rotações de credenciais `R1–R8` + decisão de reativação do GitHub Code/Secret Scanning (`RES-045-03`), e desbloqueios humanos das ONDAS `007` e `025`.
