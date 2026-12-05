# Handoff 60 → 23 (Pina — Runtime, Filas e Workers) / cc 24 (Ivo)

**Data**: 2026-11-26 · **Origem**: Agente 60 — Aurora · **Ref**: `.agents/runs/pos3-60-voice-inventory.md`

## Contexto

Inventário voice-hub. Foco: fila BullMQ `'webhooks'` e seu worker.

## Achados

1. `src/bootstrap/workers.ts:110` importa e `:223` executa `startWebhookWorker()` quando `embeddedWorkersEnabled` — **worker ativo no boot**.
2. O worker (`src/lib/voice-hub/services/webhook.worker.ts:77`) consome a fila `'webhooks'` com HMAC, retry, DLQ (`isFinalAttempt`/`recordDeadLetter` de `src/lib/queue/deadLetter.js`).
3. **Único produtor identificado** da fila: `src/lib/voice-hub/services/webhook.service.ts:27` (`new Queue('webhooks')`), consumido apenas por `src/lib/voice-runtime/SessionManager.ts:8` — ou seja, a fila provavelmente está **ociosa em produção** (sem call-site confirmado para `SessionManager`).
4. `webhook.service`/`webhookEndpointService`/`webhookEndpointRepository` formam cadeia fechada dentro de `lib/voice-hub`; o CRUD de endpoints (`/api/voice-hub/webhook-endpoints`) está atrás do gate 503.

## Pedido

- Confirmar via métricas da fila `'webhooks'` (registerQueueForMetrics já existe) se há jobs reais; se zero por período de observação, propor desligamento conjunto de `startWebhookWorker` + `webhook.service` (ou portá-los para `src/lib/webhooks/` genérico se webhooks de saída forem reativados por outra feature).
- Isso é pré-condição para qualquer remoção futura de `src/lib/voice-hub/services/webhook.*`.

## Evidências

`src/bootstrap/workers.ts:110,223`; `src/lib/voice-hub/services/webhook.service.ts:27-30`; `webhook.worker.ts:77,169-176`; `src/lib/voice-runtime/SessionManager.ts:8`; `src/lib/queue/metrics.ts`.
