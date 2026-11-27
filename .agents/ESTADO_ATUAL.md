# ESTADO DA ONDA ATUAL — BIRTH HUB 360
*Última atualização: 2026-11-27 09:45:00 BRT*
*Atualizado por: Agente 00 (Astra) & Agente 09 (Silas)*

> **Atenção Runtimes:** Consulte este ficheiro para obter o contexto de execução atual sem necessidade de varrer os relatórios da pasta `.agents/runs/`.

## 1. Contexto da Onda e Status Global
- **Status Global da Plataforma:** **`NO-GO`** *(mantido até comprovação de todos os gates remotos de homologação e decisões humanas pendentes)*
- **Onda Ativa:** Fase 3 — Execução dos 100 Passos Lógicos (Backlog Squad 100 + Condições de Governança Fase 2 + Contingência de Hotspots)
- **Fase Atual:** `CONCLUIDO_AGUARDANDO_INTEGRACAO` (Gate técnico local `APROVADO` pelo Agente 09 Silas; integração Git retida aguardando autorização humana ao Agente 94 Tess conforme `AGENTS.md` §40)
- **Branch / Worktree de Trabalho:** `fix_remote_gates_squad100` (`C:/Users/Marcelo/.gemini/antigravity/worktrees/Birthub-360/fix_remote_gates_squad100`)
- **Base Commit (HEAD):** `d0e031af8124549d5494a67bcd87ad94e8db93e7`
- **Parecer Oficial do Gate:** `.agents/reviews/parecer-09-100-passos-logicos-squad100-fase3-20261126.md` (`APROVADO` — 58/58 testes unitários verdes, 10/10 arquivos Biome limpos, `check-hotspots` e `check-rls-coverage` verdes)
- **Matriz Definitiva dos 100 Agentes:** `.agents/runs/MATRIZ_DEFINITIVA_100_AGENTES_20261127.md`
- **Relatório Consolidado da Fase 3:** `.agents/runs/execucao-100-passos-logicos-20261126.md`

## 2. Entregas da Fase 3 (Preservadas na Working Tree — Aguardando Integração Autorizada)
- [x] **SQ100-01 (Squad 40 · CRM Board URL Params):** `handleFunnelChange` em `src/hooks/useCrmBoardUrlParams.ts` preserva filtros ativos (`owner`, `q`, `enrichment`, `temp`), remove `lead` e alterna `funnel` (`tests/unit/hooks/useCrmBoardUrlParams.test.tsx` — 3/3 PASS).
- [x] **SQ100-02 & SQ100-03 (Squad 80 · Mobile Parity & Deep Links):** `CRM360_PARITY_ENDPOINT_MAP` em `src/mobile/index.ts` alinhado aos 7 endpoints HTTP reais montados em `src/bootstrap/routes.ts` (eliminado prefixo morto `/api/crm360`) e paridade do contrato `birthhub360://<tab>` verificada (`tests/unit/mobile/onda3MobileSquad80.test.ts` e `tests/unit/mobile/deeplinksHandler.test.ts` — 16/16 PASS).
- [x] **SQ100-04 (Squad 40 · CRM360 Board Pipeline Filter):** `getBoardLeads` em `src/features/crm360/infra/PrismaCrm360Repository.ts` inclui registros legados/órfãos (`pipelineId: null`) ao consultar o pipeline default, mantendo isolamento estrito por `organizationId` e `funnel` (`tests/unit/features/crm360/infra/PrismaCrm360Repository.test.ts` — 9/9 PASS).
- [x] **SQ100-05 (Squad 00 / Squad 100 · Roster do Agent Bus):** Diagnosticado em `.agents/runs/squad-100/diagnostico-ressalva-05-roster-divergencia.md`; mantida a Opção (c) (`.agents/bus/roster.json` preservado com 57 entradas sem sobrescrever as 26 legadas; expansão para 131 IDs classificada como **Aguardando decisão humana**).
- [x] **Condição C-1 / ACH-03 (Squad 60 · Sanitizer PII HTML Entities):** `decodeHtmlEntities` implementado em `src/features/notifications/templates/sanitizer.ts` (3 passadas convergentes, entidades decimais/hexadecimais com zeros à esquerda e `;` opcional, 24 entidades nomeadas e remoção de zero-width/soft-hyphen) antes da varredura fail-closed de PII (`tests/unit/features/notifications/templates/sanitizer.test.ts` — 23/23 PASS).
- [x] **Condição C-2 / B-07 (Squad 60 · Voice Transfer Persistence & Physical Verification):** `handleTransferCall` em `src/features/voice/voice-command-executor.service.ts` exige `organizationId` e `leadId`/`dealId`, persiste `prisma.activity.create` e retorna `executed: false, verified: false, error: 'TELEPHONY_TRANSFER_NOT_EXECUTED'` quando `sipTransferConfirmed !== true`, impedindo falso-positivo B-07 (`tests/unit/features/voice/voice-command-executor.test.ts` — 7/7 PASS).
- [x] **Condição C-3 (Regra do Primeiro Consumidor):** Verificada sem violação; as 7 fundações permanecem exigindo handoff formal antes do primeiro wiring em produção.
- [x] **Condição C-4 & Contingência de 11 Hotspots (Squad 90/00 · Governança):** `src/lib/queue/AGENTS.md` e `src/features/prospecting/AGENTS.md` reconciliados com `.agents/MATRIZ_PROPRIEDADE.md`; `docs/architecture/HOTSPOT_EXCEPTIONS.md` registrado como dívida técnica temporária com donos do roster de 100 agentes, planos de resolução e vencimento em `2026-12-14` (`check:hotspots` e `check-rls-coverage` — PASS).

## 3. Pendências e Decisões Humanas Mapeadas
- **Pendente (Squad 00/40 — Handoff `handoff-100-para-04-40-saneamento-estagios-crm.md`):** Ajuste de massa `funnel: LeadFunnel.Negocio` em 3 suítes de integração (`dealClosureGate.test.ts`, `rbac-e2e-crm-operations.test.ts`, `crm-stage-transitions.test.ts`) e formatação Biome em 26 arquivos da Onda 7 na linha principal.
- **Aguardando decisão humana:** (1) `SQ100-05` — política para as 26 entradas legadas do `.agents/bus/roster.json`; (2) 5 conflitos de ownership de diretórios órfãos em `.agents/runs/proposta-ownership-orfaos-20261125.md`; (3) autorização ao Agente 94 (Tess) para commit/integração do working tree auditado.
