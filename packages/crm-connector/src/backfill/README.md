# Backfill e re-sync guiado (N13)

Reimportar o histórico de um CRM conectado com **progresso visível** e
**retomada** após pausa, falha ou reinício do worker. Núcleo puro (sem rede,
sem banco, sem relógio próprio): o executor busca cada página no adapter e
entrega o resultado; a UI só lê progresso e próximo passo.

## Fluxo

1. `createBackfillJob` — plano validado: entidades, modo
   (`full`/`incremental`/`repair`; os dois últimos exigem janela histórica),
   `pageSize` 1–500, `dryRun` (simulação visível) e `maxAttempts`.
2. `startBackfill` → executor aplica páginas com `applyPageResult`
   (cursor da próxima página + contagens importados/atualizados/ignorados/
   erros). Reaplicar a mesma `pageKey` é no-op auditado — retry não conta
   duas vezes.
3. `pauseBackfill`/`recordPageFailure` preservam o checkpoint (cursor e
   contagens por entidade); `resumeBackfill` continua de onde parou, com
   limite de tentativas e `backoffMs` exponencial com teto.
4. `serializeCheckpoint`/`restoreCheckpoint` — retomada entre processos:
   token versionado com checksum SHA-256, recusado se adulterado ou de
   outro tenant/conexão.
5. `computeProgress` + `guidedNextStep` — o que a tela mostra, em pt-BR.

## Garantias

- **Parcial nunca é definitivo (B-12):** `completed` só com todas as
  entidades encerradas; com erros de registro, `completed_with_errors` e o
  passo guiado pede revisão + re-sync `repair`.
- **Progresso honesto:** percentual só existe se o total de todas as
  entidades for conhecido (senão `null` = indeterminado, nunca inventado) e
  trava em 99% antes de concluir. ETA só com taxa e total reais.
- **Sem PII na trilha:** auditoria guarda ids, entidade e contagens.
- Transições inválidas falham fechado com mensagem em pt-BR.

Fora deste módulo (handoffs): persistência do job/checkpoint e RLS
(11/12/13), fila/worker que executa as páginas (23/24, slot §14), rate
limit por CRM (N14, 25 Tália), tela de progresso (Squad 30), export no
`index.ts` do pacote e rota HTTP (dono do pacote, 50 Atlas).
