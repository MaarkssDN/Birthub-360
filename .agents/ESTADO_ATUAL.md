# ESTADO DA ONDA ATUAL — BIRTH HUB 360
*Última atualização: 2026-11-28 (sessão secundária do Agente 00 — delegação do orquestrador humano)*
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
