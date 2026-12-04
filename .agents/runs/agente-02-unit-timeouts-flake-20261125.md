# Run — Agente 02 (Bento): flakes de timeout na suíte unitária

- Data: 2026-11-25 (UTC)
- SHA base: `051e924852ee9f47b5a36ca353deba3b55f231bd`
- Handoff: `.agents/handoffs/consolidacao-20261124/00-para-02-unit-timeouts.md`
- Escopo alterado: `tests/mocks/setup.ts` (harness unitário — propriedade Agente 02/03)
- Runtime: Windows local, Node v22.23.5, Vitest 4.1.12, `pool: 'threads'`, `maxWorkers: 2`, `fileParallelism: false` via `--no-file-parallelism`

## Causa raiz (com evidência)

`.env:47` e `.env.test:34` definem `REDIS_URL=redis://:prospector_redis_pass@localhost:6379[/1]`.
O Vitest carrega `.env`/`.env.test` em `process.env` dos workers. Com `REDIS_URL` presente:

1. `src/lib/queue/redis.ts:124-134` cria `cacheConnection` com `lazyConnect: !redisConfigured`
   → `lazyConnect: false` → **conexão ioredis real disparada no import do módulo**.
2. Não há Redis escutando em `localhost:6379` no ambiente de teste → `ECONNREFUSED` →
   `retryStrategy` retorna delay (500ms→5s) **para sempre** (só retorna `null` em erro de auth).
3. Cada arquivo de teste que importa o grafo (`src/lib/prisma.ts:25` importa
   `queuesEnabled`/`searchQueue`; `src/shared/di/setup.ts` puxa ~100 módulos) instancia um novo
   `cacheConnection` no seu próprio module graph. O pool `threads` **reusa o worker thread entre
   arquivos** e timers/sockets criados por módulos de teste não são limpos — cada cliente vazado
   continua o loop de reconnect + `logger.error` com `AggregateError` serializado durante todos
   os arquivos seguintes naquele worker.
4. Na suíte completa (~988 arquivos, 87 min), dezenas/centenas de clientes ioredis acumulados por
   worker → churn contínuo de timers, sockets, JSON de erro e I/O de log no event loop →
   timeouts esporádicos de 15s (`testTimeout`) em arquivos pesados de jsdom
   (`Landing360.test.tsx`, `AppLayout.test.tsx` — `findByText` tem timeout implícito de 1s) e no
   teste de boot DI (`outbox.remed05-boot.test.ts`, que importa o grafo inteiro de DI).

### Evidência antes da correção

- `npx vitest run -c vitest.unit.config.ts <3 arquivos>`: **120/120 pass, 106,69s**.
- Log do run continha dezenas de `Redis connection error`/`ECONNREFUSED 127.0.0.1:6379`/
  `Redis reconnect scheduled` (`redisRole: "cache"`) durante `outbox.remed05-boot.test.ts`.
- `outbox.remed05-boot.test.ts`: 8265ms total; o teste `setupDI registra
  DomainEventOutboxUnitOfWork de forma síncrona` sozinho levou **6895ms** (orçamento: 15s).
- Na 2ª rodada (tentativa `delete process.env.REDIS_URL`): **o flake persistiu** — 11033ms,
  `setupDI` 9370ms — porque `src/config/env.ts:2` faz `import 'dotenv/config'`, que reidrata
  `process.env` a partir de `.env` para chaves **ausentes** (dotenv só preenche chaves
  indefinidas).

## Correção aplicada

`tests/mocks/setup.ts` — uma linha + comentário explicativo:

```ts
process.env.REDIS_URL = '';
```

- String vazia (não `delete`) é preservada pelo `dotenv/config` → `redis.ts` avalia
  `''.trim()` → `configuredRedisUrl = ''` → `redisConfigured = false` →
  `cacheConnection.lazyConnect = true` → **nenhuma conexão é tentada**; `queuesEnabled` e
  `rateLimitRedisEnabled` já eram `false` em `NODE_ENV=test`.
- Alinha o ambiente com a premissa documentada dos próprios testes ("sem `REDIS_URL` o guard
  sempre faz fail-open" — `threecx.routes.test.ts:27`, `birthVoice.webhook.test.ts:85`).
- Testes que precisam do caminho Redis mockam `src/lib/queue/redis.js`
  (`vi.mock`) ou controlam `redisConfigured`/`queuesEnabled` via getters — verificado por
  grep: nenhum teste unitário depende de `REDIS_URL` real estar setada
  (`credentialScriptGuards.test.ts` testa o util `requireRedisUrl` com objetos próprios).
- Suíte de integração (`vitest.integration.config.ts`) usa setup/config próprios — não afetada.

## Verificação

| Execução | Resultado |
|---|---|
| 3 arquivos flaky, antes | 120/120 pass, 106,7s, logs de reconnect Redis presentes, boot test 6,9–9,4s |
| 3 arquivos flaky, depois (`''`) | 120/120 pass, 133,7s, **0 ocorrências** de `Redis reconnect`/`ECONNREFUSED` no output; boot test ~7,3–8,3s (custo real de import do grafo DI) |
| Bateria Redis/fila/guards (45 arquivos: `tests/unit/lib/{redis,queue}`, `tests/unit/queue`, `tests/unit/bootstrap`, `tests/unit/shared/security`, birth-voice, threecx, whatsapp, cold-leads-scanner, LeadUseCases.enqueueBatchEnrichment, sse-graceful-drain, credentialScriptGuards, `src/bootstrap/__tests__/healthchecks.unit.test.ts`) | **567/567 pass**, 209,6s |
| Reprodução com paralelismo (`VITEST_MAX_WORKERS=4` → `fileParallelism=true`) dos 3 flaky + `lib/prisma.test.ts`, `distributedLock`, `workers.test.ts`, `shared/services` | **134/134 pass**, 84,4s |

Observação honesta: o teste `setupDI` continua ~7s porque importa o grafo inteiro de
`src/shared/di/setup.ts` (~100 módulos + Prisma) — é custo intrínseseco de import, não leak.
Os testes de `Landing360.test.tsx` individuais chegam a ~10,8s sob paralelismo (22 renders
pesados da página inteira) — headroom de ~28% sobre o `testTimeout` de 15s; se a suíte completa
voltar a flakkar **só** nesses testes, a próxima alavanca é reduzir o custo do render por teste
(dividir describes/mocks), não aumentar timeout.

## Pendências / riscos residuais

1. **`src/lib/voice-hub/**` cria `new Redis(getRedisUrl(), {...})` eager em module scope**
   (`middlewares/index.ts:81`, `middlewares/rateLimit.ts:14`, `services/audit.ts:12`,
   `services/slaScheduler.ts:107`, `features/prospecting/lib/webhookIdempotency.ts:28`,
   `server.ts`). `getRedisUrl()` (`lib/env.ts:1-10`) retorna `redis://localhost:6379` quando
   `REDIS_URL` está vazio em não-produção — ou seja, **ignora o neutralizador do harness** e
   continua reconectando (backoff capado em 10s, fail-open). Impacto limitado: só dispara em
   arquivos que importam voice-hub (ex.: `tests/unit/bootstrap/workers.test.ts` emite
   `ECONNREFUSED` esporádico em stderr, mas passa em 15ms). Correção adequada é `lazyConnect`/
   guard de env no src — **fora da propriedade do Agente 02** → handoff sugerido ao Squad 60
   (Aurora/Lena) ou Squad 50/23 via coordenador.
2. **Confirmação em suíte completa**: não foi viável rodar 2× `npm run test:unit` (87 min cada).
   A causa raiz está comprovada por evidência direta (logs + cronografia antes/depois) e a
   reprodução mínima é: `vitest run` em qualquer arquivo que importe `src/lib/prisma.ts` ou
   `src/shared/di/setup.ts` → antes: `Redis reconnect scheduled` infinito; depois: silêncio.
   Recomenda-se observar a próxima execução completa de CI como gate final.
