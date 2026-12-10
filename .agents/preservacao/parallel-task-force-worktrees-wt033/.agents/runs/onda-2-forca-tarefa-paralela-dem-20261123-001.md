# PAINEL DA ONDA 2 — OPERAÇÃO FORÇA-TAREFA PARALELA (`DEM-20261123-001`)

- **Data/Hora de abertura:** 2026-11-23 20:55 -03:00
- **Coordenador:** Agente 00 — Astra
- **Autoridade:** Orquestrador Humano
- **Plataforma:** **NO-GO**
- **Baseline inicial (Onda 1 integrada e auditada 10/10):** `815a09305f532153ad8dc07adb9363f1ea694100`
- **Branch local de integração da Onda 2:** `integracao/onda-2-dem20261123` (base `815a09305`, não publicada)
- **Diretório raiz dos worktrees da Onda 2:** `C:\Github\Birthub-360-worktrees\dem-20261123-onda2\`
- **Preservação Onda 1:** todos os 8 worktrees + `wt-00-integracao` em `C:\Github\Birthub-360-worktrees\dem-20261123-onda1\` preservados intactos.

---

## 1. Resolução Formal de Ownership de Arquivos Compartilhados / Ambíguos (Pré-Despacho)

Conforme exigência §2 da ordem da Onda 2 (verificado contra `AGENTS.md`, `.agents/MATRIZ_PROPRIEDADE.md`, `scripts/architecture/verify-file-ownership.ts` e `src/shared/AGENTS.md`):

| Arquivo / Caminho | Situação na Matriz | Resolução Formal (Onda 2) |
|---|---|---|
| `nginx/birthhub360.conf` | Não atribuído ao Agente 93 (`MATRIZ_PROPRIEDADE.md`); escopo Squad 90 | **Atribuído exclusivamente ao Agente 90 (Hélio — Coordenador Infra/SRE, Slot 4)**, disjunto de `Dockerfile`/`docker-compose.yml` (Agente 93, Slot 7). |
| `src/shared/services/dataSubjectErasure.service.ts` | `src/shared/AGENTS.md` cita dono legado "Agente 01"; na arquitetura 100 agentes, erasure/anonimização é domínio do Agente 08 (Dora) com governança LGPD do Agente 07 (Íris) | **Agente 08 (Dora, Slot 6)** realiza diagnóstico completo + proposta/correção segura **sem deletar registros obrigatórios de `AuditLog`, sem desabilitar trigger/RLS**; escrita restrita ao Slot 6 (dono único na Onda 2) ou handoff explícito para 07/12 se houver decisão de política/migração. |
| `src/lib/prisma.ts` | Pertence à coordenação de Dados/DB (**Agente 10 — Mara**), fora dos 7 executores iniciais | **PROIBIDO editar na abertura da Onda 2.** Handoff formal aberto para **Agente 10 (Mara)** assumir slot liberado assim que um dos 7 slots iniciais concluir. |
| `tests/helpers/**`, `scripts/test/prepare-integration-env.js` | Harness de testes (`tests/setup/**` / `vitest.*.config.ts`) | **Atribuído exclusivamente ao Agente 02 (Bento, Slot 2)**, disjunto de `tests/integration/**` (Agente 04, Slot 3). |
| `docs/architecture/HOTSPOT_EXCEPTIONS.md`, `.trivyignore.yaml`, `docs/security/AUDIT_WAIVERS.md` | Segurança/AppSec e governança de waivers | **Agente 99 (Vito, Slot 1)** investiga os 11 hotspots e 36 waivers (proibido renovar automaticamente); escrita restrita a arquivos AppSec/diagnóstico; refatoração de código de produto de terceiros somente via handoff ao respectivo dono. |

---

## 2. Matriz de Especialistas, Worktrees e Isolamento (Onda 2)

| Slot | Agente | Missão | Worktree (`dem-20261123-onda2/`) | Branch | Escrita Exclusiva | Banco PG (`5434`) / Porta / Temp |
|---:|---|---|---|---|---|---|
| 1 | **99 — Vito** | `DEM-O2-99-APPSEC` | `wt-99-appsec` | `agente/99-appsec-onda2-dem20261123` | `scripts/security/**` (exceto RLS), `.semgrep.yml`, `.trivyignore.yaml`, `docs/security/**` | Sem DB / `4299` / `/tmp/dem20261123-o2-wt99` |
| 2 | **02 — Bento** | `DEM-O2-02-HARNESS` | `wt-02-harness` | `agente/02-harness-onda2-dem20261123` | `tests/setup/**`, `tests/helpers/**`, `scripts/test/prepare-integration-env.js`, `vitest.*.config.ts` | `prospectordb_o2_wt02_test` / `4202` / `/tmp/dem20261123-o2-wt02` |
| 3 | **04 — Téo** | `DEM-O2-04-INTEGRATION` | `wt-04-integracao-o2` | `agente/04-integracao-onda2-dem20261123` | `tests/integration/**` | `prospectordb_o2_wt04_test` / `4204` / `/tmp/dem20261123-o2-wt04` |
| 4 | **90 — Hélio** | `DEM-O2-90-NGINX-P007` | `wt-90-nginx-p007` | `agente/90-nginx-p007-onda2-dem20261123` | `nginx/**`, `infrastructure/README.md` | Sem DB / `4290` / `/tmp/dem20261123-o2-wt90` |
| 5 | **94 — Tess** | `DEM-O2-94-CI-VISUAL` | `wt-94-ci-o2` | `agente/94-ci-onda2-dem20261123` | `.github/workflows/**`, `scripts/deploy/**` | Sem DB / `4294` / `/tmp/dem20261123-o2-wt94` |
| 6 | **08 — Dora** | `DEM-O2-08-LGPD-AUDITLOG` | `wt-08-lgpd` | `agente/08-lgpd-onda2-dem20261123` | `src/features/privacy/**`, `src/shared/services/dataSubjectErasure.service.ts` (dono único Onda 2) | `prospectordb_o2_wt08_test` / `4208` / `/tmp/dem20261123-o2-wt08` |
| 7 | **93 — Max** | `DEM-O2-93-DOCKER` | `wt-93-docker-o2` | `agente/93-docker-onda2-dem20261123` | `Dockerfile`, `docker-compose.yml`, `infrastructure/docker/**` | Sem DB / `4293` / `/tmp/dem20261123-o2-wt93` |
| 8 | **09 — Silas** | `DEM-O2-09-REVIEW` | `wt-09-auditoria-o2` | `agente/09-review-onda2-dem20261123` | `.agents/reviews/**` | Somente leitura / `/tmp/dem20261123-o2-wt09` |

- **Capacidade medida na abertura da Onda 2:** RAM livre **6,84 GB / 22,9 GB**, Disco `C:`: **31,51 GB livres**, 6 cores / 12 threads.
- **Fila de substituição controlada (pós-liberação de slot):** **Agente 10 (Mara)** para `src/lib/prisma.ts` (`isAuditableModel`/`deleteReason` em `CadenceSequence`/`AgentSession`).

---

## 3. Painel Vivo da Onda 2

| Slot | Agente | Missão | Status | SHA Inicial | SHA Atual | Parecer 09 |
|---:|---|---|---|---|---|---|
| 1 | 99 — Vito | `DEM-O2-99-APPSEC` | EM_EXECUÇÃO (Janela A) | `815a09305` | `815a09305` | PENDENTE |
| 2 | 02 — Bento | `DEM-O2-02-HARNESS` | FILA_RETOMADA_429 (Janela B) | `815a09305` | `815a09305` | PENDENTE |
| 3 | 04 — Téo | `DEM-O2-04-INTEGRATION` | FILA_RETOMADA_429 (Janela B) | `815a09305` | `815a09305` | PENDENTE |
| 4 | 90 — Hélio | `DEM-O2-90-NGINX-P007` | EM_EXECUÇÃO (Janela A) | `815a09305` | `815a09305` | PENDENTE |
| 5 | 94 — Tess | `DEM-O2-94-CI-VISUAL` | EM_EXECUÇÃO (Janela A) | `815a09305` | `815a09305` | PENDENTE |
| 6 | 08 — Dora | `DEM-O2-08-LGPD-AUDITLOG` | FILA_RETOMADA_429 (Janela B) | `815a09305` | `815a09305` | PENDENTE |
| 7 | 93 — Max | `DEM-O2-93-DOCKER` | FILA_RETOMADA_429 (Janela B) | `815a09305` | `815a09305` | PENDENTE |
| 8 | 09 — Silas | `DEM-O2-09-REVIEW` | ATIVO (`815a09305` APROVADO; aguardando Onda 2) | `815a09305` | `ef34d779f` | — |
