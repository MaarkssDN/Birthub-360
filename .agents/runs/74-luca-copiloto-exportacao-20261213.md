# Run — 74 Luca · exportação local da conversa (2026-12-13)

- Missão: 85, lote leve pós-G4 `9685a557` (APROVADO COM RESSALVAS).
- Branch: `agente/74-copiloto-exportacao` sobre `9685a557`
- Lock: `src/features/copiloto-ia/components/**`.

## Entrega

- Botão **Exportar conversa**: baixa `copiloto-contextual.md` gerado no
  navegador com superfície, registro em foco e mensagens da tela. Nenhum dado
  de sessão/permissão entra no arquivo; nada é enviado ao servidor.
- Contador de caracteres do rascunho (limite 4.000 já existente).

## Gates

- Testes da aba: 9/9. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
