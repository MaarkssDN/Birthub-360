De: 00 — Astra
Para: 50 — Atlas (Coordenador Squad 50)
Onda: Consolidação DEM-20261123-001 (pós-Onda 3)
Status: em-andamento — reconciliado 2026-11-28 (T04): correção executada, MAS sem auditoria independente (Agente 09) e sem integração em origin/main (ver `.agents/ESTADO_ATUAL.md` C-05)
Status: aberto
Prioridade: bloqueador (vencimento 30/11/2026; checkpoint 29/11 21h BRT)
Bloqueador-ref: AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md §2 item 3
Sprint destino: Onda 4 / ciclo imediato

## Problema

`src/features/integrations/bitrix/service/extraction.ts` possui exceção de hotspot arquitetural ativa que expira em 30/11/2026 (~1080 linhas vs limite excepcional de 1100). Sem refatoração ou decisão humana de extensão, `npm run check:hotspots` falha (CI BREAK) a partir do vencimento.

## Arquivo(s) envolvido(s)

- `src/features/integrations/bitrix/service/extraction.ts` — motor monolítico de paginação, streaming de lotes e extração incremental Bitrix24. Propriedade: Agente 52 — Lino (Squad 50).

## Evidência

`docs/security/AUDITORIA_HOTSPOTS_TRIVY_ONDA2_20261123.md` §2 item 3 — causa raiz e plano de remediação.

## Alteração necessária

Separar em módulos distintos: cursor pagination, buffer streaming e parse de payload. Manter contratos públicos de extração inalterados.

## Teste esperado

- `npm run check:hotspots` verde sem exceção para o arquivo.
- Testes de integração Bitrix (extração incremental, paginação, retomada) sem regressão — validar em ambiente com credenciais de teste/stub.
- Atenção a B-11/B-12 (sync silencioso, extrações incompletas): não introduzir swallow de erros.

## Contexto adicional

- Decisão humana pendente: extensão de 14 dias condicionada a branch de refatoração.
- Squad 50 entregou `hub-tasks authz` na Onda 3 (`5a1e85605`) — verificar interseção antes de iniciar.
- Registrar SHA congelado e submeter ao Agente 09 antes de integrar.

## Resolução

**Executor:** Agente 50 — Atlas (coordenação Squad 50), em nome do domínio do Agente 52 — Lino
(`service/extraction*.ts` é propriedade do 52 pela MATRIZ_PROPRIEDADE §Squad 50).
**Data:** 2026-11-24. **Commits:** nenhum (conforme instrução da missão).

### Refatoração aplicada (split sem mudança de comportamento)

`src/features/integrations/bitrix/service/extraction.ts`: **1041 → 802 linhas** (abaixo do limite
canônico de 1000; permanece na faixa de aviso 701–1000, registrada no "Débito conhecido" de
`HOTSPOT_EXCEPTIONS.md`). Dois módulos coesos extraídos, ambos cobertos pelo glob de propriedade
`service/extraction*.ts` (Agente 52):

- **`extractionPagination.ts` (novo, 149 linhas)** — motor de paginação Bitrix24:
  `PAGE_SAFETY_CAP`, `MAX_PAGE_RETRIES`, `extractEntityPages` (cursor `start`/`next`, retentativa
  por página com backoff, propagação de `BitrixCallAbortedError`/`BitrixDefinitiveError`),
  `__setExtractionRetryDelayForTests` e o helper `waitExtractionRetryBackoff` (backoff
  compartilhado com a retentativa por entidade, que permanece no orquestrador).
- **`extractionCheckpoint.ts` (novo, 137 linhas)** — checkpoint incremental (Onda 41):
  tipos `StoredExtractionFilters`/`ExtractionEntityProgress`, `findEntityCheckpoint` e
  `applyCheckpoint`.

`extraction.ts` manteve todo o restante: `executeExtractionRun` (orquestração por entidade/run,
progresso, cancelamento cooperativo, montagem de `completed_partial`), CRUD de runs
(`createExtractionRun`, `listExtractionRuns`, `getExtractionRun`, `cancelExtractionRun`,
`deleteExtractionRun`, `downloadExtractionFile`, `retryExtractionRun`, `reconcileStuckRuns`) e
`generateFiles`. Contrato público inalterado: `bitrix.service.ts` continua re-exportando os mesmos
8 símbolos de `./service/extraction.js`; `__setExtractionRetryDelayForTests` é re-exportado de
`extraction.ts` para não quebrar `__tests__/extraction.test.ts`. Nenhum swallow de erro
introduzido (B-11/B-12 preservados: paginação parcial continua virando `completed_partial` +
métrica `bitrixExtractionPartialTotal`).

`docs/architecture/HOTSPOT_EXCEPTIONS.md`: bloco de exceção de `extraction.ts` **removido**
(estava obsoleto — o próprio gate o sinalizava como "exceção que não corresponde a nenhum arquivo
que precise dela"); arquivo incluído na lista de "Débito conhecido" com 802 linhas.

### Evidências

- `npm run check:hotspots` → ✅ exit 0 — "2036 arquivo(s) verificado(s), 0 acima de 1000 linhas
  sem exceção válida"; `extraction.ts` fora da lista de exceções.
- `npx tsc --noEmit` → ✅ exit 0, sem erros.
- `npx biome check` nos 3 arquivos → ✅ limpo (após `biome check --write` de formatação).
- `npm run lint` (`biome lint src`) → exit 0; 1516 warnings pré-existentes no repo, **nenhum nos
  arquivos alterados**.
- `npx vitest run -c vitest.unit.config.ts src/features/integrations/bitrix/service/__tests__/` →
  ✅ **17 arquivos / 194 testes passando** (inclui `extraction.test.ts`: 44 testes — paginação,
  cancelamento cooperativo, checkpoint incremental, teto de segurança, retry).

### Pendências

- Submeter SHA congelado ao Agente 09 (Silas) para parecer APROVADO antes de integrar.
- Interseção com Onda 3 (`hub-tasks authz`, `5a1e85605`): não houve sobreposição de arquivos —
  esta refatoração tocou apenas `service/extraction*.ts` e `HOTSPOT_EXCEPTIONS.md`.
- E2E de extração real contra Bitrix permanece dependente de credenciais/stub (não executado —
  suítes unitárias cobrem os contratos).
