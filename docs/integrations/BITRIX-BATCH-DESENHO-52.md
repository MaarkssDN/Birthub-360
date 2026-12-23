# Bitrix batch — desenho de extração paginada com retomada e idempotência (Agente 52, Lino)

- Demanda: `DEMANDAS-DESENHADAS.md` item 11 (2026-12-13, despacho via Astra 00):
  desenho de extração paginada/cursor com retomada e idempotência, prova
  sintética de paginação. Evidência: spec + teste proposto/SHA; G4 se código.
- Clone isolado: `birthub360-lino-bitrix-batch`, branch `agente/52-bitrix-batch`,
  lock: Lino 52 (único editor desta árvore).
- Base conferida: `a3ae71310f151d315f12bf78cb2b85b02208706d` (merge PR #811).
- Extração 19/12/2026 (Lino 52, lock LCK-H50-PR855-DOCS-LINO-20261219): os 3
  arquivos do PR #855 (head `ffbb8fe5ad514ccc9fc40a5e53963a7afdde2965`) foram
  trazidos sobre a main viva `6bac264e994de144cb49fcda162e58fd76b512d0` sem
  executar fatias 1–4 nem portal. Inventário §2 reconferido nessa main:
  motor offset, spool truncando por tentativa, checkpoint só de data,
  órfãos presentes e nenhum keyset/`pageCursor`/`duplicatesSkipped`/
  `expectedTotal` implementado — lacunas L1–L5 seguem abertas. Prova
  sintética reexecutada na extração: 9/9 (`node --test`, Node v24.22.1).
- Fora de escopo (respeitado): código de produção, push/PR/merge/deploy,
  dado real, segredo. R$ 0, dados sintéticos.
- Prova sintética executada: `docs/integrations/provas/bitrix-batch-paginacao-sintetica.mjs`
  (`node --test`, 9/9 — ver §5). Não é código de produção.
- Revisão/G4: Silas 09 no SHA exato se a fatia de implementação (§6) for
  autorizada (regra 007). Coordenação Squad 50: Atlas 50.

## 1. Achado central: já existe motor canônico; as lacunas são de cursor e retomada

Não falta paginação — falta **cursor estável e retomada intra-run**. Hoje:

- O motor canônico é `service/extractionPagination.ts` (`extractEntityPages`)
  orquestrado por `service/extraction.ts`, com checkpoint incremental de
  **data** entre execuções (`service/extractionCheckpoint.ts`, Onda 41).
- Duas implementações paralelas órfãs seguem no repo, `@deprecated` ONDA-034
  com zero callers de produção: `paginatedExtractor.ts:5-8` (checkpoint em
  memória, `Map`) e `src/lib/integrations/bitrix/batch/extractor.ts:9-12`
  (validador B-12 de completude). **Não reutilizar nenhuma das duas**; o
  desenho abaixo evolui o caminho canônico. A remoção dos órfãos é fatia
  separada (§6.4), não executada aqui.

## 2. Inventário do estado atual (arquivo:linha, base a3ae7131)

| Peça | Onde | Observação |
|---|---|---|
| Loop de páginas | `service/extractionPagination.ts:52-162` | offset `start`/`next` (`:77,86,154-158`), ordem `ID ASC` exceto `user` (`:88`), teto `PAGE_SAFETY_CAP=500` (`:20,82`) |
| Retry por página | `extractionPagination.ts:22,93-137` | 3 tentativas, backoff injetável p/ teste; 400/401/403 e abort não retentam |
| Spool em disco | `service/extractionSpool.ts:60-93` | JSONL por entidade, página a página (OOM); abre com `'w'` truncando (`:56-67`), `append` sem dedup (`:72-78`) |
| Checkpoint entre runs | `service/extractionCheckpoint.ts:69-137` | cursor de **data** (`checkpointTo`) por conexão+entidade+preset em `BitrixExtractionRun.progress` (Json, sem migration); lookback 10; `custom` e `user` (sem `dateField`) nunca participam |
| Avanço do checkpoint | `service/extraction.ts:427-434` | só grava `checkpointTo` com `pagesExhausted && !cancelled` — correto, manter |
| Filtro de período | `service/extraction.ts:121-131` | `>=dateField` e `<=dateField` (ambos inclusivos) sobre `DATE_CREATE`/`CREATED` (`extractionEntities.ts:34-74`) |
| Cancelamento | `extraction.ts:400-416,447-455` | spool parcial **descartado**; nenhum arquivo gerado |
| Retry do run | `extraction.ts:711-760` (`retryExtractionRun`) | reenfileira do zero: apaga arquivos, entidade recomeça em `start=0` |
| Run travado | `extraction.ts:762+` (`reconcileStuckRuns`) | reenfileira se `attempts < 3`; também do zero |
| Total do portal | `extractionPagination.ts:24-28,143` | `data.total` é lido no tipo mas **nunca conferido**; completude = só `pagesExhausted` |
| Testes existentes | `service/__tests__/extraction.test.ts` (955 linhas) | paginação até esgotar, teto→`completed_partial`, checkpoint Onda 41 (4 casos), retry de página/run, cancelamento |

## 3. Lacunas (confirmadas na base; prova sintética em §5)

- **L1 — Offset `start/next` pula/duplica sob mutação entre páginas.**
  `order ID ASC` (`:88`) reduz, não elimina: excluir um registro já lido
  desloca o offset e pula um nunca lido; inserir registro com ID menor que o
  offset (importação/registro antigo) duplica. Lacuna silenciosa: o run
  termina `completed` sem sinal (viola B-12 na prática).
- **L2 — Sem retomada intra-run.** Falha/cancelamento/crash no meio de uma
  entidade descarta o spool e o retry relê a entidade inteira de `start=0`
  (até 500 páginas). O checkpoint existente é só de data **entre** runs e só
  avança em sucesso completo da entidade.
- **L3 — Sem idempotência por registro.** `append` no spool não deduplica por
  ID; página relida (retry de página após timeout em que o Bitrix respondeu,
  ou futura retomada) entra duplicada no arquivo final. Entre runs, a borda
  inclusiva `>=checkpointTo` reextrai registros do instante exato do cursor
  sem dedup a jusante.
- **L4 — Completude sem conferência de total.** `data.total` ignorado; o
  validador B-12 que comparava esperado×extraído é o órfão
  `batch/extractor.ts`, sem caller. `pagesExhausted=true` com lacuna L1 vira
  `completed` definitivo.
- **L5 — Entidade `user` fora de qualquer cursor** (sem `dateField`, sem
  `order`): full-scan sempre; aceitável pelo volume, mas deve ser decisão
  registrada, não acidente (§4.5).

## 4. Desenho

### 4.1 Cursor keyset por ID (substitui offset dentro da entidade)

- Cada página pede `filter: { ...filtroAtual, '>ID': cursor }`,
  `order: { ID: 'ASC' }`, sem `start` (ou `start: 0`); cursor inicial `0`.
  Avanço: `cursor = max(ID da página)` **depois** do append no spool (§4.2).
- Página vazia ⇒ `pagesExhausted: true`. Teto de 500 páginas mantido como
  rede de segurança (`pagesExhausted: false` ⇒ `completed_partial`, sem
  avançar checkpoint — comportamento atual preservado).
- Efeito sob mutação: exclusão de já-lido não pula ninguém; inserção com
  ID ≤ cursor não duplica; inserção com ID > cursor entra uma vez na mesma
  corrida (semântica "foto até esgotar", igual à atual).
- **A validar antes de codar** (não verificado nesta demanda, sem portal
  real): suporte do filtro `>ID` em cada método (`crm.lead.list`,
  `crm.deal.list`, `crm.company.list`, `crm.contact.list`,
  `crm.activity.list`) e comportamento de `start=-1` (desligar contagem de
  total, se existir) — conferir na documentação oficial Bitrix24 e em portal
  sintético/de teste autorizado. Se algum método não aceitar `>ID`, ele fica
  em offset com a lacuna L1 registrada por entidade, não silenciosa.

### 4.2 Retomada intra-run (checkpoint por página, sem migration)

- Persistir no `progress` Json já existente, por entidade:
  `pageCursor: { lastId, pagesScanned, processed, spoolRowCount }`,
  atualizado **após** o append da página no spool (ordem: spool → cursor).
- Na retomada (retry do run, `reconcileStuckRuns`, crash): reabrir o spool em
  modo append (`'a'`, não `'w'`) quando existir `pageCursor` compatível
  (mesmo run+entidade+filtros); reconstruir o conjunto de IDs do spool
  (leitura streaming, `iterateSpoolRows` já existe) e continuar de
  `>ID = lastId`.
- Crash entre append e gravação do cursor ⇒ a página é relida e o dedup
  (§4.3) absorve. Crash após o cursor ⇒ nada é relido. Os dois pontos de
  crash são idempotentes (provado em §5).
- Cancelamento explícito do usuário continua descartando spool e cursor
  (intenção de abortar ≠ falha); só falha/crash/travamento retomam.
- Spool preservado entre tentativas exige retenção/limpeza: entra no mesmo
  ciclo do purge existente (`jobs/bitrixExtractionPurge.worker.ts`) — handoff
  ao dono se a regra de expurgo mudar (LGPD: spool contém dado pessoal igual
  ao arquivo final; retenção não pode exceder a do run).

### 4.3 Idempotência por registro

- Chave: `(organizationId, connectionId, entity, ID)` — isolamento de tenant
  já garantido pelo escopo do run/spool por org+run
  (`extractionSpool.ts:37-53`); o dedup em si é por `ID` dentro da entidade.
- `append` passa a filtrar IDs já presentes no conjunto reconstruído/mantido
  em memória (conjunto de IDs: ~25 mil inteiros no teto atual, aceitável;
  registrar o custo se o teto subir). Contar descartados em
  `progress.entities[].duplicatesSkipped` (observabilidade, Ruy 59).
- Reprocessar a corrida inteira sobre spool preservado não duplica (§5).
- Borda do checkpoint de data: manter `>=` (sobreposição segura) **com**
  dedup a jusante na importação; ou trocar para `>` assumindo risco de
  perder registro criado no mesmo instante do cursor — recomendação: manter
  `>=` + dedup, decisão registrada aqui.

### 4.4 Completude conferida (fecha L4/B-12 no caminho canônico)

- Capturar `data.total` da primeira página como `expectedTotal` (quando o
  método o devolver) e gravar no progresso; ao esgotar, se
  `processed + duplicatesSkipped < expectedTotal` sem explicação de mutação,
  marcar entidade `error`/run `completed_partial` com motivo — nunca
  `completed` silencioso. Divergência por mutação legítima durante a corrida
  é possível: por isso o sinal é "parcial + motivo", não falha dura.
- Não ressuscitar `batch/extractor.ts`; a conferência nasce no motor
  canônico e o órfão é removido na fatia §6.4.

### 4.5 Entidade `user`

- Manter full-scan sem cursor (volume baixo, sem `dateField`), com dedup por
  ID (§4.3) mesmo assim. Registrar no código/spec como decisão; revisitar se
  o volume de usuários crescer.

### 4.6 O que não muda

Checkpoint de data entre runs e suas regras (`custom` fora, avanço só com
`pagesExhausted && !cancelled`), retry por página com backoff, teto de 500
páginas, spool streaming anti-OOM, isolamento por tenant, auditoria do run.

## 5. Prova sintética (executada)

`node --test docs/integrations/provas/bitrix-batch-paginacao-sintetica.mjs`
— **9/9 pass** (Node v24.22.1, base a3ae7131, sem dependências, sem dado real):

1. Offset atual: exclusão entre páginas pula ID nunca lido; inserção antes
   do offset duplica ID (L1 reproduzida).
2. Keyset `>ID`: mesmas mutações sem pular/duplicar; ID novo maior entra
   uma vez.
3. Retomada: crash após cursor retoma sem reler; crash entre spool e cursor
   relê a página e o dedup absorve; retry do zero sobre spool preservado
   não duplica.
4. Completude: teto sem esgotar não avança checkpoint; total divergente
   marca `INCOMPLETE`.

Limite da prova: modelo de referência em memória — prova a **lógica** do
desenho, não o comportamento da API Bitrix24 (§4.1, a validar) nem o motor
real. A fatia de implementação converte os casos em Vitest sobre
`extractionPagination.ts`/`extractionSpool.ts` com `callBitrix` mockado
(padrão de `extraction.test.ts`).

## 6. Fatias de implementação propostas (não executadas; aguardam despacho)

1. **Keyset + dedup no motor** (`extractionPagination.ts`,
   `extractionSpool.ts`): filtro `>ID`, conjunto de IDs, `duplicatesSkipped`,
   testes Vitest dos casos §5.1–5.3. Pré-condição: validação §4.1.
2. **Retomada intra-run** (`extraction.ts`, `extractionCheckpoint.ts`):
   `pageCursor` no progresso, spool append, reconstrução de IDs; testes de
   crash nos dois pontos e de cancelamento descartando.
3. **Completude** (§4.4): `expectedTotal` + `completed_partial` com motivo;
   métrica/alerta com Ruy 59.
4. **Remoção dos órfãos** `paginatedExtractor.ts` e
   `src/lib/integrations/bitrix/batch/extractor.ts` (+ testes exclusivos),
   após 1–3 — handoff/confirmar dono na matriz de propriedade.

Cada fatia: clone isolado, branch `agente/52-*`, gates da área, G4 Silas 09
no SHA exato, publicação/merge pela regra 007. Sem migration prevista
(progresso é Json); se surgir necessidade de schema, handoff a Pietro 11/
Vera 12 (integrações não criam migração).

## 7. Riscos e decisões pendentes

- Suporte real a `>ID`/`start=-1` por método Bitrix (§4.1) — validar antes
  da fatia 1; sem portal de teste autorizado, a fatia fica bloqueada nisso.
- Retenção do spool entre tentativas × LGPD/expurgo (§4.2) — alinhar com
  Olavo 15/Íris 07 se a janela de retenção mudar.
- `expectedTotal` sob mutação gera falso-parcial (§4.4): aceito como sinal
  conservador; limiar/tolerância é decisão de produto se incomodar.
- Conjunto de IDs em memória cresce com o teto de páginas; rever se o teto
  de 500 páginas for elevado.
