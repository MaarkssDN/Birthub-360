# Handoff N84 — 48 Jade → 28 Milo / 40 Ravi / 41 Cadu

Entregue (EM VALIDAÇÃO): núcleo puro `src/features/crm/import/csvImportHygiene.ts`
+ testes. Ele parseia/higieniza/deduplica e devolve `accepted`, `duplicates`
(intra-arquivo já mescladas; contra existente com `existingContactId`) e
`rejected` com erro por linha/campo em pt-BR, sem PII no relatório.

Fiação que falta (donos):
1. 28 Milo: rota/upload com limite de tamanho, leitura dos existentes do tenant
   (só chaves id/e-mail/telefone/documento) e persistência em lote idempotente
   dos `accepted` (transação por lote, origem `importacao-csv`).
2. 40 Ravi: decisão de produto para duplicata contra existente — ignorar,
   atualizar campos vazios ou fila de revisão — e tela de prévia com o
   relatório (aceitos/duplicados/rejeitados) antes de confirmar.
3. 41 Cadu: de-para editável das colunas `unknownHeaders`/`extra` na prévia e
   download do relatório de erros para o usuário corrigir a planilha.

Cuidados: nunca importar sem `organizationId` da sessão (o núcleo já barra);
não logar `accepted` inteiro (PII); duplicata contra existente não atualiza
nada até a decisão do item 2.
