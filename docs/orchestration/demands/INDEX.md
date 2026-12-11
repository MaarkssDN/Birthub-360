# Índice canônico de demandas (editado só pelo Agente 00)

| ID | Título | Responsável | Status | Atualizado |
|----|--------|-------------|--------|------------|
| DEM-20261112-001 | Teste do protocolo (00 ↔ 18) | 18 | CONCLUÍDA | 2026-11-12 |
| DEM-20261113-001 | Implantação e verificação do protocolo permanente no Devin | 00 | CONCLUÍDA | 2026-11-13 |
| DEM-20261113-002 | Execução do Backlog de Ondas — programa de 17 ondas (Onda 1 mergeada via PR #275) | 00 → 15/01/21 | EM_ANDAMENTO | 2026-11-28 |
| DEM-20261113-003 | Implantação Permanente do Protocolo Mestre Multiagente | 00 → 22/24 | BLOQUEADA_DECISAO_HUMANA | 2026-11-28 |
| DEM-20261113-004 | Nova Tela Inicial (Home) e Identidade dos 11 Módulos | 00 → 02/03/08/24 | CONCLUÍDA | 2026-11-14 |
| DEM-20261113-004† | Missão Mestre de Identidade Visual (auditoria + Brandbook V2 + DS + Motion) — colisão de ID com a DEM-004 acima; registros divergentes em branches distintas | 00 → subagentes (F01/F02/F03) | EM_VALIDAÇÃO (branch agente/00-identidade-v2, commit 07bfc7304) | 2026-10-14 |
| DEM-20261114-001 | Consolidação do Protocolo Mestre Permanente (re-emissão) | 00 → 22/24 | CONCLUÍDA | 2026-11-14 |
| DEM-20261114-002 | Matriz de handoffs e verificação dos resolvidos | 00 + clusters | AGUARDANDO_HOMOLOGACAO | 2026-11-28 |

| DEM-20261114-003 | Backlog de Ondas — Onda 4 (frontend/perf) + follow-ups Onda 2 | 00 → 23/09/03/08/02/06/01 | CONCLUÍDA (integrada em main via integracao/onda-4) | 2026-11-14 |
| DEM-20261114-006 | Backlog de Ondas — Onda 5 (UX states/i18n/onboarding + contraste + API contracts) + TAREFA-SANEAMENTO-011 | 00 → 02/03/18/14 | EM_ANDAMENTO (integração `origin/integracao/onda-5` mergeada em main via `b975fb74c7`; escopo sobreposto a DEM-20261116-001 — ver nota) | 2026-11-28 |

| DEM-20261116-001 | Backlog Ondas — Onda 5 backlog (UX/forms/a11y/API) | 00 → 02/03/18 | EM_ANDAMENTO (integração `origin/integracao/backlog-onda-5` mergeada em main via `f0824e5260`; **duplicata de escopo de DEM-20261114-006** — MEL-33..40 — ver nota) | 2026-11-28 |
| DEM-20261114-007 | Backlog de Ondas — Onda 6 (APIs, filas, resiliência — MEL-41..48) | 00 → 16/06/18/14/08 | EM_ANDAMENTO | 2026-11-15 |
| DEM-20261116-001 | Backlog Ondas — Onda 5 backlog (UX/forms/a11y/API) | 00 → 02/03/18 | EM_ANDAMENTO | 2026-11-16 |
| DEM-20261118-001 | Etapa 0 do Plano de Saneamento — Reconciliação PRs × Achados | 00 | CONCLUÍDA | 2026-11-20 |
| DEM-20261114-007 | Backlog de Ondas — Onda 6 (APIs, Filas e Resiliência — MEL-41..48) | 00 → 16/06/18/14/08 | EM_ANDAMENTO | 2026-11-28 |
| DEM-20261123-001 | Retomada global, Fase Zero e bloqueadores P0 | 00 (+94/99/03/09) | EM_VALIDAÇÃO (release NO-GO; nada publicado) | 2026-11-28 |
| DEM-20261128-001 | Pacote de homologação da DEM-20261114-002 (matriz de handoffs) | humano (deliberação) ← 00-Astra | AGUARDA DELIBERAÇÃO HUMANA | 2026-11-28 |
| DEM-20261128-002 | Decisão pendente DEM-20261113-003 — canal oficial 00↔agentes (opções A/B/C) | humano (deliberação) ← 00-Astra | AGUARDA DELIBERAÇÃO HUMANA | 2026-11-28 |

## Notas
- **Duplicata de escopo:** DEM-20261114-006 e DEM-20261116-001 descrevem a mesma Onda 5 do backlog (MEL-33..40), com branches de integração distintas (`integracao/onda-5` e `integracao/backlog-onda-5`, ambas mergeadas em `main`). Tratar como uma única frente ao homologar; encerramento de uma implica revisão da outra.
- **DEM-20261114-002**: checklist 100%, merge `ec8c96372` confirmado em `main` e PRs #311–#321/#327 verificados como MERGED via `gh` em 2026-11-28 — falta apenas homologação do usuário.
- **DEM-20261113-003**: bloqueada por decisão humana pendente (comunicação síncrona 00↔agentes) — escalada ao humano, não a agentes. Opções formalizadas em `DEM-20261128-002.md` (recomendação: registro estruturado).
- **DEM-20261128-001 / DEM-20261128-002**: emitidas na ONDA-002-T05 — homologação da DEM-20261114-002 e deliberação da DEM-20261113-003. Ambas AGUARDANDO DELIBERAÇÃO HUMANA; nenhum agente pode encerrá-las.

## Sessões conhecidas
| Agente | Sessão | Estado confirmado |
|--------|--------|-------------------|
| 00 | esta sessão (Orquestrador) | ativa |
| 18 | local_519bd6a6-3fea-41bf-811b-e9145523e32d | ativa, ack confirmado |
| demais | não criadas (criação sob demanda) | — |
- **DEM-20261209-SCHEMATHESIS-VALIDACAO**: EM_VALIDAÇÃO — PR #567; 5xx/ST204/ST108 fechados localmente, ST201/ST202/ST103 rebaixados a relatório por decisão do Marcelo, triagem por operação com a Zara (21). **#567 mergeado em `main` (`ceca45a4`, 2026-12-10)**; a triagem segue em DEM-20261210-SCHEMATHESIS-TRIAGEM.
- **DEM-20261209-SONAR-GATE**: PLANEJADA — pós-merge do #567; calibrar "código novo" por versão, contar cobertura de integração e reduzir duplicação (dono 00, prazo 2027-01-08).
- **DEM-20261210-HOTSPOTS-MODULARIZACAO**: EM_ANDAMENTO — branch `agente/modularizacao-hotspots-705` (base `a0a2d57d`), em paralelo ao #567; modularizar 4 hotspots do #705 (donos 36 e 41); execução concluída (537/786/450/852), gates estáticos consolidados verdes, test:unit em andamento, E2E pendente; PR só entra após o merge do #567.
- **DEM-20261210-SCHEMATHESIS-TRIAGEM**: PLANEJADA — pós-merge do #567; triagem por operação de ST201/ST202/ST103 (dono 21 Zara).
- **DEM-20261210-PARECER09-OPCIONAIS**: PLANEJADA — pós-merge do #567; itens opcionais dos pareceres do Silas (distribuídos por dono).
- **DEM-20261210-BACKLOG-POS-567**: PLANEJADA — pós-merge do #567; pendências fora do escopo do #567 (donos propostos, a confirmar).
