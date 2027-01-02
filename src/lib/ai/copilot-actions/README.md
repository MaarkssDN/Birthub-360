# Copiloto com ações executáveis — núcleo de política (N28, 74 Luca)

Decisão pura sobre ações propostas pelo copiloto comercial. Não executa
nada sozinho: `planAction` classifica (PERMITIR / EXIGE_APROVACAO / NEGAR)
e `executeAction` só chama o executor injetado quando permitido/aprovado,
exigindo evidência para declarar sucesso.

Regras: catálogo fechado de ações (fora dele = negado), envio externo exige
aprovação humana de outra pessoa (integra a fila N36), alvo de outro tenant
é negado, idempotência por tenant+ação+alvo+argumentos, auditoria sem corpo
de mensagem.

Fiação pendente (handoff): executor real sobre `src/lib/ai/tools` (72 Ada),
fila de aprovação (71 Clara), guardrails de saída (77 Gaia), teto de custo
(78 Oz), persistência da trilha e tela de aprovação. Conversão TS na
integração. Testes: `node --test copilotActions.test.js` (14 casos).
