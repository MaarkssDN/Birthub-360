# Inbox unificado com SLA (N43 · 66 Kiko, Squad 60)

Núcleo puro que converge WhatsApp, e-mail e voz numa única thread por
contato, com fila de atendimento priorizada por SLA de primeira resposta.

## O que faz
- Thread única por contato (tenant + contactId), canais mesclados, mensagens
  ordenadas por `occurredAt`, dedupe idempotente por `eventId`.
- SLA de primeira resposta por canal (padrão: WhatsApp 15 min, voz/retorno
  30 min, e-mail 240 min; configurável por tenant). Inbound repetido não
  reinicia o prazo; canal mais urgente só encurta o deadline.
- Status `ok` → `at_risk` (≥75% do prazo) → `breached`; outbound do agente
  fecha o ciclo e registra tempo de resposta; novo inbound abre novo ciclo.
- `queue()` ordena por urgência; `assignNext()` roteia para o agente elegível
  (capacidade + competência de canal) menos carregado. Contato em opt-out
  nunca é roteado.
- Tenancy: evento de outro tenant é ignorado sem trilha. LGPD: o corpo da
  mensagem nunca é armazenado; auditoria só com IDs/canal/timestamp.

## O que não faz (integração via handoff)
Persistência, conectores reais de canal, tela do inbox, notificações de
`at_risk`/`breached` (68 Paco), horário comercial/pausa de SLA e conversão
para TypeScript no padrão do repo.

## Testes
`node --test src/features/notifications/unified-inbox/unifiedInbox.test.js`
(15 testes, sem dependências).
