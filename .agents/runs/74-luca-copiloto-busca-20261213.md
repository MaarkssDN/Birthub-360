# Run — 74 Luca · busca no histórico da conversa (2026-12-13)

- Missão: 85, lote leve pós-G4 `0787a353` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-busca` sobre `0787a353`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Campo "Buscar no histórico" filtra as mensagens da conversa sem depender de
  acento ou caixa, com contagem "N de M mensagens" e mensagem quando nada
  corresponde. Busca é só exibição local: exportação e histórico enviado ao
  copiloto continuam completos; limpar a conversa limpa a busca.

## Gates

- Testes da aba: 14/14. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
