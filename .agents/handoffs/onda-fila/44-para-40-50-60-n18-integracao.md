# Handoff N18 — integração da parada inteligente de cadências

De: 44 Lola (Squad 40) · Para: 40 Ravi (coord. CRM), 50 Atlas/56 Luna/55 Ícaro
(eventos de canal), 69 Eli (opt-out N42), 23 Pina/24 Ivo (worker/fila)
Status: aberto · Prioridade: normal · Item: N18 (P1, 200-itens.md)

## Problema
Núcleo de decisão pronto e testado (11/11) em
`src/features/crm/cadences/smart-stop/`, mas ainda não ligado ao produto:
sem persistência, sem ingestão de eventos e sem trava no envio real.

## Alteração necessária
1. Persistir inscrição + trilha (schema via 11 Pietro/12 Vera; tenant em toda
   leitura/escrita, §26) ou mapear para as tabelas de cadência existentes.
2. Cada canal emite evento normalizado `{eventId, tenantId, enrollmentId,
   type, channel, at}` (reply/opt_out/bounce/meeting_booked) — reusar o
   opt-out unificado do N42 como fonte do `opt_out`.
3. Worker de envio consulta `nextDueStep()` antes de disparar; `null` = não
   enviar em nenhum canal.
4. Tela do deal/cadência mostra PAUSED/STOPPED + motivo e botão de retomada
   manual (só PAUSED), com ator registrado.
5. Converter o núcleo para TypeScript no caminho real e rodar gates do repo
   (typecheck/lint/testes da área) + G4 do 09 Silas antes de merge (§21/§40).

## Teste esperado
Resposta no WhatsApp pausa e-mail/voz pendentes; opt-out em um canal para
todos e não retoma; evento duplicado/de outro tenant não altera nada.
