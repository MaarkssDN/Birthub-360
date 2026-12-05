# Lote 4 (Domínio) — Pré-análise de conflitos (SOMENTE LEITURA)
Agente 40 — Ravi · 2026-12-02 · Método: `git merge-tree --write-tree --name-only <alvo> <branch>` (nada escrito no repo além deste relatório).
Status: NÃO EXECUTADO merge real; previsão por simulação. Base simulada lote-2+lote-1: merge limpo (tree a77a1e8614).

## SHAs simulados
recovery/agente-45 79124a3364 · onda004-hotspots e67a451413 · cnpj 58dea69179 · calendar-cadence b5f803336b · onda012-bitrix-workers 52d7b4793f · onda013-voice-optout-ai 984795d620 · 102-urlparams fb6d5f201e · pend131-mutantes 238c108e19 · t06-bitrix-e2e 6c6010a78d

## Conflitos previstos
| Branch | vs abe2fbfafb | vs lote-1 / lote-2 | vs branches lote 3 | Regra |
|---|---|---|---|---|
| recovery/agente-45 | 45-para-04-atividades-agenda-bugs.md | idem | dezenas de docs .agents/** (base antiga) | Mergear PRIMEIRO. Handoff: manter texto da base + anexar seção de resolução do 45 (append, nunca apagar pedido). Conflitos .agents/** com lote-3 desaparecem porque a base já os contém: lado base. |
| fix/onda004-hotspots | LeadDetailDrawer.tsx, intelligence.routes.ts, marketIntelligenceCompany.service.ts, marketIntelligenceSampleData.ts | lote-1: LeadDetailDrawer; lote-2: os 4 | t04: cnpj.util.ts, enrichment.service.ts; pend135: whatsapp.service.ts, whatsappMessage.service.ts, whatsapp.service.send.test.ts | Estrutura (split) do onda004 + comportamento da base re-aplicado hunk a hunk nos arquivos extraídos. cnpj.util/enrichment: lado lote-3 (t04) para validação CNPJ fail-closed c/ DV. WhatsApp: lado pend135 (consentimento/opt-out) — onda004 só move código. |
| fix/pend140-cnpj | cold-email.service(+test), enrichment.service.ts, cnpjDiscovery.ts(+test) | idem | t04: cnpj.util.ts, enrichment.service.ts | Validação fail-closed com dígito verificador prevalece; nunca aceitar CNPJ só por formato. Splits idênticos ao onda004 (regra arquivos compartilhados): após onda004, reconferir. |
| fix/pend140-calendar-cadence | businessWindow.ts (cadence/domain), CadenceDispatchers.ts, cadenceRun.worker.ts, adaptiveMultichannelCadence, selfDrivingCrm, cadence-schedule-meeting.routes.test | lote-1/2: os 4 últimos | pend135: CadenceDispatchers.ts, cadenceTemplateRendering.test.ts | Janela comercial: fonte única src/shared/domain/businessWindow.ts; cadence/domain/businessWindow.ts = dono LOTE 3 (lado lote-3, sem alteração). P0-03: googleEventId = null quando sem evento real, nunca ID fabricado. Dispatchers: lado pend135 para gate de consentimento + hunks do pend140. |
| fix/pend140-onda012-bitrix-workers | followUp.worker.ts, bitrix.webhook.ts, worker-extracoes.ts | bitrix.webhook.ts, worker-extracoes.ts | pend135: followUp.worker.ts | X1b: integrar sobre ponta lote 3, hunk a hunk; falha de sync deve ficar visível (B-11). vs onda004: extraction.ts (aplicar fix no arquivo pós-split). |
| fix/pend140-onda013-voice-optout-ai | optout.service.ts | idem | 0 | Manter regra mais restritiva de opt-out (base + pend140). vs onda004: workflowRuntimeNodes.ts (aplicar no arquivo pós-split). |
| agente/102-celula-01-urlparams | 0 | 0 | 0 | limpo |
| onda-023/pend131-mutantes | 0 | 0 | 0 | limpo |
| harvest/044-b-onda034-t06-bitrix-e2e | 0 | 0 | 0 | limpo |

Cruzamentos L4xL4 relevantes: onda004 x bitrix-workers → extraction.ts; onda004 x voice-optout-ai → workflowRuntimeNodes.ts; recovery-45 x todos → só docs .agents/** (base antiga).

## Ordem proposta
1. recovery/agente-45 (1 conflito doc)
2. fix/onda004-hotspots-reconciled (estrutural; define arquivos pós-split) → PASSO 2b
3. fix/pend140-cnpj-prospecting
4. fix/pend140-calendar-cadence
5. fix/pend140-onda012-bitrix-workers
6. fix/pend140-onda013-voice-optout-ai
7. agente/102-celula-01-urlparams, onda-023/pend131-mutantes, harvest/044-b-onda034-t06-bitrix-e2e (limpos)
Gate a cada 2–3 merges (AGENTS.md §21).

## Linhas após onda004 (git show e67a451413:<arq> | wc -l)
Landing360 418 · Landing360Impeccable 883 · extraction 803 · leads.routes 795 · voice-hub design-system/index 632 · intelligence.routes 892 · marketIntelligenceCompany 621 · workflowRuntimeService 541 · LeadDetailDrawer 534 · PillarRegistry 727 · CommercialIntelligence 1230 (único > 1000 → manter exceção).
Outros listados em HOTSPOT_EXCEPTIONS na ref: CrmBoard 764, SwarmDashboard 932, accountIntelligence 858 (também <= 1000).
Ressalva: contagem na ref isolada; recontar após merges (hunks da base podem crescer arquivos).
