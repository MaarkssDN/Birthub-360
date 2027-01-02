# Unificação Bitrix — caminho único de sync (59 Ruy, Squad 50)

## Diagnóstico (base `feat/crm-connector-integracao` @ ccf598a)

O Bitrix24 era alcançado por caminhos paralelos que não se conheciam:

1. **Nativo** — `service/syncRules.ts` (pull por regra/tick de 15 min),
   `service/outboundSync.ts` (push), `service/extraction.ts` (carga),
   `bitrix.webhook.ts` (entrada), `driftScan.ts`, filas
   `src/lib/queue/bitrixSync.worker.ts` / `bitrixOutbound.queue.ts` chamando
   os serviços direto.
2. **Conector** — `adapters/bitrix.adapter.ts` chamado direto por
   `BitrixCrmProvider.ts` e `shared/crmConnectorBridge.ts`: leitura/push sem
   tick, sem lock comum e sem log de sync. Agravante: `getRecord` engole
   qualquer erro e devolve `null` — falha silenciosa (correção é do dono do
   adapter, 50 Atlas; registrada em handoff, não tocada aqui).
3. **Órfãos** — `syncActivityToBitrix.ts` e `paginatedExtractor.ts` na raiz de
   `features/integrations/bitrix` (`@deprecated`, zero callers declarados) e
   `src/lib/integrations/bitrix/**` (batch/mapping/client, zero imports).

Risco concreto: a mesma intenção entrando por dois caminhos ao mesmo tempo
(tick + botão manual + webhook + adapter) sincroniza duplicado/concorrente,
e cada caminho trata falha do seu jeito.

## O que esta pasta entrega

- `routes.ts` — tabela canônica: 9 rotas (`pull.incremental`,
  `pull.extraction`, `push.record`, `push.stage`, `push.activity`,
  `webhook.inbound`, `drift.scan`, `read.list`, `read.get`), cada uma com
  dono canônico atual e aliases legados que devem migrar. Caminho fora da
  tabela é desvio, não caminho novo.
- `unifiedSync.ts` — `BitrixUnifiedSync.dispatch(intent)`: ponto único de
  entrada. Valida a intenção (rota mutante exige `idempotencyKey`),
  **coalesce** duplicado em voo (mesma chave ou mesma conexão+rota+entidade
  executa uma vez), **serializa** a mesma conexão+rota, e devolve resultado
  tipado `success | partial | failed` + observer. Falha nunca é silenciosa;
  parcial nunca vira sucesso.
- `unifiedSync.test.ts` — 12 casos (feliz, coalescência, serialização,
  falha, parcial, sem porta, validação, observer quebrado, fila pós-falha).

## O que NÃO faz (de propósito)

- **Não duplica C62/C63 (PR #1515, em G4):** completude de extração, saúde
  do tick e alertas continuam em `syncCompleteness.ts`/métricas/alertas de
  lá. Aqui o veredito `partial` da porta só é respeitado.
- Não reimplementa REST, mapeamento, lock distribuído nem persistência: as
  portas delegam às implementações canônicas dos donos (52/53/50/59).
  Serialização/coalescência aqui são **em processo**; o lock entre
  processos continua sendo o já existente (`idempotentSync.ts`/filas).
- Não toca arquivo fora de `packages/crm-connector/src/bitrix-unification/**`
  (propriedade exclusiva §14/§15 desta frente).

## Migração (handoffs §18 — donos executam)

1. **50 Atlas:** exportar esta pasta no barrel `packages/crm-connector/src/index.ts`;
   corrigir `getRecord` para não engolir erro (lançar ou resultado tipado);
   `BitrixCrmProvider`/`crmConnectorBridge` passam a despachar `read.*`/
   `push.*` pelo roteador em vez de chamar o adapter direto.
2. **53 Vega:** portas `pull.incremental`/`push.record`/`push.activity`/
   `webhook.inbound` delegando a `syncRules`/`outboundSync`/`bitrix.webhook`;
   filas viram só relógio/fila da rota.
3. **52 Lino:** porta `pull.extraction` delegando a `extraction.ts`,
   devolvendo `partial` com o veredito do C62/C63; remover órfãos
   `paginatedExtractor.ts` e `src/lib/integrations/bitrix/**` após confirmar
   zero callers (remoção é do dono).
4. **59 Ruy (eu):** porta `drift.scan` + observer ligado às métricas de sync
   existentes quando as portas acima existirem.
