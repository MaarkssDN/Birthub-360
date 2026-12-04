# HANDOFF 53-Vega → 11-Pietro / 12-Vera — CopilotoBitrixFieldMapping: connectionId + fieldType

- Data: 2026-11-28 · Origem: ONDA-027-T03 (PEND-137, item 6 do PEND-119)
- Estado: **parcialmente atendido em código; residual de schema pendente**

## O que já foi feito (sem schema)

`BitrixLeadWritebackAdapter` (`src/features/integrations/bitrix/infra/`) agora resolve a
conexão Bitrix de forma **fail-closed**:

1. `options.connectionId` explícito (novo parâmetro opcional em
   `BitrixLeadWritebackPort`, `src/shared/contracts/bitrixWriteback.contract.ts`) — validado
   contra `organizationId`; conexão de outro tenant → `AppError` 409, sem fallback.
2. Sem `connectionId`: evidência em `BitrixSyncLog` (`entityType='lead'` +
   `bitrixRecordId`) — exatamente 1 conexão distinta → usa; >1 → recusa por ambiguidade.
   Company/Contact não têm evidência por registro (o log só grava ids de lead/deal).
3. Sem evidência: só executa se a org tiver EXATAMENTE UMA `BitrixConnection`;
   múltiplas → `AppError` 409 explícito. O `findFirst createdAt asc` silencioso foi removido.

Testes: `src/features/integrations/bitrix/infra/__tests__/BitrixLeadWritebackAdapter.test.ts`
(9/9, incl. tenant A×B).

## Residual que exige schema (propriedade do Squad 10)

Para o `connectionId` fluir de ponta a ponta (mapeamento → use case → porta) e para o "tipo de
campo" do item 6 do PEND-119, é preciso evolução de `CopilotoBitrixFieldMapping`
(`prisma/schema.prisma:2548`):

- `connectionId String?` + relação opcional para `BitrixConnection` — hoje o mapping é por
  `(organizationId, entityType, semanticField)` e `bitrixFieldCode` assume um portal por org.
  Com a coluna, `upsertFieldMapping`/`getBitrixFieldCode` passam a devolver o par
  `(connectionId, bitrixFieldCode)` e o use case repassa `options.connectionId` ao adapter.
- `fieldType String?` (string|integer|double|boolean|date|enumeration|url) — o writeback hoje
  envia `Record<string,string>`; sem o tipo não há como converter `suggestedValue` para o tipo
  real do campo `UF_CRM_*` (D-03/D-06 de ONDA-012-T03 seguem abertos).

## Compatibilidade

Colunas nullable + `@@unique` atual mantido (ou novo unique incluindo connectionId, decisão do
Pietro). Sem migração destrutiva. Até lá, o comportamento fail-closed acima já impede a gravação
no portal errado — orgs multi-portal recebem erro explícito em vez de writeback silencioso.
