- De: 11 (Pietro)
- Para: 07 (Íris) e 08 (Dora)
- Onda: DEM-20261211-010
- Status: aberto
- Prioridade: alto
- Bloqueador-ref: B-13

## Problema
Apagamento/portabilidade do titular precisa localizar a memória de agente sem varrer o JSON `messages`.
`AgentMemory` já tinha `contactId`; agora tem também `leadId` (ambos opcionais, sem FK, indexados por
organização). `AILog.errorCode` guarda só código curto da falha — NÃO pode conter PII nem mensagem de erro
do provedor.

## Alteração necessária
- 08: incluir `AgentMemory` (where organizationId + leadId/contactId) em `dataSubjectErasure.service.ts` e
  `dataSubjectPortability.service.ts` (arquivos de `src/shared/services`, fora do meu escopo).
- 07: registrar no inventário de tratamento: base legal/retenção de `AgentMemory.messages` (conteúdo livre,
  pode ter PII) e que `AILog.errorCode` é enum curto sem PII; confirmar que prompts em `Prompt.history` e
  `PromptExperiment.variants` não carregam dados pessoais.
- Linhas AgentMemory antigas ficam com `leadId` NULL: o apagamento deve também cobrir por `sessionId`
  quando não houver vínculo estruturado, até o 70 preencher a coluna.

## Teste esperado
Teste de erasure: memória criada com `leadId` do titular é removida/anonimizada e a de outro titular não.
