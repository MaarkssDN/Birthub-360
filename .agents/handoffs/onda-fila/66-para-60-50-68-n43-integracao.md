De: 66 Kiko (Squad 60)
Para: 60 Aurora (coordenação) · 56 Luna (WhatsApp) · 55 Ícaro (e-mail) ·
61 Nando (voz) · 68 Paco (notificações) · 11 Pietro/12 Vera (schema) ·
31 Noa/65 Lena (tela) · 69 Eli (opt-out)
Onda: reposição contínua "sempre 15" · Item: N43 (P1)
Status: aberto
Prioridade: normal
Base/HEAD: núcleo novo em src/features/notifications/unified-inbox/**
(branch agente/66-fila); testes 15/15 (node:test).
Última ação comprovada: núcleo puro + testes + relatório §31 (66 Kiko).
Próximo passo: integração abaixo, cada dono na sua propriedade (§14/§15).

## Problema
WhatsApp, e-mail e voz vivem em canais separados; não há fila única por
contato nem SLA de primeira resposta visível (N43).

## Alteração necessária
1. Persistência (11/12): tabelas thread/mensagem/ciclo de SLA por tenant,
   com RLS (13 Nilo) e retenção (15 Olavo). Corpo da mensagem fica no
   conector de origem; o inbox guarda só metadados/referência.
2. Conectores (56/55/61): emitir eventos {eventId, tenantId, contactId,
   channel, direction, occurredAt, agentId?, optedOut?} para ingestEvent;
   identidade por canal resolvida para o mesmo contactId (41 Cadu).
3. Alertas (68): notificar at_risk/breached a partir de queue()/metrics().
4. Tela (31/65): fila ordenada por queue(), thread mesclada, badge de SLA
   e unread; estados loading/empty/error/stale (32 Ema).
5. Decisões de produto: SLA por plano/tenant, horário comercial (pausar
   relógio fora do expediente?) e SLA de retorno de ligação perdida.
6. Conversão do núcleo JS para TypeScript + gates do repo na integração.

## Teste esperado
Contrato por canal (inbound/outbound/dedupe), acesso cruzado entre tenants,
SLA com relógio controlado e E2E da fila (breached no topo).
