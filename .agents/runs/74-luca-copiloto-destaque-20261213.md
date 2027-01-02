# Run — 74 Luca · destaque do termo buscado (2026-12-13)

- Missão: 85, lote leve pós-G4 `b6f1dd91` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-destaque` sobre `b6f1dd91`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- O termo da busca do histórico é destacado com `<mark>` no texto original,
  em todas as ocorrências, mesmo buscando sem acento ("negociacao" destaca
  "negociação"). Sem termo, o texto renderiza como antes.

## Gates

- Testes da aba: 17/17. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
