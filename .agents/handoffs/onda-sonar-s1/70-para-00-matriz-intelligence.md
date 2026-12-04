De: 70 — Orion
Para: 00 — Astra
Onda: Sonar S1
Status: aberto
Prioridade: normal
Bloqueador-ref: —
Sprint destino: próxima revisão da matriz

## Problema
`src/features/intelligence/**` não consta em `.agents/MATRIZ_PROPRIEDADE.md`. O `src/features/intelligence/AGENTS.md` local cita "Agente 07 — IA e Automações" (numeração legada pré-Arquitetura 131). Na Onda S1 o 00 designou o 70 como dono PROVISÓRIO apenas para a missão de cobertura de testes (suposição sujeita a ratificação humana).

## Arquivo(s) envolvido(s)
- `.agents/MATRIZ_PROPRIEDADE.md` (dono: 00 / decisão humana)
- `src/features/intelligence/AGENTS.md` (dono legado "Agente 07")

## Evidência
Missão Sonar S1 criou apenas arquivos novos de teste: `routes/__tests__/report.routes.test.ts`, `routes/__tests__/intelligence.routes.pending.test.ts`, `components/__tests__/AIPendingActions.test.tsx`, `services/__tests__/swarmAudit.service.test.ts`. Nenhum código de produção alterado.

## Alteração necessária
Incluir `src/features/intelligence/**` na matriz com dono explícito (sugestão: 70 Orion como coordenador, subáreas para 71–79 conforme o domínio) e atualizar/substituir a referência "Agente 07" no AGENTS.md local (decisão humana).

## Teste esperado
Matriz reconciliada; Silas (09) consegue verificar propriedade do diff sem suposição.

## Contexto adicional
Achado de produto (não corrigido, fora de escopo): `AIPendingActions.tsx` apenas registra no `clientLogger` falhas de fetch/approve/discard/retry — não há estado de erro visível ao usuário (estados loading/empty existem). Candidato a handoff para Squad 30 (32 Ema — estados de UI) / dono do componente.
