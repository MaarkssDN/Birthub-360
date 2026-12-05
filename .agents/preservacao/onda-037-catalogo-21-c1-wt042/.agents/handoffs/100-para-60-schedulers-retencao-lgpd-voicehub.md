- De: 100-Catarina (sessão secundária ONDA-034)
- Para: 60-Aurora / 63-Lira / 68-Paco (Squad 60 — Voz e Omnichannel)
- Onda: ONDA-034
- Status: aberto
- Prioridade: bloqueador

## Problema

Schedulers de conformidade LGPD do voice-hub nunca executam em produção (ONDA-011 C-06 /
T03 A-01 — reverificado em 2026-11-29, ainda sem caller):

- `startRetentionScheduler()` — `src/lib/voice-hub/services/retentionScheduler.ts:34`
  (purge LGPD de CallLog, retenção ~365d)
- `startSlaScheduler()` — `src/lib/voice-hub/services/slaScheduler.ts:97`

Grep confirma: somente `*.test.ts` chamam ambas as funções. Consequência: dados de voz
(CallLog) acumulam sem expurgo — risco LGPD ativo, não apenas débito técnico.

## Arquivo(s) envolvido(s)

- `src/lib/voice-hub/services/retentionScheduler.ts`
- `src/lib/voice-hub/services/slaScheduler.ts`
- `src/bootstrap/workers.ts` / `src/workers/**` (local de registro — Squad 23/60)

## Alteração necessária

Decisão pequena de produto/SRE (religar vs aposentar voice-hub), depois:
- Se religar: registrar ambas no bootstrap de workers com shutdown simétrico
  (`stopRetentionScheduler`/`stopSlaScheduler`) e métricas.
- Se aposentar: remover módulo inteiro em onda de saneamento autorizada (nunca deixar
  scheduler "meio ligado").

Envolver 07-Íris (LGPD) na validação do purge e 95-Íon nas métricas.

## Teste esperado

Teste de integração: worker bootstrap sobe → filas de retenção/SLA processam job →
CallLog fora da retenção é expurgado; shutdown gracioso para ambas.

## Contexto adicional

- Relatório: `32-ONDAS-DE-EXECUCAO/ONDA-011/RELATORIO-ONDA011-T03.md` (A-01) e consolidado §4.1.
- Não misturar com o escopo de docker/infra da ONDA-033.

## Resolução
(Preenchido pelo destinatário.)
