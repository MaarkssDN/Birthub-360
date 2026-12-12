# ORDEM DE MERGE — PRs rascunho abertos (levantamento de 2026-12-07, estado reatualizado)

Autor: sessão Claude Code (proposta para o Agente 00 — Astra). Status: **PROPOSTA, NO-GO mantido**.
Nada foi mergeado, fechado ou movido. Este documento **não autoriza merge**: cada merge exige ordem humana e
parecer `APROVADO` do Agente 09 (Silas) para o SHA exato (AGENTS.md §21, §40; Tess/94 executa o Git).
Complementa `docs/orchestration/ORDEM_TRABALHO_PENDENTES.md` (PR #697, ainda não mergeado), que define a ordem
de *tratamento* por categoria mas não a sequência por PR e cobre só 75 dos rascunhos.

## 1. Situação verificada (GitHub, 2026-12-07, reconsulta após as correções do #567)
- **126 PRs rascunho abertos** (exclui este PR, #701): #505, #549 e #575–#698. 118 têm base `integracao/consolidacao-final`;
  8 têm base `main` (#505, #549, #577, #578, #579, #581, #582 e #694).
- **#567** (não é rascunho): `integracao/consolidacao-final` → `main`. É o tronco; os rascunhos apontam para a cabeça dele.
  Hoje a base remota está em `500b5272` (lote 1 CodeQL, **REPROVADO** pelo 09 por ACH-01/ACH-02, em correção) e há mais 11 merges
  de agentes aguardando push e nova auditoria. Cada push muda o SHA e envelhece as colunas de estado abaixo.
- Estado GitHub dos 126: **3 limpos, 66 sem conflito com checks pendentes/falhos, 57 com CONFLITO** (`dirty`).
  Antes do avanço da base (levantamento de manhã): 4 limpos, 68 pendentes/falhos, 52 conflito. Nenhum tem parecer 09 por SHA.
- Dos **82 a mergear** (fases 0–7): 3 limpos, 24 pendentes/falhos, **55 com conflito**. Dos **44 "nunca mergear"**: 42 pendentes/falhos, 2 conflito.
- **Nenhum rascunho foi mergeado ou fechado.** As 12 branches de agentes de hoje (CodeQL e Schemathesis do #567) não são rascunhos:
  não têm PR e entram direto no tronco, sob auditoria do 09.
- Existiam antes disto: AGENTS.md §19 (ordem genérica de integração) e `ORDEM_TRABALHO_PENDENTES.md` §4 (categorias).
  Não existia lista de merge por PR.

## 2. Regras que governam a ordem
1. **Tronco primeiro.** Mergear um rascunho em `consolidacao-final` muda o SHA do #567 e invalida a aprovação dele
   (AGENTS.md §40). Sequência proposta: decidir o #567 (gates + parecer 09) → só então tratar os rascunhos, retargetados
   para `main` ou para a nova ponta. **DECISÃO HUMANA:** confirmar essa sequência ou escolher "rascunhos antes, #567 por último".
2. **Ordem de domínio (AGENTS.md §19):** schema/contratos → segurança/LGPD → domínio → UX → infra → docs → QA.
   Exceção justificada: docs de orquestração e o gate de CI (#697, #659) entram antes, porque os gates seguintes dependem deles.
3. **Levas de 2–3 merges com gate** (`npx tsc --noEmit`, `npm run lint`, testes da área; gate de integração a cada leva, §21/§28).
   Falhou: reverter o merge culpado e devolver ao dono.
4. **Propriedade:** conferir `.agents/MATRIZ_PROPRIEDADE.md`. `prisma/schema.prisma` (11), migrações (12), `src/App.tsx` (31),
   `.github/workflows/**` (94) exigem o dono. `server.ts` e `package.json` exigem 00 e aprovação humana.
5. **Duplicatas e alternativas:** onde a tabela diz "duplicata" ou "alternativa", mergear **um** e fechar o outro.
6. **Cofres nunca são mergeados** (§2.1b do documento anterior: #662–#693, #695, #696, #698 trazem e-mails de teste e e-mails
   pessoais do dono). O repositório é público (AGENTS.md §24).
7. **Conflito** = o rascunho precisa ser atualizado pelo dono da branch (sem force-push em histórico compartilhado, §17)
   ou ter o conteúdo comparado ao que o #567 já contém. Muitos conflitos indicam conteúdo já absorvido: triar antes de reescrever.

## 3. Como ler a tabela
A numeração em **Ordem** é a sequência proposta. "Estado GitHub": *limpo* = sem conflito e checks verdes;
*checks pendentes/falhos* = sem conflito, mas CI não verde; *CONFLITO* = não mergeável sem atualização.
A classificação de fase foi feita por **nome da branch, título e tamanho do diff**. O conteúdo de cada PR **não foi
auditado** nesta etapa (NÃO EXECUTADO); o 09 e o dono do domínio confirmam a fase antes do merge.

## 4. Sequência proposta

### Fase 0 — pré-requisitos (docs e CI)

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 1 | #697 | `docs/ordem-trabalho-pendentes-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | docs de orquestração; mergear antes de tudo (só documentação) |
| 2 | #659 | `agente/94-ci-validate-rules-schemathesis-20261205` | `consolidacao-final` | 2 | 2 | CONFLITO | habilita o gate `validate-agent-rules` para branches `consolidacao-<slug>`; pré-requisito dos gates seguintes |

### Fase 1 — schema, migrações e contratos

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 3 | #635 | `onda-035/dados-migracoes` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | migrações de dados: handoff para Pietro (11)/Vera (12) antes do merge |
| 4 | #587 | `agente/21-openapi-fuzz-404` | `consolidacao-final` | 3 | 3 | CONFLITO | contrato OpenAPI/fuzz 404 |
| 5 | #588 | `agente/21-openapi-fuzz-503` | `consolidacao-final` | 1 | 1 | limpo | contrato OpenAPI/fuzz 503; clean, pode ir primeiro |

### Fase 2 — segurança aplicada, tenancy e LGPD

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 6 | #650 | `onda-045/p0-seguranca` | `consolidacao-final` | 2 | 1 | CONFLITO | P0 segurança |
| 7 | #628 | `onda-029/pii-logs` | `consolidacao-final` | 6 | 1 | CONFLITO | PII em logs (LGPD) |
| 8 | #600 | `devin/20261204-sanitizer-pii` | `consolidacao-final` | 9 | 2 | CONFLITO | sanitizer PII; conflito a resolver |
| 9 | #646 | `onda-035/security-suite` | `consolidacao-final` | 20 | 1 | CONFLITO | suíte de segurança |
| 10 | #621 | `onda-020/p2-security-suite` | `consolidacao-final` | 7 | 1 | CONFLITO | IDÊNTICO em escopo a #646? conferir; manter só um |
| 11 | #629 | `onda-029/waivers` | `consolidacao-final` | 6 | 1 | CONFLITO | waivers Trivy (RES-045); principal |
| 12 | #630 | `onda-029/waivers-preservacao` | `consolidacao-final` | 8 | 2 | CONFLITO | ALTERNATIVA a #629 (superconjunto); escolher um dos dois |
| 13 | #606 | `fix/onda009-trivy-waivers-20261129` | `consolidacao-final` | 5 | 1 | CONFLITO | waivers/RES-045: conferir sobreposição com #629 antes de mergear |
| 14 | #595 | `agente/99-res045-waivers-trivy` | `consolidacao-final` | 1 | 1 | CONFLITO | waivers/RES-045: conferir sobreposição com #629 antes de mergear |
| 15 | #584 | `agente/08-res045-waivers-doc-e-auditlog` | `consolidacao-final` | 15 | 1 | CONFLITO | waivers/RES-045: conferir sobreposição com #629 antes de mergear |
| 16 | #593 | `agente/50-dailyplan-idor-s50-preservacao` | `consolidacao-final` | 5 | 2 | CONFLITO | IDOR DailyPlan (Squad 50); segurança de tenancy |
| 17 | #625 | `onda-022/p2-privacidade` | `consolidacao-final` | 13 | 4 | CONFLITO | privacidade/consentimento WhatsApp; 07 (Íris) e 08 (Dora) devem opinar |
| 18 | #626 | `onda-022/pend135-whatsapp-consent` | `consolidacao-final` | 27 | 6 | CONFLITO | privacidade/consentimento WhatsApp; 07 (Íris) e 08 (Dora) devem opinar |
| 19 | #643 | `onda-035/privacidade-whatsapp` | `consolidacao-final` | 9 | 1 | CONFLITO | privacidade/consentimento WhatsApp; 07 (Íris) e 08 (Dora) devem opinar |
| 20 | #660 | `preservacao/devin-stop-whatsapp-20261205` | `consolidacao-final` | 4 | 1 | checks pendentes/falhos | opt-out STOP WhatsApp (testes + optout.service); trata como código, não como cofre |
| 21 | #611 | `handoff/96-session-password-hash-preservacao` | `consolidacao-final` | 1 | 1 | checks pendentes/falhos | handoff 96: hash de senha de sessão |
| 22 | #505 | `agente/97-b02-testes-servico` | `main` | 31 | 6 | CONFLITO | B-02: testes do /api/google/disconnect; base `main` (retargetar para a nova ponta); só triado por título, conteúdo não auditado |

### Fase 3 — domínio (Bitrix, voz, WhatsApp, CRM, IA)

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 23 | #598 | `devin/20261204-bitrix-sync-ttl` | `consolidacao-final` | 12 | 1 | CONFLITO | Bitrix sync TTL (B-11) |
| 24 | #608 | `fix/pend140-onda012-whatsapp-email` | `consolidacao-final` | 12 | 1 | CONFLITO | WhatsApp/e-mail pend140 |
| 25 | #601 | `devin/20261204-voz-b07` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | voz B-07 |
| 26 | #599 | `devin/20261204-featureflag-p2021` | `consolidacao-final` | 4 | 1 | checks pendentes/falhos | feature flag p2021 |
| 27 | #612 | `harvest/044-b-swarm60-voz` | `consolidacao-final` | 43 | 2 | CONFLITO | voz Squad 60 (harvest) |
| 28 | #622 | `onda-021/p2-integracoes` | `consolidacao-final` | 25 | 1 | CONFLITO | integrações P2; principal |
| 29 | #640 | `onda-035/integracoes-p0` | `consolidacao-final` | 25 | 1 | CONFLITO | DUPLICATA de #622 (mesmos 25 arquivos, +2703/-108); não mergear os dois |
| 30 | #623 | `onda-021/p2-integracoes-preservacao` | `consolidacao-final` | 29 | 2 | CONFLITO | superconjuntos de #622; só se triagem achar conteúdo extra |
| 31 | #624 | `onda-021/p2-integracoes-transplante` | `consolidacao-final` | 43 | 4 | CONFLITO | superconjuntos de #622; só se triagem achar conteúdo extra |
| 32 | #639 | `onda-035/integracoes-email` | `consolidacao-final` | 8 | 1 | CONFLITO | integrações e-mail |
| 33 | #634 | `onda-035/crm-cadencias` | `consolidacao-final` | 26 | 1 | CONFLITO | cadências CRM |
| 34 | #644 | `onda-035/prospeccao-outbound` | `consolidacao-final` | 10 | 1 | CONFLITO | prospecção outbound |
| 35 | #637 | `onda-035/ia-voice-hub` | `consolidacao-final` | 36 | 1 | CONFLITO | IA / Voice Hub |
| 36 | #603 | `feat/gemini-api-suite` | `consolidacao-final` | 6 | 1 | checks pendentes/falhos | suíte Gemini |

### Fase 4 — UX e design

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 37 | #591 | `agente/33-tokens-fundamentos` | `consolidacao-final` | 3 | 1 | limpo | tokens (33); clean, primeiro da fase |
| 38 | #590 | `agente/33-componentes-base` | `consolidacao-final` | 21 | 2 | CONFLITO | componentes base (33); depende de #591 |
| 39 | #589 | `agente/30-aurora-glass-v32` | `consolidacao-final` | 21 | 1 | CONFLITO | aurora glass v32 (30) |
| 40 | #604 | `feat/pend140-dashboard-ui-aurora-v2` | `consolidacao-final` | 89 | 1 | CONFLITO | dashboard aurora v2 |
| 41 | #614 | `integracao/identidade-unificada` | `consolidacao-final` | 144 | 2 | CONFLITO | identidade visual unificada: escolher entre #614 e #638 (sobrepõem tema) |
| 42 | #638 | `onda-035/identidade-visual` | `consolidacao-final` | 65 | 1 | CONFLITO | identidade visual unificada: escolher entre #614 e #638 (sobrepõem tema) |
| 43 | #647 | `onda-035/ux-produto` | `consolidacao-final` | 31 | 1 | CONFLITO | UX produto |
| 44 | #642 | `onda-035/mobile-pwa` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | mobile/PWA |
| 45 | #656 | `preservacao/preview-design-v2` | `consolidacao-final` | 14 | 1 | checks pendentes/falhos | preservação de design: só se triagem achar conteúdo único |
| 46 | #657 | `reconstruct_ux_ui_system-preservacao` | `consolidacao-final` | 22 | 3 | CONFLITO | preservação de design: só se triagem achar conteúdo único |

### Fase 5 — infraestrutura, CI e Docker

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 47 | #594 | `agente/94-ci-eol-allowghsas` | `consolidacao-final` | 4 | 2 | CONFLITO | CI EOL/allow GHSAs (94) |
| 48 | #631 | `onda-033-docker-hardening` | `consolidacao-final` | 9 | 3 | CONFLITO | Docker hardening |
| 49 | #607 | `fix/onda7-biome-format-v2` | `consolidacao-final` | 27 | 2 | CONFLITO | format Biome |
| 50 | #609 | `fix_remote_gates_squad100` | `consolidacao-final` | 28 | 2 | CONFLITO | gates remotos squad 100 |
| 51 | #615 | `integracao/lote-5` | `consolidacao-final` | 21 | 3 | CONFLITO | integração lote-5 |
| 52 | #616 | `integracao/onda-8` | `consolidacao-final` | 40 | 4 | CONFLITO | integração onda-8; principal |
| 53 | #617 | `integracao/onda-8-preservacao` | `consolidacao-final` | 41 | 5 | CONFLITO | ALTERNATIVA a #616 (+1 commit); escolher um |
| 54 | #645 | `onda-035/saneamento-homologacao` | `consolidacao-final` | 16 | 1 | CONFLITO | saneamento/homologação |

### Fase 6 — documentação, governança e preservação de baixo risco

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 55 | #597 | `chore/pend140-governance-docs-k6` | `consolidacao-final` | 76 | 1 | CONFLITO | docs de governança/k6 (76 arquivos) |
| 56 | #602 | `docs/design-fase0-adr` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | ADR de design fase 0; principal |
| 57 | #648 | `onda-037-catalogo-21-c1` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | DUPLICATA de #602 (mesmos 5 arquivos, +385/-5) |
| 58 | #649 | `onda-037/catalogo-21-c1-preservacao` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | catálogo 21 c1; só docs; conferir |
| 59 | #636 | `onda-035/governanca-agents` | `consolidacao-final` | 71 | 2 | checks pendentes/falhos | governança de agentes (71 arquivos, +21k); exige 00 e decisão humana |
| 60 | #613 | `integracao/candidata-consolidada-20261129` | `consolidacao-final` | 1 | 1 | checks pendentes/falhos | documentos/preservação de baixo risco; triar um a um |
| 61 | #610 | `global_birthub_audit_diagnosis-preservacao` | `consolidacao-final` | 1 | 1 | checks pendentes/falhos | documentos/preservação de baixo risco; triar um a um |
| 62 | #596 | `analyze_merged_worktrees-preservacao` | `consolidacao-final` | 16 | 1 | checks pendentes/falhos | documentos/preservação de baixo risco; triar um a um |
| 63 | #654 | `preservacao/bh-audit-a08` | `consolidacao-final` | 14 | 2 | CONFLITO | documentos/preservação de baixo risco; triar um a um |
| 64 | #658 | `recuperacao/onda-consolidacao-20261124` | `consolidacao-final` | 61 | 8 | CONFLITO | documentos/preservação de baixo risco; triar um a um |

### Fase 7 — QA, testes e Sonar S1

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| 65 | #619 | `onda-003/pend101-recuperacao-testes` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | recuperação de testes pend101 |
| 66 | #627 | `onda-023/p2-cobertura-preservacao` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | cobertura P2 (testes) |
| 67 | #641 | `onda-035/misc-triagem` | `consolidacao-final` | 17 | 1 | CONFLITO | misc-triagem: sobrepõe #627 (+4617 vs +4616); manter só um |
| 68 | #651 | `onda-046/context-lean-validators` | `consolidacao-final` | 28 | 9 | checks pendentes/falhos | context-lean validators (9 commits); parecer do 09 por SHA |
| 69 | #632 | `onda-034/t02-reativar-integrar-preservacao` | `consolidacao-final` | 5 | 1 | CONFLITO | preservação de testes/integração; só se triagem achar conteúdo único |
| 70 | #633 | `onda-034/t06-testes-e2e-preservacao` | `consolidacao-final` | 1 | 1 | CONFLITO | preservação de testes/integração; só se triagem achar conteúdo único |
| 71 | #653 | `parallel_task_force_worktrees-preservacao` | `consolidacao-final` | 5 | 1 | CONFLITO | preservação de testes/integração; só se triagem achar conteúdo único |
| 72 | #585 | `agente/102-candidata-format-tsc-verde` | `consolidacao-final` | 10 | 2 | CONFLITO | format + tsc verde (102); conflito |
| 73 | #586 | `agente/102-celula-01-urlparams-preservacao` | `consolidacao-final` | 1 | 1 | checks pendentes/falhos | preservação mínima; triar |
| 74 | #592 | `agente/42-stage-transitions-s40-preservacao` | `consolidacao-final` | 1 | 1 | limpo | preservação mínima; triar |
| 75 | #605 | `fix/onda003-pr549-ci` | `consolidacao-final` | 139 | 28 | CONFLITO | pilha de CI do PR #549 (28 commits); principal se for mergear |
| 76 | #618 | `onda-003/ci-format-cont-20261129` | `consolidacao-final` | 137 | 29 | CONFLITO | DUPLICATAS da pilha #605 (mesmas ~137 arquivos); não mergear |
| 77 | #620 | `onda-018/p2-pr549` | `consolidacao-final` | 137 | 29 | CONFLITO | DUPLICATAS da pilha #605 (mesmas ~137 arquivos); não mergear |
| 78 | #652 | `onda003/t03-ci-fix` | `consolidacao-final` | 134 | 28 | CONFLITO | DUPLICATAS da pilha #605 (mesmas ~137 arquivos); não mergear |
| 79 | #576 | `Claudinho/agente-40-sonar-s1-ab70d3` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | Sonar S1 (base correta); gate por SHA com Silas (09) |
| 80 | #580 | `Claudinho/agente-56-sonar-s1-e2cfe3` | `consolidacao-final` | 1 | 1 | checks pendentes/falhos | Sonar S1 (base correta); gate por SHA com Silas (09) |
| 81 | #583 | `Claudinho/agente-70-sonar-s1-d135cf` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | Sonar S1 (base correta); gate por SHA com Silas (09) |
| 82 | #575 | `Claudinho/agente-36-sonar-s1-2e3e46` | `consolidacao-final` | 6 | 2 | checks pendentes/falhos | Sonar S1 (base correta); gate por SHA com Silas (09) |

### Nunca mergear (cofres, duplicatas de base e validação de CI)

| Ordem | PR | Branch | Base | Arq. | Commits | Estado GitHub | Observação |
|---|---|---|---|---|---|---|---|
| — | #577 | `Claudinho/agente-43-sonar-s1-0085f4` | `main` | 595 | 220 | checks pendentes/falhos | base `main` com 220 commits (cópia do #567); mergear duplicaria o tronco. Reabrir rebaseado em `consolidacao-final` (só 580 e 583 já estão certos) |
| — | #578 | `Claudinho/agente-52-sonar-s1-309009` | `main` | 596 | 220 | checks pendentes/falhos | base `main` com 220 commits (cópia do #567); mergear duplicaria o tronco. Reabrir rebaseado em `consolidacao-final` (só 580 e 583 já estão certos) |
| — | #579 | `Claudinho/agente-56-sonar-s1-e2cfe3` | `main` | 595 | 220 | checks pendentes/falhos | base `main` com 220 commits (cópia do #567); mergear duplicaria o tronco. Reabrir rebaseado em `consolidacao-final` (só 580 e 583 já estão certos) |
| — | #581 | `Claudinho/agente-60-sonar-s1-16c730` | `main` | 596 | 220 | checks pendentes/falhos | base `main` com 220 commits (cópia do #567); mergear duplicaria o tronco. Reabrir rebaseado em `consolidacao-final` (só 580 e 583 já estão certos) |
| — | #582 | `Claudinho/agente-70-sonar-s1-d135cf` | `main` | 599 | 220 | checks pendentes/falhos | base `main` com 220 commits (cópia do #567); mergear duplicaria o tronco. Reabrir rebaseado em `consolidacao-final` (só 580 e 583 já estão certos) |
| — | #694 | `integracao/consolidacao-pr567-ci-20261205` | `main` | 634 | 232 | checks pendentes/falhos | só validação de CI do #567 (própria descrição proíbe merge/deploy) |
| — | #661 | `preservacao/onda-046-parecer-modificado-20261205` | `consolidacao-final` | 28 | 10 | checks pendentes/falhos | parecer 09 modificado localmente: revisar; invalida hash se aprovado |
| — | #655 | `preservacao/onda-028-stash-d-e-a6cbe11` | `consolidacao-final` | 939 | 2 | CONFLITO | 939 arquivos, +392k linhas (stash); cofre, não é para merge |
| — | #662 | `preservacao/wt028-analyze-merged-worktrees-20261205` | `consolidacao-final` | 17 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #663 | `preservacao/wt002-agente-09-audit-onda3-20261205` | `consolidacao-final` | 10 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #664 | `preservacao/wt008-agente-41-activities-onda3-20261205` | `consolidacao-final` | 12 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #665 | `preservacao/wt009-agente-42-crm-kanban-onda3-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #666 | `preservacao/wt011-agente-45-crm-agenda-onda3-20261205` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #667 | `preservacao/wt014-chore-handoff-devin-consolidacao-global--20261205` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #668 | `preservacao/wt017-agente-04-env-isolado-s00-20261205` | `consolidacao-final` | 180 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #669 | `preservacao/wt019-agente-42-stage-transitions-s40-20261205` | `consolidacao-final` | 7 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #670 | `preservacao/wt020-agente-44-cadence-contracts-s40-20261205` | `consolidacao-final` | 178 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #671 | `preservacao/wt021-agente-50-dailyplan-idor-s50-20261205` | `consolidacao-final` | 179 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #672 | `preservacao/wt022-agente-60-voice-hub-inventory-s60-20261205` | `consolidacao-final` | 184 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #673 | `preservacao/wt023-agente-96-sessions-cookies-s90-20261205` | `consolidacao-final` | 183 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #674 | `preservacao/wt026-swarm-e2e-fixer-dbf34750-20261205` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #675 | `preservacao/wt027-swarm-integ-fixer-81288195-20261205` | `consolidacao-final` | 10 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #676 | `preservacao/wt032-feat-consolidacao-ondas-p0-20261129-20261205` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #677 | `preservacao/wt033-parallel-task-force-worktrees-20261205` | `consolidacao-final` | 6 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #678 | `preservacao/wt034-agente-33-componentes-base-20261205` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #679 | `preservacao/wt040-onda-046-context-lean-validators-20261205` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #680 | `preservacao/wt042-onda-037-catalogo-21-c1-20261205` | `consolidacao-final` | 540 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #681 | `preservacao/wt043-integracao-onda-8-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #682 | `preservacao/wt044-agente-99-waivers-saneamento-mirrors-20261205` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #683 | `preservacao/wt046-agente-08-deps-audit-20261201-20261205` | `consolidacao-final` | 6 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #684 | `preservacao/wt047-onda-033-backup-logico-producao-20261205` | `consolidacao-final` | 8 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #685 | `preservacao/wt051-integracao-consolidacao-dem20261123-cand-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #686 | `preservacao/wt068-onda-023-p2-cobertura-20261205` | `consolidacao-final` | 7 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #687 | `preservacao/wt069-onda-023-pend131-mutantes-20261205` | `consolidacao-final` | 7 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #688 | `preservacao/wt070-onda-027-pend139-174-testes-orfaos-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #689 | `preservacao/wt074-onda-029-waivers-20261205` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #690 | `preservacao/wt076-onda-032-pend184-app-metrics-20261205` | `consolidacao-final` | 3 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #691 | `preservacao/wt078-onda-034-t02-reativar-integrar-20261205` | `consolidacao-final` | 10 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #692 | `preservacao/wt081-onda-034-t06-testes-e2e-20261205` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #693 | `preservacao/wt082-onda-035-integracoes-p0-20261205` | `consolidacao-final` | 18 | 1 | checks pendentes/falhos | cofre de preservação `.agents/preservacao/<nome>/`; nunca mergear (PRs contêm e-mails de teste e e-mails pessoais, ver ORDEM_TRABALHO §2.1b) |
| — | #695 | `preservacao/wt105-agente-102-celula-01-urlparams-20261205` | `consolidacao-final` | 2 | 1 | checks pendentes/falhos | cofre de preservação; nunca mergear sem varredura de PII |
| — | #696 | `preservacao/wt107-maarkssdn-auditoria-lotes-1-3-4-6-20261205` | `consolidacao-final` | 5 | 1 | checks pendentes/falhos | cofre de preservação; nunca mergear sem varredura de PII |
| — | #698 | `preservacao/e-backup-residuos-20261205` | `consolidacao-final` | 33 | 1 | checks pendentes/falhos | cofre de preservação; nunca mergear sem varredura de PII |
| — | #549 | `agente/00-recuperacao-onda-consolidacao-20261124` | `main` | 137 | 28 | CONFLITO | recuperação de onda de 24/11 (28 commits, base `main`, CONFLITO); provável conteúdo já absorvido pelo #567: triar antes de qualquer decisão |


## 5. Pendências e decisões humanas
- **Sequência #567 × rascunhos** (§2.1): decisão humana.
- **Escolha de duplicatas/alternativas**: #629×#630, #622×#640×#623×#624, #616×#617, #614×#638, #627×#641, #602×#648,
  #605×#618×#620×#652, #621×#646. Recomendação: o PR de menor escopo que contém o conteúdo único; fechar os demais com nota.
- **Sonar S1 (#577, #578, #579, #581, #582)**: reabrir rebaseados em `consolidacao-final` (hoje só #575, #576, #580, #583 estão
  na base certa; #577/#578/#579/#581/#582 carregam 220 commits do tronco).
- **#661**: o parecer 09 modificado precisa de nova revisão; mexer em parecer aprovado invalida o hash.
- **PII nos cofres**: revisar antes de qualquer destino final. Nunca mergear.
- **Revalidar este documento** quando o #567 mudar de SHA ou algum rascunho for mergeado/fechado: as colunas de estado envelhecem.
- Este documento é docs puro; também depende de parecer 09 para entrar (AGENTS.md §40: o autor não aprova a própria entrega).
