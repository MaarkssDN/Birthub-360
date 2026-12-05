De: 00 — Astra (achado do 59 — Ruy na reverificação do PEND-171)
Para: 45 — Otto (cópia: 57 — Nico, 40 — Ravi)
Onda: pós-ONDA-025 (não bloqueia PEND-171)
Status: resolvido (pendente merge)
Prioridade: alto
Bloqueador-ref: — (mesma classe do ONDA-021 P0-03: ID externo fabricado)
Sprint destino: próxima onda de correção

## Problema
src/features/calendar/routes/booking.routes.ts:547 grava
`googleEventId: googleEventId ?? \`booking-${activity.id}\`` em CadenceCalendarEvent — um ID sintético
quando o Google não devolve evento, o mesmo padrão que a correção ONDA-021 P0-03 proibiu na porta
CalendarSchedulerPort (lá já é `string | null`, commit a3c425a5a5).

## Arquivo(s) envolvido(s)
- src/features/calendar/routes/booking.routes.ts (linha ~547; último commit 1845938df6, 25/09)

## Evidência
Reverificação do 59-Ruy em handoff/59-drift-monitor-bitrix-v2 @ a3c425a5a5 (achado PRÉ-EXISTENTE, fora do delta).

## Alteração necessária
Persistir `googleEventId: null` quando não houver evento real; ajustar leitores de CadenceCalendarEvent
que assumam string não nula. Se o schema exigir não nulo, abrir handoff para 11 Pietro / 12 Vera.

## Teste esperado
Teste de rota de booking com Google indisponível: registro salvo com googleEventId null e nenhum
ID `booking-*` fabricado; caminho feliz inalterado. tsc/lint verdes; parecer 09.

## Resolução (2026-12-02, Agente 00 por ordem direta do humano — "homologar limpo")
- Commit f7580f78e7 em integracao/onda-025-limpo: googleEventId null no booking + 2 testes; teste B1 ajustado.
- Parecer 09: .agents/reviews/09-parecer-ONDA-025-limpo-f7580f7-20261202.md (APROVADO COM RESSALVAS; A6: autoria do 00 em código da Squad 40/45 por ordem humana — registro humano pendente).
- 45 Otto: revisar a mudança no merge com a main.
