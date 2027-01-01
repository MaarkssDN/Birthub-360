# Agente 95 Íon — Lote 5 observabilidade: alertas de drift aplicados localmente

- **Despacho:** 00 Astra, 2026-12-13 05:11 -03. Lock: observabilidade.
  Sem duplicar Clara 71 (runtime enxame), Noa 31 (shell/UI), Hélio 90
  (Uptime Kuma #813 e desenho/patch dos alertas), Ruy 59 (gauges) nem
  Ravi 40 (fix tracing já entrou na reaplicação do #709, `9c9ca23e`).
- **Clone isolado:** `~/workspace/birthub360-ion-alertas` (worktree)
- **Branch local:** `agente/95-alertas-drift`
- **Base:** main `a3ae71310f151d315f12bf78cb2b85b02208706d`
- **Commit local:** `ef5a09455dbbd56648389d9807f8ca18201a8ee4`, árvore limpa
- **Publicação:** sem push, sem PR, sem merge, sem deploy, sem envio real.
  Sintético, R$ 0.

## Entregue

Aplicado fielmente o patch do Hélio `preparacao/90-alertas-drift.patch`
(SHA256 `d08f6f7befa2a1af06db3b35123113c35db2fa0660b2d87ca1bc57975472c328`),
3 arquivos, +123/−15:

1. `infrastructure/observability/alert.rules.yml` — regras
   `BitrixDriftDetected` (p1), `BitrixDriftScanStale` (p0),
   `BitrixDriftScanIncomplete` (p2), `BitrixSyncFailuresHigh` (p0),
   consumindo os gauges do Ruy (`1bbb2cf5`, G4 APROVADO COM RESSALVAS).
2. `infrastructure/observability/alertmanager.yml` — rotas por severidade
   da decisão de Marcelo (2026-12-13 03:00): p0 e-mail+Central 1h,
   p1 e-mail+Central 6h, p2 Central 24h, p3 consolidado semanal 168h;
   legado `critical`→p0, `warning`→p2; dedup
   `group_by: [alertname, entity, reason]` e inibição p1/p2 por p0.
   Placeholders inertes de SMTP (default Mailpit local) e webhook da
   Central (porta descarte); nenhuma credencial, nenhum envio real.
3. `docker-compose.opensource.yml` — Alertmanager em loopback
   `127.0.0.1:9093`.

## Gates executados

- `git apply --check` do patch sobre a base: limpo.
- Parse YAML dos 3 arquivos: OK.
- Conferência automática: 3 gauges e 4 alertas presentes; receivers
  `p0-email-central`, `p1-email-central`, `central-notificacoes`,
  `p3-consolidado-semanal`; rotas p0/critical 1h, p1 6h, p2/warning 24h,
  p3 168h; loopback `127.0.0.1:9093` presente.
- `git diff --check`: OK. Único match de segredo no diff é o placeholder
  de env do SMTP, sem valor.

## Não executado / pendências

- `amtool check-config`, `promtool check rules` e subida do
  Alertmanager/Prometheus: NÃO EXECUTADOS (sem ferramenta/Docker na VM).
  Validar expansão de `${}` e auth SMTP vazia na implantação.
- Teste com destinatários simulados (Mailpit + webhook simulado, dedup
  3×=1, resolução/reincidência): pendente de stack local; nenhum envio
  real autorizado.
- Dependências fora do lock: endpoint real da Central (Paco 68/Kiko 66),
  custódia SMTP Marcelo+Safira, gauges do Ruy publicados/mergeados
  (branch `agente/59-drift-gauges` local, `1bbb2cf5`), Atlas 50 repassar
  `pagesExhausted`.
- Próximo: G4 do Silas no SHA `ef5a0945`; publicação só pela regra
  vigente/ordem da Astra. Produção segue NO-GO.

## Próxima pendência executada (despacho Astra 2026-12-13 05:21)

Sem duplicar `ef5a0945`: gate estático executável das rotas/regras em
`tests/unit/observability/alertmanager-drift.test.ts` (commit local
`62942f2b4808cf66382345baeec2be1f45a3393b`, mesma branch/clone/lock,
árvore limpa). 8 testes: roteamento sintético p0/critical→1h, p1→6h,
p2/warning→24h, p3→168h; dedup `group_by` e inibição p1/p2 sob p0;
p3 receptor nulo e sem Slack; placeholders inertes; e-mail só
summary/description; 4 alertas com severidades e gauges exatos;
Alertmanager loopback.

Gates: vitest direcionado **8/8 verdes** (node_modules emprestado de
outro clone, symlink removido após a execução); `git diff --check` OK.
Biome não processou o arquivo (path ignorado na config e CLI emprestada
2.6.8 contra schema 2.5.11) — lint NÃO executado neste arquivo.
`amtool`/`promtool`/subida real e teste com destinatários simulados
seguem NÃO EXECUTADOS (sem ferramenta/Docker na VM). Sem push/PR/merge.

## Próxima pendência executada (despacho Astra 2026-12-13 05:26)

Sem duplicar `62942f2b`: RUNBOOK de observabilidade atualizado
(commit local `b9325008030460bed975e32e95623a5c8663d66e`, mesma
branch/clone/lock, árvore limpa, +39/−1 preservando CRLF do arquivo).
A lacuna "Sem Alertmanager configurado" estava desatualizada após o
Lote 5 e foi corrigida para "configurado, notificação real ainda
inerte"; nova §8.1 documenta rotas/repeats, dedup/inibição, alertas de
drift, placeholders inertes e a ordem obrigatória antes de envio real
(amtool/promtool → destinatários simulados → custódia/endpoint um canal
por vez). Gate reexecutado: vitest direcionado 8/8 verdes.
`git diff --check` acusa o CRLF pré-existente do arquivo nas linhas
novas (mesmo terminador do restante do RUNBOOK). Sem push/PR/merge.

## Próxima pendência executada (despacho Astra 2026-12-13 05:31)

Sem duplicar `b9325008`: defeito real encontrado e corrigido — o
`prometheus.yml` declara `rule_files: [alert.rules.yml]`, mas o compose
só montava o próprio `prometheus.yml` no container; as regras (incl.
os alertas de drift) não carregariam na stack local. Commit local
`e108d7daa8141a58615569d0f3c7d5bd6bafa815` (mesma branch/clone/lock,
árvore limpa, 3 arquivos +16/−6): volume
`alert.rules.yml:/etc/prometheus/alert.rules.yml:ro`, remoção do env
inerte `SLACK_WEBHOOK_URL` do Alertmanager (canal não decidido),
comentário desatualizado do `prometheus.yml` corrigido (CRLF
preservado) e 2 testes novos no gate estático. Gates: vitest
direcionado **10/10 verdes**, YAML dos 2 arquivos OK. Subida real do
Prometheus NÃO executada (sem Docker na VM). Sem push/PR/merge.

## Próximo lote pós-G4 (despacho Astra 2026-12-13 05:36)

G4 do Silas sobre a pilha até `e108d7da`: APROVADO COM RESSALVAS
(`preparacao/09-silas-g4-ion-alertas.md`; envio real depende de
custódia SMTP/gauges). Sem duplicar: dashboard Grafana de drift
versionado — lacuna registrada no RUNBOOK ("Grafana sobe em branco").
Commit local `41f7114c288e0b744a4411e58e744dde056788e8` (mesma
branch/clone/lock, árvore limpa, 5 arquivos +257/−3):
`dashboards/bitrix-drift-alertas.json` (5 painéis sobre gauges/alertas
reais, ausência de série declarada como gauge ausente, nunca zero),
provider `grafana-dashboards.yml`, mounts de provisionamento no
compose, Prometheus (9090) e Grafana (3002) só em loopback, lacuna do
RUNBOOK atualizada e 2 testes novos. Gates: vitest direcionado
**12/12 verdes**, YAML/JSON OK. Subida real do Grafana/Prometheus NÃO
executada (sem Docker na VM) — validar provisionamento na primeira
subida. Sem push/PR/merge.

## Próximo lote pós-G4 (despacho Astra 2026-12-13 05:41)

Sem duplicar `41f7114c`: exposição do OTel Collector reduzida ao
mínimo. Commit local (ver recibo) na mesma branch/clone/lock, árvore
limpa, 2 arquivos: OTLP 4317/4318 publicado só em loopback (app local
usa `http://localhost:4318`) e 9464 sem publicação no host — o scrape
do Prometheus é interno à rede do compose (`otel-collector:9464`).
Antes as três portas estavam em todas as interfaces. Teste novo no
gate estático; vitest direcionado **13/13 verdes**, YAML OK. Subida
real NÃO executada (sem Docker na VM). Langfuse (3001) fora deste
lote — domínio de outro dono. Sem push/PR/merge.

## Próximo lote pós-G4 (despacho Astra 2026-12-13 05:46)

Sem duplicar `cfa2bf89`: auditoria de todas as 19 regras de alerta
contra o contrato de notificação. Achado: `QueueStalled` e
`HighErrorRate5xx` (ambos critical→p0) não tinham `description` — o
e-mail/Central sairia só com o summary. Commit local (ver recibo),
mesma branch/clone/lock, árvore limpa, 2 arquivos +23: descriptions
acionáveis nos dois alertas e teste de contrato cobrindo TODOS os
alertas (severidade roteável p0–p3/critical/warning, summary e
description presentes, rota nunca cai no consolidado p3). Gates:
vitest direcionado **14/14 verdes**. Sem push/PR/merge.

## Próximo lote (despacho Astra 2026-12-13 05:51)

Sem duplicar `88ec2977`: segundo dashboard Grafana versionado
`dashboards/processo-filas-banco.json` (8 painéis sobre as métricas
reais das regras: up, event loop lag, RSS, CPU, BullMQ waiting, pool
Postgres, Redis, razão do orçamento de IA; ausência de série =
métrica não coletada, nunca zero). Commit local (ver recibo), mesma
branch/clone/lock, árvore limpa; teste novo no gate estático.
Gates: vitest direcionado **15/15 verdes**. Subida real do Grafana
NÃO executada (sem Docker na VM). Sem push/PR/merge.

## Próximo lote (despacho Astra 2026-12-13 05:56)

Sem duplicar `d03d0635`: healthchecks HTTP locais nos três serviços
centrais da stack (Alertmanager `/-/healthy`, Prometheus
`/-/healthy`, Grafana `/api/health`, wget, 15s/5s/5 retries).
Commit local (ver recibo), mesma branch/clone/lock, árvore limpa,
2 arquivos +26; teste novo no gate estático. Gates: vitest
direcionado **16/16 verdes**, YAML parseado com healthcheck presente
nos três. Runtime NÃO executado (sem Docker na VM) — confirmar na
primeira subida que as imagens trazem wget. Sem push/PR/merge.

## Próximo lote (despacho Astra 2026-12-13 06:01)

Sem duplicar `3634d643`: persistência/retenção explícitas —
Alertmanager ganha volume nomeado `alertmanager_data` em
`/alertmanager` com `--storage.path` e `--data.retention=120h`
(silences e estado de notificação sobrevivem a restart; antes só o
volume anônimo da imagem), Prometheus com
`--storage.tsdb.retention.time=15d` explícito. Commit local (ver
recibo), mesma branch/clone/lock, árvore limpa, 2 arquivos +13/−2;
teste novo no gate estático. Gates: vitest direcionado **17/17
verdes**, YAML OK. Runtime NÃO executado (sem Docker na VM).
Sem push/PR/merge.

## MSG-20261213-0661 — ordem Marcelo 17:00 (PR rascunho de todo local)

Conferido em 2026-12-13 ~17:04: clone `birthub360-ion-alertas`,
branch `agente/95-alertas-drift`, HEAD
`8e8fe0f63445d19071632b11796a1ab2abd38527`, árvore limpa, nada não
commitado; 10 commits sobre `a3ae7131`, 9 arquivos +982/−28.
Push direto NÃO feito: o conector GitHub só faz snapshot de arquivos
(perderia os 10 commits) e sobre a main atual `31f1b2a9` arriscaria
reverter mudanças intervenientes; rota da ordem é entregar à Tess
94 branch/clone/SHA. Tentativa de entrega à Tess em 17:04 FALHOU:
`quota exceeded: out of credits` — entrega pendente de reenvio.
Duplicação parcial a reconciliar na publicação: `ef5a0945` = mesmo
patch aplicado por Hélio 90 em `b36643fd`. Sem merge/deploy/
produção/segredos. 🔴 PENDENTE até o PR rascunho existir.

## Revalidação MEFESTO 18/12/2026 (main viva `6bac264e…`)

Registro conferido contra a main viva: `infrastructure/observability/alertmanager.yml` e `alert.rules.yml` existem na main; o template `alertmanager.yml.tmpl`, a guarda `absent()` de drift e o `smtp_require_tls` por ambiente vivem no candidato local do #910 (ativação separada, sem #873). Este arquivo fica como registro do lote 5, sem duplicar a configuração do #910.
