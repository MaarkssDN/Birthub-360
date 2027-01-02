# Run — 74 Luca · ergonomia do chat contextual (2026-12-13)

- Missão: 85, lote leve pós-G4 `07102d59` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-ergonomia` sobre `07102d59`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Enter envia; Shift+Enter quebra a linha (dica acessível via aria-describedby).
- Botão **Copiar resposta** em cada resposta do assistente, com confirmação
  visual e erro visível se a área de transferência falhar.
- **Tentar de novo** após falha reenvia a mesma pergunta com o mesmo histórico,
  sem duplicar a pergunta na conversa.

## Gates

- Testes da aba: 8/8. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
