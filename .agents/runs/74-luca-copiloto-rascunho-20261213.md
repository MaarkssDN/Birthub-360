# Run — 74 Luca · rascunho persistido na sessão (2026-12-13)

- Missão: 85, lote leve pós-G4 `62ed2e27` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-rascunho` sobre `62ed2e27`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- O texto em digitação sobrevive à troca de aba/registro e à remontagem,
  guardado só no `sessionStorage` junto da conversa da mesma chave, isolado
  por registro. Rascunho inválido ou acima de 4.000 caracteres é descartado
  na carga; limpar a conversa limpa o rascunho; nada vai ao servidor.

## Gates

- Testes da aba: 15/15. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
