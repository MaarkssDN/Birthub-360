import { logger } from '../../../../lib/logger.js';
import { computeBackoffDelayMs, sleep } from '../../../../shared/http/retryWithBackoff.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';
import { BitrixCallAbortedError, BitrixDefinitiveError, callBitrix } from './client.js';
import { type BitrixExtractionEntity, EXTRACTION_ENTITY_SPECS } from './extractionEntities.js';
import { bitrixExtractionRetriesTotal } from './metrics.js';

// ── Motor de paginação Bitrix24 das extrações (extraído de extraction.ts — Onda
// consolidação-20261124, remediação do hotspot arquitetural) ──────────────────────────────────
//
// Contém APENAS o loop de páginas (`extractEntityPages`): cursor `start`/`next`, teto de
// segurança, retentativa por página com backoff e propagação de cancelamento. O orquestrador
// por entidade/run continua em `extraction.ts` — este módulo não conhece Prisma nem o modelo
// `BitrixExtractionRun`, só o contrato HTTP do Bitrix.

// Proteção contra loop infinito (item obrigatório da spec de extração) — 500 páginas de 50
// registros = até 25.000 registros por entidade numa única execução. Não é um teto de produto
// (uma organização grande pode ter mais que isso), é uma rede de segurança: se atingido,
// `pagesExhausted: false` fica registrado no progresso em vez de a extração rodar para sempre.
export const PAGE_SAFETY_CAP = 500;

const MAX_PAGE_RETRIES = 3;

interface BitrixListResponse {
  result: Record<string, unknown>[];
  next?: number;
  total?: number;
}

let extractionBackoffDelayFn = (attempt: number) => computeBackoffDelayMs(attempt, 200, 2000);
let extractionSleepFn = sleep;

/** Configura atraso de retentativa para testes unitários — permite eliminar waits reais. */
export function __setExtractionRetryDelayForTests(
  delayFn?: (attempt: number) => number,
  sleepFn?: (ms: number) => Promise<void>,
) {
  extractionBackoffDelayFn =
    delayFn ?? ((attempt: number) => computeBackoffDelayMs(attempt, 200, 2000));
  extractionSleepFn = sleepFn ?? sleep;
}

/**
 * Backoff compartilhado entre a retentativa POR PÁGINA (aqui dentro) e a retentativa da
 * ENTIDADE INTEIRA (em `extraction.ts`) — ambas usam o mesmo par de funções injetáveis para
 * que `__setExtractionRetryDelayForTests` controle os dois caminhos de uma vez.
 */
export async function waitExtractionRetryBackoff(attempt: number): Promise<void> {
  await extractionSleepFn(extractionBackoffDelayFn(attempt));
}

export async function extractEntityPages(
  organizationId: string,
  webhookUrl: string,
  entity: BitrixExtractionEntity,
  filter: Record<string, unknown>,
  select: string[] | undefined,
  correlationId: string,
  onPage: (processedSoFar: number, nextStart: number | null) => Promise<boolean>,
  signal?: AbortSignal,
  /**
   * ONDA-022/P1-03 item 5 (OOM): quando presente, cada página é entregue ao callback (ex.:
   * spool em disco) e NÃO é acumulada em `rows` — a memória fica limitada a ~1 página por
   * entidade em vez de todas as páginas de todas as entidades.
   */
  onRows?: (pageRows: Record<string, unknown>[]) => Promise<void>,
  /**
   * Retomada por cursor (FIX-BITRIX-BATCH-20261215): uma retentativa da entidade após falha
   * transitória continua do `next` da última página já gravada no spool, em vez de refazer a
   * entidade inteira. `initialTotalRows` mantém a contagem acumulada entre segmentos e
   * `maxPages` é o saldo do teto de segurança já consumido pelos segmentos anteriores.
   */
  resume?: { initialStart?: number; initialTotalRows?: number; maxPages?: number },
): Promise<{
  rows: Record<string, unknown>[];
  totalRows: number;
  pagesScanned: number;
  pagesExhausted: boolean;
  cancelled: boolean;
  nextStart: number | null;
  /** Total informado pela origem (data.total), quando presente — prova de completude B-12. */
  expectedTotal: number | null;
  /** Página vazia ainda com cursor next: truncamento, nunca esgotamento. */
  emptyPageWithNext: boolean;
}> {
  const method = EXTRACTION_ENTITY_SPECS[entity].listMethod;
  const rows: Record<string, unknown>[] = [];
  let totalRows = resume?.initialTotalRows ?? 0;
  let start = resume?.initialStart ?? 0;
  const maxPages = resume?.maxPages ?? PAGE_SAFETY_CAP;
  let pagesScanned = 0;
  let pagesExhausted = false;
  let cancelled = false;
  let nextStart: number | null = start;
  let expectedTotal: number | null = null;
  let emptyPageWithNext = false;

  while (pagesScanned < maxPages) {
    // Cancelamento cooperativo (TAREFA-SANEAMENTO-046): abort entre páginas encerra sem nova
    // chamada de rede — o signal também é propagado a cada `callBitrix` abaixo.
    if (signal?.aborted) throw new BitrixCallAbortedError();
    const params: Record<string, unknown> = { filter, start };
    if (select) params.select = select;
    if (entity !== 'user') params.order = { ID: 'ASC' }; // ordem estável — evita pular/duplicar registro se algo for criado/alterado entre páginas

    let data: BitrixListResponse | null = null;
    let pageAttempt = 1;

    while (pageAttempt <= MAX_PAGE_RETRIES) {
      try {
        data = await callBitrix<BitrixListResponse>(webhookUrl, method, params, {
          correlationId,
          signal,
        });
        break;
      } catch (err: any) {
        // Cancelamento cooperativo propaga imediatamente — nunca retentado como falha transitória.
        if (err instanceof BitrixCallAbortedError) throw err;
        // Erro definitivo (401/403/filtro inválido) propaga imediatamente sem retentar
        if (
          err instanceof BitrixDefinitiveError ||
          err?.statusCode === 401 ||
          err?.statusCode === 403 ||
          err?.statusCode === 400
        ) {
          throw err;
        }

        if (pageAttempt >= MAX_PAGE_RETRIES) {
          logger.error(
            { correlationId, entity, start, pageAttempt, maxPageAttempts: MAX_PAGE_RETRIES, err },
            '[bitrix] Retentativas de página esgotadas na extração',
          );
          throw err;
        }

        const delay = extractionBackoffDelayFn(pageAttempt);
        logger.warn(
          {
            correlationId,
            entity,
            start,
            pageAttempt,
            maxPageAttempts: MAX_PAGE_RETRIES,
            delayMs: delay,
          },
          '[bitrix] Falha transitória ao buscar página da extração — retentando com backoff',
        );
        bitrixExtractionRetriesTotal.inc({ tenant: organizationId, entity });
        await extractionSleepFn(delay);
        pageAttempt++;
      }
    }

    if (!data) {
      throw new AppError(`Falha ao obter dados da página start=${start} do Bitrix24.`, 502);
    }

    // FIX-BITRIX-BATCH-7 (frente 8): cursor que não avança (next <= start, não inteiro ou
    // result malformado) faria o loop repetir a mesma página até o teto de 500, duplicando
    // registros no spool. Falha antes de entregar a página — retomada não grava duplicado.
    if (!Array.isArray(data.result)) {
      throw new AppError(`Resposta inválida do Bitrix24 na página start=${start}.`, 502);
    }
    if (data.next != null && (!Number.isInteger(data.next) || data.next <= start)) {
      throw new AppError(
        `Cursor de paginação inválido do Bitrix24 (start=${start}, next=${data.next}).`,
        502,
      );
    }

    if (typeof data.total === 'number' && Number.isFinite(data.total)) expectedTotal = data.total;
    totalRows += data.result.length;
    if (onRows) {
      await onRows(data.result);
    } else {
      rows.push(...data.result);
    }
    pagesScanned++;
    // Cursor só avança DEPOIS de a página ser entregue (onRows/spool) — se a gravação falhar,
    // o cursor persistido continua apontando para esta página e a retomada não pula registros.
    nextStart = data.next ?? null;

    cancelled = await onPage(totalRows, nextStart);
    if (cancelled) break;

    // B-12: página vazia COM next é truncamento retomável, não esgotamento —
    // antes virava pagesExhausted=true e a extração terminava 'completed'.
    if (data.result.length === 0 && data.next != null) {
      emptyPageWithNext = true;
      break;
    }
    if (data.next == null) {
      pagesExhausted = true;
      nextStart = null;
      break;
    }
    start = data.next;
  }

  return { rows, totalRows, pagesScanned, pagesExhausted, cancelled, nextStart, expectedTotal, emptyPageWithNext };
}
