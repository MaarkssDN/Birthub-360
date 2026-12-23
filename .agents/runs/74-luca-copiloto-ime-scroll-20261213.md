# Run — 74 Luca · IME, rolagem e foco do chat (2026-12-13)

- Missão: 85, lote leve pós-G4 `95d28d16` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-ime-scroll` sobre `95d28d16`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Fecha a ressalva do G4 `9685a557`: Enter durante composição IME
  (`isComposing` ou keyCode 229) confirma o caractere e não envia.
- Histórico rola para a mensagem mais recente a cada envio/resposta.
- Foco volta ao campo de mensagem ao terminar o envio.

## Gates

- Testes da aba: 10/10. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
