# Run — 74 Luca · foco e rolagem sem roubar a pessoa (2026-12-13)

- Missão: 85, lote leve pós-G4 `3973460e` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-foco-rolagem` sobre `3973460e`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Fecha as ressalvas do G4 `7189f96d`: a rolagem só vai ao fim se a pessoa já
  estava perto do fim (≤80px) ou acabou de enviar a própria pergunta; quem lê
  o histórico não é arrastado quando a resposta chega.
- O foco só volta ao campo se a pessoa não foi para outro controle durante o
  envio.

## Gates

- Testes da aba: 12/12. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
