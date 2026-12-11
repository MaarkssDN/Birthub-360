- De: 11 (Pietro)
- Para: 70 (Orion) e Squad 60 (settingRepository)
- Onda: DEM-20261211-010
- Status: aberto
- Prioridade: alto

## Problema / alteração necessária (código fora do meu domínio)
1. `src/lib/ai/usage-log.ts` e o gateway: gravar `success` e `errorCode` também nas FALHAS (hoje só sucesso é
   logado). No INSERT raw sem tenant (`usage-log.ts:38-43`) incluir as 2 colunas novas.
2. Voltar os 4 serviços ajustados em #567 (`modelBenchmark`, `proactiveAlerts`, `successPrediction`,
   `swarmRealtimeDashboard`) a derivar sucesso/erro de `AILog.success`; hoje `successful = logs.length` e
   `errorRate = 0` com comentário. Só depois disso a taxa de sucesso volta a ser sinal real.
3. `agentMemory.store.ts`: remover o ramo `organizationId === null` (lançar erro) e passar `leadId` junto de
   `contactId` em `saveAgentMemory`. Depois disso `AgentMemory.organizationId` pode virar NOT NULL.
4. Squad 60: estreitar `upsertSetting/findSetting` para `organizationId: string` se não houver config global
   real; checar produção; então `Setting.organizationId` pode virar NOT NULL.

## Teste esperado
Teste de falha do gateway grava `success=false, errorCode`; tsc verde.
