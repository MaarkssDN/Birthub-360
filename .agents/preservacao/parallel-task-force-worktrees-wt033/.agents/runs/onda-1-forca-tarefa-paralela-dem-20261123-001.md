# PAINEL DA ONDA 1 — OPERAÇÃO FORÇA-TAREFA PARALELA (`DEM-20261123-001`)

- **Data/Hora de abertura:** 2026-11-23 18:49 -03:00
- **Coordenador:** Agente 00 — Astra
- **Autoridade:** Orquestrador Humano
- **Plataforma:** **NO-GO** (permanece em NO-GO até conclusão de todos os gates e aprovação humana)
- **Base técnica inicial (SHA verificado):** `c286185c13bca42ff70c5c95bd15495ec44e794a` (`refs/heads/base/dem-20261123-c286185c`)
- **Branch local de integração (isolada):** `integracao/onda-1-dem20261123` (base `c286185c1`)
- **Diretório raiz dos worktrees da onda:** `C:\Github\Birthub-360-worktrees\dem-20261123-onda1\`

---

## 1. Condições de Concorrência (`AGENTS.md` §13 e §14)

| # | Condição Obrigatória | Status | Evidência / Medida |
|---|---|---|---|
| 1 | Isolamento de worktree e branch | ATENDIDA | 8 worktrees físicos independentes em `dem-20261123-onda1/wt-*` |
| 2 | Propriedade disjunta (zero sobreposição em escrita) | ATENDIDA | Matriz publicada abaixo; `MATRIZ_PROPRIEDADE.md` verificada |
| 3 | Matriz de propriedade publicada | ATENDIDA | Este documento (`.agents/runs/onda-1-forca-tarefa-paralela-dem-20261123-001.md`) |
| 4 | Gate a cada 2–3 integrações locais | PLANEJADO | Lotes de 2–3 branches aprovadas pelo Agente 09 em `integracao/onda-1-dem20261123` |
| 5 | Ausência de bloqueadores mútuos | ATENDIDA | Dependências entre 04/14/13 são de informação/leitura; execução independente |
| 6 | Dono único para arquivos compartilhados | ATENDIDA | `server.ts`, `package.json`, `.agents/ESTADO_ATUAL.md` exclusivos do Agente 00 |
| 7 | Capacidade real das ferramentas | MONITORADA | 6 cores / 12 threads; RAM livre **1,67 GB / 22,9 GB**; fila coordenada para testes pesados |
| 8 | Slots exclusivos respeitados | ATENDIDA | Sem sobreposição de Squads/arquivos; Agente 09 ocupa Slot 8 |
| 9 | Orçamento de execução declarado | ATENDIDA | 8 especialistas paralelos (incl. Agente 09); máximo 1–2 suítes pesadas simultâneas devido à RAM |

---

## 2. Matriz de Propriedade e Conflitos (Onda 1)

| Slot | Agente | Missão | Worktree | Branch | Escrita Permitida (Exclusiva) | Arquivos Compartilhados (Escrita) | Dependências (Somente Leitura) |
|---:|---|---|---|---|---|---|---|
| 1 | **04 — Téo** | `DEM-PAR-04-INTEGRATION` | `wt-04-integracao` | `agente/04-integracao-dem20261123` | `tests/integration/**` | Nenhum | 14 (fixtures), 13 (RLS) |
| 2 | **14 — Bia** | `DEM-PAR-14-FIXTURES` | `wt-14-fixtures` | `agente/14-fixtures-dem20261123` | `tests/fixtures/**`, `prisma/seed.ts` | Nenhum | 04 (integração) |
| 3 | **13 — Nilo** | `DEM-PAR-13-RLS` | `wt-13-rls` | `agente/13-rls-dem20261123` | `src/lib/tenant-prisma.ts`, `scripts/security/rls-coverage.ts`, `scripts/security/check-rls-coverage.ts` | Nenhum | 04 (integração), schema/migrações (11/12 via handoff) |
| 4 | **03 — Nina** | `DEM-PAR-03-UNIT` | `wt-03-unitarios` | `agente/03-unitarios-dem20261123` | `tests/unit/**`, `tests/architecture/**` | Nenhum | Isolado (código de produto via handoff) |
| 5 | **05 — Luma** | `DEM-PAR-05-E2E-VISUAL` | `wt-05-e2e-visual` | `agente/05-e2e-visual-dem20261123` | `tests/e2e/**`, `cypress/**`, `playwright.config.ts` | Nenhum | CI (94), UI/Kanban (42/34 via handoff) |
| 6 | **93 — Max** | `DEM-PAR-93-DOCKER-P007` | `wt-93-docker` | `agente/93-docker-p007-dem20261123` | `Dockerfile`, `docker-compose.yml`, `infrastructure/docker/**` | Nenhum | `nginx/birthhub360.conf` (solicitar owner ao 00) |
| 7 | **94 — Tess** | `DEM-PAR-94-CI` | `wt-94-ci` | `agente/94-ci-dem20261123` | `.github/workflows/**`, `scripts/deploy/**` | Nenhum | Gates CI / Linux autoritativo |
| 8 | **09 — Silas** | `DEM-PAR-09-REVIEW` | `wt-09-auditoria` | `agente/09-review-dem20261123` | `.agents/reviews/**` | Nenhum | Revisões congeladas (SHAs) dos Slots 1–7 |

---

## 3. Isolamento de Banco, Portas, Serviços e Recursos

Serviços ativos verificados em WSL `BirthubP0Audit`:
- **PostgreSQL:** `127.0.0.1:5434` (usuários `prospector`, `prospector_migrator`, `prospector_app`)
- **Redis:** `127.0.0.1:6379`
- **Meilisearch:** `127.0.0.1:7700`
- **Docker daemon local:** **INDISPONÍVEL** (nem no Windows nem no WSL; proibido usar TCP 2375 remoto)

Alocação exclusiva por agente:

| Agente | Banco PostgreSQL (`127.0.0.1:5434`) | Redis DB | Porta App/Teste | Temp / Logs |
|---|---|---:|---:|---|
| 04 — Téo | `prospectordb_wt04_test` | 4 | 4104 | `/tmp/dem20261123-wt04` |
| 14 — Bia | `prospectordb_wt14_test` | 14 | 4114 | `/tmp/dem20261123-wt14` |
| 13 — Nilo | `prospectordb_wt13_test` | 13 | 4113 | `/tmp/dem20261123-wt13` |
| 03 — Nina | Nenhum (unitário/mocks) | — | 4103 | `/tmp/dem20261123-wt03` |
| 05 — Luma | `prospectordb_wt05_test` | 5 | 4105 | `/tmp/dem20261123-wt05` |
| 93 — Max | Nenhum | — | 4193 | `/tmp/dem20261123-wt93` |
| 94 — Tess | Nenhum | — | 4194 | `/tmp/dem20261123-wt94` |
| 09 — Silas | Somente leitura | — | — | `/tmp/dem20261123-wt09` |

**Política de contenção de RAM (1,67 GB livres):**
- Paralelismo total para análise, edição, leitura de diffs e comandos leves.
- Suítes pesadas (Vitest/Playwright) devem rodar com `--pool=forks --maxWorkers=1` (ou `--workers=1`) e de forma direcionada (nunca suíte completa paralela em 8 worktrees simultâneos).

---

## 4. Inventário de Preservação e Transparência (P1)

- **Preservados e verificados localmente:**
  - `c286185c13bca42ff70c5c95bd15495ec44e794a` (sincronizado de `/root/birthub-edge-final` em WSL `BirthubP0Audit` para `refs/heads/base/dem-20261123-c286185c`).
  - `0d790443d` (`origin/main` / `/root/birthub-base`).
  - `867533ffb` (`agente/00-integracao-p0-local`).
  - Backups em `C:\Github\Birthub-360-backups\` intocados.
- **NÃO encontrados neste disco local / WSL (registrado como limitação real de ambiente):**
  - Commits `8801ba37c` e `d0c46a6c4`.
  - Bundle `devin-docs-p0-20261123-v4.bundle`.
  - Runbook `docs/security/runbooks/P0-07-ROLLOUT-ESTATICOS-PROTEGIDOS-20261123.md`.
  - Nenhum agente deve inventar ou assumir o conteúdo de artefatos ausentes; o Agente 93 registrará a ausência do runbook como bloqueio parcial e executará todas as verificações técnicas independentes do P0-07.

---

## 5. Status das Missões (Painel Vivo)

| Slot | Agente | Missão | Status | SHA Inicial | SHA Atual | Parecer 09 |
|---:|---|---|---|---|---|---|
| 1 | 04 — Téo | `DEM-PAR-04-INTEGRATION` | INTEGRADO_LOCAL (Lote 2) | `c286185c1` | `48e9ac169` | APROVADO (`6170928aa`) |
| 2 | 14 — Bia | `DEM-PAR-14-FIXTURES` | INTEGRADO_LOCAL (Lote 1) | `c286185c1` | `090de3949` | APROVADO (`3bdacdc5a`) |
| 3 | 13 — Nilo | `DEM-PAR-13-RLS` | INTEGRADO_LOCAL (Lote 2) | `c286185c1` | `283e7ec1e` | APROVADO (`9fc2a2240`) |
| 4 | 03 — Nina | `DEM-PAR-03-UNIT` | CONCLUÍDO (0 falhas / no-diff) | `c286185c1` | `c286185c1` | APROVADO (`58943b83e`) |
| 5 | 05 — Luma | `DEM-PAR-05-E2E-VISUAL` | INTEGRADO_LOCAL (Lote 3) | `c286185c1` | `8151d8cda` | APROVADO (`7799e4a63`) |
| 6 | 93 — Max | `DEM-PAR-93-DOCKER-P007` | INTEGRADO_LOCAL (Lote 2) | `c286185c1` | `2596287dd` | APROVADO (`7ba7eca0d`) |
| 7 | 94 — Tess | `DEM-PAR-94-CI` | INTEGRADO_LOCAL (Lote 1) | `c286185c1` | `0372d169b` | APROVADO (`3bdacdc5a`) |
| 8 | 09 — Silas | `DEM-PAR-09-REVIEW` | CONCLUÍDO (10/10 APROVADOS) | `c286185c1` | `58943b83e` | — |
