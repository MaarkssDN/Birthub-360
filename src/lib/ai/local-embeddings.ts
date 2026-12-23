import path from 'node:path';
import { logger } from '../logger.js';

/**
 * Embeddings gerados localmente, sem chave de API e sem chamada de rede.
 *
 * Por que local: as duas rotas externas do projeto falharam em produção de desenvolvimento — o
 * proxy LiteLLM fora do ar e a GEMINI_API_KEY com a Generative Language API bloqueada por
 * restrição do projeto Google. Rodar o modelo aqui elimina essa classe de falha e, num CRM, tem o
 * ganho de que o conteúdo dos documentos nunca sai da infraestrutura.
 *
 * Modelo: multilingual-e5-base — 768 dimensões, exatamente o que a coluna `vector(768)` espera,
 * então trocar de provedor não exigiu migration.
 */

/** O e5 foi treinado com estes prefixos; sem eles a qualidade da recuperação cai bastante. */
export type EmbeddingKind = 'query' | 'passage';

const MODEL_ID = process.env.LOCAL_EMBEDDING_MODEL || 'Xenova/multilingual-e5-base';

/** Dimensão esperada. Serve de guarda: se o modelo mudar e não bater, falha alto em vez de gravar lixo. */
export const EMBEDDING_DIMENSIONS = 768;

type FeatureExtractor = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean },
) => Promise<{ data: Float32Array | number[] }>;

let carregando: Promise<FeatureExtractor> | null = null;

/**
 * Carrega o modelo uma única vez por processo.
 *
 * A primeira chamada baixa ~400 MB e leva dezenas de segundos; as seguintes usam o cache em disco
 * e sobem em poucos segundos. Por isso o carregamento é preguiçoso — subir o servidor não deve
 * esperar por um modelo que talvez ninguém use naquela execução.
 */
function obterExtrator(): Promise<FeatureExtractor> {
  if (carregando) return carregando;

  carregando = (async () => {
    const t0 = Date.now();
    const { pipeline, env } = await import('@xenova/transformers');

    // Sem isso o Transformers.js procura o modelo em disco antes de buscar no Hub e polui o log.
    env.allowLocalModels = false;
    // Cache fora de node_modules: um `npm ci` não deve forçar novo download de 400 MB.
    env.cacheDir =
      process.env.LOCAL_EMBEDDING_CACHE || path.resolve(process.cwd(), '.cache/models');

    logger.info(
      { model: MODEL_ID },
      'Carregando modelo de embeddings local (primeira vez baixa ~400 MB)',
    );
    const extrator = (await pipeline(
      'feature-extraction',
      MODEL_ID,
    )) as unknown as FeatureExtractor;
    logger.info({ model: MODEL_ID, ms: Date.now() - t0 }, 'Modelo de embeddings local pronto');
    return extrator;
  })();

  // Falha no carregamento não pode envenenar o cache: sem isto, um erro transitório de rede
  // deixaria a promise rejeitada memorizada e nenhuma tentativa futura funcionaria.
  carregando.catch(() => {
    carregando = null;
  });

  return carregando;
}

const EMBEDDING_CACHE_MAX_SIZE = 500;
const embeddingCache = new Map<string, number[]>();

/** Teto da chamada TEI: provedor pendurado não pode segurar o worker (fallback local assume). */
const TEI_TIMEOUT_MS = 10_000;

function setEmbeddingCache(key: string, vetor: number[]): void {
  if (!embeddingCache.has(key) && embeddingCache.size >= EMBEDDING_CACHE_MAX_SIZE) {
    const oldestKey = embeddingCache.keys().next().value;
    if (oldestKey) embeddingCache.delete(oldestKey);
  }
  embeddingCache.set(key, vetor);
/** Teto da chamada TEI sem deadline do chamador: TEI travado não pode segurar a requisição. */
export interface EmbedLocalOptions {
  /** Abort do chamador (ex.: desconexão HTTP). Abort nunca cai no fallback local. */
  signal?: AbortSignal;
  /**
   * Deadline total da chamada (TEI + fallback local), em ms. Estourado, rejeita por timeout
   * sem iniciar a próxima etapa. Sem ele, só o TEI tem teto próprio e o fallback é livre.
   */
  timeoutMs?: number;
}
function erroTimeout(timeoutMs: number): Error {
  const erro = new Error(`Timeout de ${timeoutMs}ms ao gerar embedding local.`);
  erro.name = 'TimeoutError';
  return erro;
}
function cachear(cacheKey: string, vetor: number[]): number[] {
  if (embeddingCache.size >= EMBEDDING_CACHE_MAX_SIZE) {
  embeddingCache.set(cacheKey, vetor);
  // Cópia: quem recebe não pode envenenar o cache mutando o array devolvido.
  return [...vetor];
}
/**
 * Espera `promessa` respeitando abort/deadline do chamador. O trabalho subjacente não é
 * cancelável no meio (download/inferência do Transformers.js seguem em segundo plano);
 * o que se garante é o chamador não esperar e o resultado abandonado não ser cacheado.
 */
async function comAbort<T>(
  promessa: Promise<T>,
  signal: AbortSignal | undefined,
  deadlineAt: number | undefined,
  timeoutMs: number | undefined,
): Promise<T> {
  signal?.throwIfAborted();
  const restante = deadlineAt === undefined ? undefined : deadlineAt - Date.now();
  if (restante !== undefined && restante <= 0) throw erroTimeout(timeoutMs ?? 0);
  if (!signal && restante === undefined) return promessa;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let aoAbortar: (() => void) | undefined;
  try {
    return await Promise.race([
      promessa,
      new Promise<never>((_resolve, reject) => {
        if (signal) {
          aoAbortar = () => reject(signal.reason);
          signal.addEventListener('abort', aoAbortar, { once: true });
        }
        if (restante !== undefined) {
          timer = setTimeout(() => reject(erroTimeout(timeoutMs ?? restante)), restante);
        }
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (signal && aoAbortar) signal.removeEventListener('abort', aoAbortar);
}

/** Gera o vetor de um texto. `kind` define o prefixo exigido pelo e5. */
export async function embedLocal(
  text: string,
  kind: EmbeddingKind = 'passage',
  options?: EmbedLocalOptions,
): Promise<number[]> {
  const { signal, timeoutMs } = options ?? {};
  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    throw new Error('timeoutMs do embedding deve ser um número finito maior que zero.');
  }
  signal?.throwIfAborted();
  const deadlineAt = timeoutMs === undefined ? undefined : Date.now() + timeoutMs;

  const normalizado = text.trim();
  if (!normalizado) throw new Error('O texto do embedding não pode ser vazio.');

  const cacheKey = `${kind}:${normalizado}`;
  const cached = embeddingCache.get(cacheKey);
  if (cached) {
    return [...cached];
  }

  // Suporte ao TEI (Text Embeddings Inference - open-source engine de altíssima performance)
  if (process.env.TEI_BASE_URL) {
    const teiUrl = process.env.TEI_BASE_URL.replace(/\/+$/, '');
    const restante = deadlineAt === undefined ? undefined : deadlineAt - Date.now();
    const controller = new AbortController();
    const aoAbortar = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', aoAbortar, { once: true });
    const timer = setTimeout(
      () => controller.abort(erroTimeout(restante ?? TEI_TIMEOUT_MS)),
      Math.min(TEI_TIMEOUT_MS, restante ?? TEI_TIMEOUT_MS),
    );
    try {
      const res = await fetch(`${teiUrl}/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ inputs: `${kind}: ${normalizado}` }),
        signal: AbortSignal.timeout(TEI_TIMEOUT_MS),
      });
      if (res.ok) {
        const data = (await res.json()) as number[][];
        if (data?.[0] && data[0].length === EMBEDDING_DIMENSIONS) {
          setEmbeddingCache(cacheKey, data[0]);
          return data[0];
        }
        signal: controller.signal,
      if (!res.ok) throw new Error(`TEI respondeu HTTP ${res.status}.`);
      const data = (await res.json()) as number[][];
      const vetorTei = data?.[0];
      if (
        !Array.isArray(vetorTei) ||
        vetorTei.length !== EMBEDDING_DIMENSIONS ||
        !vetorTei.every(Number.isFinite)
      ) {
        throw new Error('TEI devolveu um embedding inválido.');
      }
      signal?.throwIfAborted();
      return cachear(cacheKey, vetorTei);
    } catch (erro) {
      // Abort/deadline do chamador não é falha do TEI: propagar, sem gastar inferência local
      // para quem já desistiu. Só falha do TEI (rede/HTTP/resposta/teto próprio) cai no fallback.
      signal?.throwIfAborted();
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) throw erroTimeout(timeoutMs ?? 0);
      logger.warn(
        { err: erro instanceof Error ? erro.message : String(erro) },
        'TEI indisponível; fallback para o modelo de embeddings local',
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', aoAbortar);
    }
  }

  const extrator = await comAbort(obterExtrator(), signal, deadlineAt, timeoutMs);
  signal?.throwIfAborted();
  const saida = await comAbort(
    extrator(`${kind}: ${normalizado}`, { pooling: 'mean', normalize: true }),
    signal,
    deadlineAt,
    timeoutMs,
  );
  const vetor = Array.from(saida.data as ArrayLike<number>);

  if (vetor.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `O modelo ${MODEL_ID} devolveu ${vetor.length} dimensões, mas a coluna espera ${EMBEDDING_DIMENSIONS}.`,
    );
  }
  if (!vetor.every(Number.isFinite)) {
    throw new Error('O modelo devolveu um embedding com valores inválidos.');
  }

  setEmbeddingCache(cacheKey, vetor);

  return vetor;
  signal?.throwIfAborted();
  return cachear(cacheKey, vetor);
}

/** Usado nos testes para reiniciar o estado do carregamento. */
export function resetLocalEmbeddings(): void {
  carregando = null;
  embeddingCache.clear();
}

export const LOCAL_EMBEDDING_MODEL_ID = MODEL_ID;
