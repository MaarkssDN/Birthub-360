# Webhooks outbound (Svix self-hosted)

Contrato público de entrega para endpoints de clientes. Agente 29 Lia.
Estado: implementação local sintética na branch `agente/29-svix-outbox`;
servidor Svix real ainda NÃO provado nesta VM (sem Docker) — retry/assinatura
acima são o comportamento documentado do Svix, a provar no Lote A/D.

- **Catálogo inicial:** `deal.won`, `deal.lost`, `meeting.scheduled`, `lead.reactivated`.
- **Payload mínimo:** `id`, `type`, `occurredAt`, `aggregateId` e IDs do fato;
  detalhes adicionais são buscados na API autenticada.
- **Entrega:** at-least-once, sem garantia de ordem entre eventos. Deduplique
  por `webhook-id`/`id`. Sucesso é resposta HTTP 2xx em até 30s.
- **Assinatura:** HMAC-SHA256 (Standard Webhooks), segredo por endpoint,
  rotação com período de graça pelo portal.
- **Retry:** imediato, 5s, 5min, 30min, 2h, 5h, 10h, +10h (≈28h, 8 tentativas);
  `Retry-After` respeitado com teto. Endpoint com falha consistente é
  desabilitado após 120h.
- **Retenção/replay:** payload de mensagem entregue fica 30 dias; com falha,
  90 dias. Replay fora da janela não é possível.
- **Ativação:** por organização, via feature flag `webhooks_svix_outbound`
  (shadow: `webhooks_svix_shadow`). Ligar não republica histórico.

## Portal (BFF autenticado, tenant do token)

- `GET /catalog` · `GET /endpoints` · `GET /endpoints/:id`
- `POST /endpoints` · `PATCH /endpoints/:id` · `DELETE /endpoints/:id`
- `PATCH /endpoints/:id/disable` · `PATCH /endpoints/:id/enable`
- `POST /endpoints/:id/rotate-secret`
- `GET /messages` · `GET /messages/:id` · `GET /messages/:id/attempts`
- `POST /messages/:id/resend`

Escrita: ADMIN/GESTOR. Leitura: ADMIN/GESTOR/CLOSER/SDR. URL de endpoint
precisa ser https pública (SSRF bloqueado no BFF e no servidor).
