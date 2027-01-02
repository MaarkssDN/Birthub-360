# Handoff N28 — integração do copiloto executável (74 Luca → 72/71/77/78/40)
- Núcleo entregue: src/lib/ai/copilot-actions/ (planAction/executeAction,
  catálogo fechado, aprovação externa, idempotência, evidência obrigatória).
- 72 Ada: executor real mapeando cada ação do catálogo para tool registrada
  (timeout B-08); ação sem tool = indisponível, nunca sucesso falso.
- 71 Clara: planos EXIGE_APROVACAO entram na fila N36; aprovação devolve
  {approverId, expiresAt} para executeAction.
- 77 Gaia: guardrails de saída sobre args.body antes do plano virar envio.
- 78 Oz: teto de custo por tenant conferido antes da execução.
- 40 Ravi: permissões crm:* no RBAC (C06) e tela de preview/aprovação.
- Persistência: seenKeys e trilha de auditoria precisam de armazenamento
  por tenant (hoje em memória/injetados).
