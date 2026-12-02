De: 00 — Astra
Para: 02 — Bento (Test Harness)
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: resolvido
Status: aberto
Prioridade: alto
Bloqueador-ref: flakes unitários observados na suíte completa Onda 2
Sprint destino: ciclo imediato

## Problema

Na execução completa de `npm run test:unit` sobre `a81c63ccc` (988 arquivos, 8111 testes, ~87 min em Windows com `--no-file-parallelism`), 6 testes falharam em 3 arquivos — todos por timeout de 15s ou elemento não encontrado sob contenção:

- `tests/unit/features/landing/Landing360.test.tsx` — 4 timeouts de 15s
- `tests/unit/components/layout/AppLayout.test.tsx` — 1 falha (`findByText` não encontrou marcador de rota)
- `tests/unit/queue/outbox.remed05-boot.test.ts` — 1 timeout de 15s no boot DI

Na rerodada isolada dos 3 arquivos no mesmo SHA: **120/120 verdes em ~100s**. Ou seja, há indício forte de flake por contenção de recursos, mas a causa raiz NÃO está comprovada — não classificar como "ambiental" sem evidência reproduzível.

## Arquivo(s) envolvido(s)

- `tests/unit/features/landing/Landing360.test.tsx`
- `tests/unit/components/layout/AppLayout.test.tsx`
- `tests/unit/queue/outbox.remed05-boot.test.ts`
- Harness: `vitest.unit.config.ts`, `tests/setup/**` (propriedade Agente 02/03)

## Evidência

- Suíte completa: `Test Files 3 failed | 985 passed (988)`, `Tests 6 failed | 8104 passed | 1 skipped (8111)`, duração 5214s.
- Isolado: `Test Files 3 passed (3)`, `Tests 120 passed (120)`, duração 99,89s.
- `git diff 815a09305..a81c63ccc -- src/` = apenas `dataSubjectErasure.service.ts` — nenhum dos 3 arquivos de teste nem seus caminhos de dependência foram alterados pela Onda 2.

## Alteração necessária

1. Reproduzir o flake: rodar a suíte completa (ou subconjunto representativo) em ambiente controlado e registrar se a falha é determinística por ordem/concorrência ou probabilística por carga.
2. Se for contenção: avaliar `testTimeout`/`hookTimeout` por arquivo pesado, `pool`/`isolate` options do vitest, ou sharding — SEM mascarar falhas reais (AGENTS.md tests/AGENTS.md §7: não aumentar timeout sem reproduzir flake no CI primeiro).
3. Se houver dependência de ordem entre arquivos (estado global, DI container, mocks não restaurados), identificar e isolar.
4. Documentar causa raiz em `.agents/runs/` e, se for defeito de teste, corrigir na própria suíte.

## Teste esperado

- Duas execuções completas consecutivas de `npm run test:unit` com 0 falhas não-explicadas, ou causa raiz documentada com reprodução mínima.
- Nenhum teste enfraquecido para "ficar verde".

## Contexto adicional

- Onda 3 está em integração sobre a mesma base — coordenar para não duplicar investigação com o Agente 03 (Nina, testes unitários).
- Registrar SHA congelado e submeter ao Agente 09 antes de integrar.

## Resolução

**Causa raiz comprovada (não era "ambiental" genérico):** `.env:47` e `.env.test:34` definem
`REDIS_URL`; o Vitest carrega essas variáveis nos workers. Com `REDIS_URL` presente,
`src/lib/queue/redis.ts:125` cria `cacheConnection` com `lazyConnect:false` → cada arquivo de
teste que importa o grafo (`src/lib/prisma.ts:25`, `src/shared/di/setup.ts` e ~100 módulos
dependentes) sobe um cliente ioredis real que reconecta em `localhost:6379` **para sempre**
(`retryStrategy` nunca retorna `null` fora de erro de auth). O pool `threads` reusa o worker
entre arquivos e timers/sockets de módulos de teste não são limpos → loops de reconnect +
`logger.error` de `AggregateError` se acumulam no event loop do worker → timeouts esporádicos
de 15s e `findByText` de 1s na suíte completa. Prova: na rerodada focada, o log continha
dezendas de `Redis reconnect scheduled`/`ECONNREFUSED` durante `outbox.remed05-boot.test.ts`,
cujo teste `setupDI` isolado levou 6895–9370ms dos 15s de orçamento.

**Correção (escopo do harness, 1 linha):** `tests/mocks/setup.ts` agora faz
`process.env.REDIS_URL = ''` — string vazia, não `delete`, porque `src/config/env.ts:2`
(`import 'dotenv/config'`) reidrata `process.env` para chaves ausentes; `''` é preservada pelo
dotenv e resulta em `redisConfigured=false` → `lazyConnect:true` → zero conexões. Alinha o
ambiente com a premissa já documentada nos próprios testes ("sem REDIS_URL o guard faz
fail-open"). Detalhe completo em `.agents/runs/agente-02-unit-timeouts-flake-20261125.md`.

**Evidências:**
- Antes: 3 arquivos → 120/120, 106,7s, logs de reconnect presentes, boot test 6,9–9,4s.
- Depois (`''`): 3 arquivos → 120/120, 133,7s, **0** ocorrências de `Redis reconnect`/
  `ECONNREFUSED`; bateria de 45 arquivos adjacentes a Redis/fila/guards → **567/567**;
  reprodução com paralelismo (`VITEST_MAX_WORKERS=4`) dos 3 flaky + arquivos que importam o
  grafo → **134/134** em 84,4s.
- `npx eslint` não cobre `tests/` (`npm run lint` = `biome lint src` apenas).

**Ressalvas / pendências:**
1. `src/lib/voice-hub/**` cria `new Redis(getRedisUrl(),…)` eager em module scope e
   `getRedisUrl()` retorna `localhost:6379` mesmo com `REDIS_URL` vazio → leak residual
   **menor** (backoff capado 10s, fail-open; afeta só arquivos que importam voice-hub,
   ex.: `tests/unit/bootstrap/workers.test.ts` emite `ECONNREFUSED` esporádico mas passa).
   Correção é `lazyConnect`/guard no src — fora da propriedade do Agente 02 → sugiro handoff
   ao Squad 60 (Aurora/Lena) ou Squad 23 (Pina) via coordenador.
2. Não foi viável rodar 2× a suíte completa de 87min localmente; a confirmação final é a
   próxima execução de `npm run test:unit` no CI. Se ainda houver flake residual, os testes
   mais pesados de `Landing360.test.tsx` chegam a ~10,8s sob paralelismo (22 renders
   completos) — alavanca seguinte seria reduzir custo de render por teste, nunca aumentar
   timeout sem reproduzir no CI (tests/AGENTS.md §7).
3. SHA de trabalho: `051e924852ee9f47b5a36ca353deba3b55f231bd` + alteração não commitada em
   `tests/mocks/setup.ts` (sem commits, conforme instruído). Submissão ao Agente 09 fica a
   cargo do orquestrador.
