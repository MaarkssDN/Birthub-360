import { createHash } from 'node:crypto';
import path from 'node:path';
import { logger } from '../logger.js';
import {
  EMBEDDING_DIMENSIONS,
  getEmbeddingIdentity,
  type EmbeddingIdentity,
} from './embedding-identity.js';

/**
 * Embeddings locais/TEI. O conteúdo não sai da infraestrutura no caminho local; no TEI, vai
 * apenas ao serviço configurado pelo operador. Modelo/provedor fazem parte da identidade do
 * espaço vetorial (embedding-identity.ts): falha de TEI NÃO cai silenciosamente para outro
 * modelo, porque isso misturaria vetores incompatíveis sob a mesma proveniência.
 */
export type EmbeddingKind = 'query' | 'passage';
export { EMBEDDING_DIMENSIONS };

const MAX_EMBEDDING_INPUT_CHARS = 100_000;
const EMBEDDING_CACHE_MAX_SIZE = 500;
const EMBEDDING_CACHE_TTL_MS = 15 * 60 * 1000;
const TEI_TIMEOUT_MS = 15_000;

type FeatureExtractor = (
  text: string,
  opts: { pooling: 'mean'; normalize: boolean },
) => Promise<{ data: Float32Array | number[] }>;

let carregando: Promise<FeatureExtractor> | null = null;
let carregandoModel: string | null = null;

function obterExtrator(model: string): Promise<FeatureExtractor> {
  if (carregando && carregandoModel === model) return carregando;

  carregandoModel = model;
  carregando = (async () => {
    const t0 = Date.now();
    const { pipeline, env } = await import('@xenova/transformers');
    env.allowLocalModels = false;
    env.cacheDir =
      process.env.LOCAL_EMBEDDING_CACHE || path.resolve(process.cwd(), '.cache/models');

    logger.info(
      { model },
      'Carregando modelo de embeddings local (primeira vez baixa ~400 MB)',
    );
    const revision = process.env.LOCAL_EMBEDDING_REVISION?.trim();
    const extrator = (await pipeline('feature-extraction', model, {
      ...(revision ? { revision } : {}),
    })) as unknown as FeatureExtractor;
    logger.info({ model, ms: Date.now() - t0 }, 'Modelo de embeddings local pronto');
    return extrator;
  })();

  carregando.catch(() => {
    if (carregandoModel === model) {
      carregando = null;
      carregandoModel = null;
    }
  });

  return carregando;
}

interface CacheEntry {
  vector: number[];
  expiresAt: number;
}

// Chave é hash (nunca texto bruto de documento), com TTL e LRU real: hit renova recência,
// cópia defensiva em toda leitura/escrita.
const embeddingCache = new Map<string, CacheEntry>();

function cacheKey(identity: EmbeddingIdentity, kind: EmbeddingKind, text: string): string {
  return createHash('sha256')
    .update(`${identity.provider}\0${identity.model}\0${identity.version}\0${kind}\0${text}`)
    .digest('hex');
}

function cacheGet(key: string): number[] | null {
  const entry = embeddingCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    embeddingCache.delete(key);
    return null;
  }
  embeddingCache.delete(key);
  embeddingCache.set(key, entry);
  return [...entry.vector];
}

function cacheSet(key: string, vector: number[]): void {
  embeddingCache.delete(key);
  while (embeddingCache.size >= EMBEDDING_CACHE_MAX_SIZE) {
    const oldestKey = embeddingCache.keys().next().value;
    if (!oldestKey) break;
    embeddingCache.delete(oldestKey);
  }
  embeddingCache.set(key, {
    vector: [...vector],
    expiresAt: Date.now() + EMBEDDING_CACHE_TTL_MS,
  });
}

function validateVector(vector: unknown, source: string): number[] {
  if (
    !Array.isArray(vector) ||
    vector.length !== EMBEDDING_DIMENSIONS ||
    !vector.every(Number.isFinite)
  ) {
    throw new Error(
      `${source} devolveu embedding inválido: esperado ${EMBEDDING_DIMENSIONS} dimensões finitas.`,
    );
  }
  return [...vector];
}

async function embedViaTei(
  identity: EmbeddingIdentity,
  text: string,
  kind: EmbeddingKind,
): Promise<number[]> {
  const baseUrl = process.env.TEI_BASE_URL?.trim().replace(/\/+$/, '');
  if (!baseUrl) throw new Error('TEI_BASE_URL não configurada para o provedor TEI.');
  const apiKey = process.env.TEI_API_KEY?.trim();
  const response = await fetch(`${baseUrl}/embed`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ inputs: `${kind}: ${text}` }),
    signal: AbortSignal.timeout(TEI_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`TEI falhou ao gerar embedding (HTTP ${response.status}).`);
  }
  const data = (await response.json()) as unknown;
  const vector = Array.isArray(data) ? data[0] : undefined;
  return validateVector(vector, `TEI (${identity.model})`);
}

/** Gera o vetor de um texto. `kind` define o prefixo exigido pelo e5. */
export async function embedLocal(text: string, kind: EmbeddingKind = 'passage'): Promise<number[]> {
  const normalizado = text.trim();
  if (!normalizado) throw new Error('O texto do embedding não pode ser vazio.');
  if (normalizado.length > MAX_EMBEDDING_INPUT_CHARS) {
    throw new Error(`O texto do embedding excede ${MAX_EMBEDDING_INPUT_CHARS} caracteres.`);
  }

  const identity = getEmbeddingIdentity();
  if (identity.provider === 'gateway') {
    throw new Error('embedLocal chamado com EMBEDDINGS_PROVIDER=gateway.');
  }

  const key = cacheKey(identity, kind, normalizado);
  const cached = cacheGet(key);
  if (cached) return cached;

  let vetor: number[];
  if (identity.provider === 'tei') {
    vetor = await embedViaTei(identity, normalizado, kind);
  } else {
    const extrator = await obterExtrator(identity.model);
    const saida = await extrator(`${kind}: ${normalizado}`, {
      pooling: 'mean',
      normalize: true,
    });
    vetor = validateVector(
      Array.from(saida.data as ArrayLike<number>),
      `Modelo local ${identity.model}`,
    );
  }

  cacheSet(key, vetor);
  return [...vetor];
}

/** Usado nos testes para reiniciar o estado do carregamento. */
export function resetLocalEmbeddings(): void {
  carregando = null;
  carregandoModel = null;
  embeddingCache.clear();
}

export const LOCAL_EMBEDDING_MODEL_ID = getEmbeddingIdentity({
  ...process.env,
  EMBEDDINGS_PROVIDER: 'local',
  TEI_BASE_URL: undefined,
}).model;
