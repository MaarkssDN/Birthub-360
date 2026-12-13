# Run — 74 Luca · correção do conflito Ctrl/Cmd+K × Command Palette (2026-12-13)

- Missão: 85, correção apontada pela Noa 31 sobre `b6f1dd91`.
- Branch: `agente/74-copiloto-atalho-sem-conflito` sobre `e52ca912`
- Lock: `src/features/copiloto-ia/components/**`.

## Correção

- O atalho local da busca passa a **Ctrl/Cmd+Shift+K**; Ctrl/Cmd+K puro
  continua exclusivo da Command Palette do shell.
- Ao tratar o atalho, o evento é barrado com `stopPropagation` no evento
  sintético e no nativo, sem vazar para listeners do shell.
- Teste cobre os dois lados: Ctrl+K chega ao pai e não foca a busca;
  Ctrl+Shift+K foca a busca e não chega ao pai.

## Gates

- Testes da aba: 17/17. Lint dos tocados e typecheck direcionado: ver recibo.
- Typecheck completo/build não executados (prova no CI, ressalva do G4).
- Sem push/PR/merge, R$ 0, produção NO-GO, dados sintéticos nos testes.
