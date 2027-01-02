# N14 — Quotas e rate limit por CRM (25 Tália)

Freio proativo antes de chamar a API do CRM. Complementa `resilient-fetch`
(que reage ao 429 com retry/Retry-After): aqui a chamada **nem sai** se
estouraria a quota — devolve `retryAfterMs` para a fila reagendar, em vez de
queimar tentativa e arriscar a conta do cliente no provedor.

## Uso

```ts
import { sharedCrmRateLimiter } from './rate-limit/index.js';

const key = { tenantId, connectionId, provider }; // isolamento por tenant+conexão

// Workers/sync: espera FIFO até caber (teto de espera, falha fechado)
await sharedCrmRateLimiter.acquire(key, { lane: 'sync', maxWaitMs: 30_000 });
const response = await fetch(/* ... */);
sharedCrmRateLimiter.observeResponse(key, response); // aprende com 429/headers

// Caminho interativo / decisão sem bloquear:
const gate = sharedCrmRateLimiter.tryAcquire(key, { lane: 'interactive' });
if (!gate.allowed) { /* reagendar p/ gate.retryAfterMs */ }
```

## Regras

- **Token bucket por (tenant, conexão, provedor)** — rajada de um cliente
  nunca consome a quota de outro.
- **Perfis conservadores** (`CRM_RATE_LIMIT_PROFILES`): bitrix 2/s burst 10,
  hubspot 10/s burst 40, provedor novo 5/s burst 20. São tetos de partida,
  configuráveis por conexão/plano via `profiles`/override — não são promessa
  do plano real do cliente.
- **Quota diária opcional** por conexão (janela UTC) + **custo por operação**
  (batch pode custar >1).
- **Reserva interactive** (default 25% do burst): `sync`/`backfill` não
  invadem; backfill nunca trava a ação do usuário.
- **429 real manda**: cooldown até `Retry-After` (segundos ou HTTP-date;
  sem header, 60s) e bucket drenado. Header de remaining baixo é acreditado;
  nunca infla tokens além do burst.
- **Falha fechado**: config/chave inválida lança; `acquire` além de
  `maxWaitMs` lança `CrmRateLimitTimeoutError`; custo > burst nunca cabe.
- **Snapshot** (`snapshot(key)`) para health check (N15): contadores e
  cooldown, sem segredo/PII.

## Limites honestos / handoffs

- Estado **em memória por processo** (como o circuit breaker atual): com N
  réplicas o limite efetivo é N× até existir store compartilhado
  (handoff 17 Remo — Redis). Não declarar limite global antes disso.
- Export no `src/index.ts` do pacote e ligação nos adapters/workers ficam
  para integração (fora da propriedade exclusiva desta frente), junto com
  persistência de quota diária entre restarts (11 Pietro/12 Vera/13 Nilo).
