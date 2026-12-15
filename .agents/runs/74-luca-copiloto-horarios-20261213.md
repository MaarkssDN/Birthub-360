# Run — 74 Luca · horário por mensagem (2026-12-13)

- Missão: 85, lote leve pós-G4 `8eb0f79a` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-horarios` sobre `8eb0f79a`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Cada mensagem guarda o instante (epoch ms) e mostra o horário local
  HH:MM; persiste só na sessão, entra na exportação Markdown e instante
  inválido é descartado na carga. Mensagens antigas sem instante não
  mostram horário inventado.

## Gates

- Testes da aba: 20/20. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
