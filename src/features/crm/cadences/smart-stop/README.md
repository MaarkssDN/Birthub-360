# N18 — Cadências multicanal com parada inteligente (44 Lola)

Núcleo puro de decisão (`smartStop.js`, sem dependências, sem PII — só IDs
opacos) que pausa/para uma inscrição de cadência quando o lead responde em
**qualquer** canal, em vez de continuar disparando nos demais.

## Decisões
| Evento | Efeito |
|---|---|
| `reply`, `meeting_booked` | PAUSED — humano assume; retomada só manual (`resumeEnrollment`) |
| `opt_out`, `bounce_hard`, `invalid_contact`, `deal_won`, `deal_lost`, `manual_stop` | STOPPED terminal — nunca retoma |
| `delivered`, `opened`, `clicked`, `bounce_soft` | sem mudança (sinal fraco) |
| outro tenant/inscrição, `eventId` repetido | IGNORED (tenancy + idempotência) |
| tipo desconhecido | IGNORED auditado (falha visível) |

`nextDueStep()` é a trava do worker de envio: pausada/parada/concluída ou
dentro do delay ⇒ `null` ⇒ nada sai em nenhum canal. `markStepSent()` avança
e conclui no último passo. Toda decisão gera trilha de auditoria imutável.

## Integração pendente (handoff)
Persistência da inscrição/trilha, ingestão de eventos por canal
(e-mail/WhatsApp/voz — Squads 50/60, opt-out unificado N42/69 Eli), trava no
worker de envio (23 Pina/24 Ivo) e tela de retomada (Squad 40). Ver
`handoffs/44-para-40-50-60-n18-integracao.md` na raiz desta worktree.
Conversão para TypeScript no caminho real do repo deve acompanhar a
integração (este núcleo foi entregue executável e testado sem build).
