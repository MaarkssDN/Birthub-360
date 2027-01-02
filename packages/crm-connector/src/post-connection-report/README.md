# Relatório geral pós-conexão (N10)

Primeiro diagnóstico minutos após conectar o CRM: função pura
`buildPostConnectionReport` que recebe registros já normalizados pelo adapter
(`CrmRecord[]`), etapas, metadados de sync e, opcionalmente, o relatório de
mapeamento (#1511, reusado para o outcome das etapas — sem duplicar a
classificação), meta e probabilidades padrão por etapa.

Seções independentes (dashboard, forecast ponderado, meta/cobertura/ritmo,
alertas, funil/gargalos, performance, origem, qualidade), cada uma com
`state: ok | empty | unavailable` + motivo. Regras: ausência de dado é `null`
+ motivo (nunca zero fabricado), moedas nunca são somadas sem câmbio,
negócio sem valor/probabilidade sai do forecast mas é contado, e
`not_synced` ≠ `empty` ≠ `stale` ≠ `partial`. Sem PII: só agregados, rótulos
e IDs externos de drill-down.

Campos semânticos lidos de `customFields` (já traduzidos pelo mapeamento):
`valor`, `moeda`, `probabilidade` (0–1 ou %), `fechamentoPrevisto`,
`fechadoEm`, `ultimaAtividadeEm`, `proximaAtividadeEm`, `motivoPerda`,
`etapaDesdeEm` — chaves configuráveis via `fieldKeys`.

Pendente de integração (fora deste escopo): exportar do `index.ts` do pacote,
rota/UI que consome as seções, exportação CSV/XLSX/PDF e RBAC de performance.
