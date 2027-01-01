import { createHash } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from './authenticateToken.js';

/**
 * idempotencyKey.ts — deduplicação de mutações HTTP por `X-Idempotency-Key`.
 *
 * Contrato (MISSÃO POS4-22-IDEM, outbox mobile do Agente 85):
 * - Header `X-Idempotency-Key: <string não-vazia, ≤ 255 chars>` em métodos mutantes
 *   (POST/PUT/PATCH/DELETE). Sem header → comportamento atual preservado (backward compat).
 * - A chave é namespaced por `organizationId` + id do usuário autenticado: a mesma key em
 *   orgs ou usuários diferentes nunca colide nem é comparada (isolamento multi-tenant e
 *   sem replay da resposta de outro usuário antes da autorização da rota).
 * - Mesma key + mesmo payload (método + path + body) → replay da resposta 2xx original
 *   com header `X-Idempotent-Replay: true` — efeito único garantido.
 * - Mesma key + payload diferente → 409 `IDEMPOTENCY_KEY_CONFLICT` (o cliente deve gerar
 *   uma nova key para uma nova intenção de mutação).
 * - Somente respostas 2xx são registradas: uma primeira tentativa que falhou (4xx/5xx)
 *   não "gasta" a key — retry com payload corrigido e mesma key é permitido.
 *
 * LIMITAÇÃO DOCUMENTADA (primeira iteração): o store é em memória por processo, com TTL de
 * 24h e teto de entradas. Não sobrevive a restart nem deduplica entre réplicas. Persistência
 * real (tabela com UNIQUE (organizationId, idempotencyKey)) é handoff para o Agente 01
 * (schema) — ver `.agents/handoffs/pos4/22-para-01-api-idem-schema.md`.
 */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const TTL_MS = 24 * 60 * 60 * 1000; // 24h
const MAX_KEY_LENGTH = 255;
const MAX_ENTRIES = 10_000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000; // 1h

interface CachedResponse {
  payloadHash: string;
  statusCode: number;
  body: unknown;
  // FIX-AUTH-137/138: como a resposta foi enviada — replay devolve pelo
  // mesmo caminho (json × send × end), com o content-type capturado.
  via: 'json' | 'send' | 'end';
  contentType?: string;
  // FIX-AUTH-139: headers definidos pelo handler (ex.: Location de um
  // 201, Cache-Control) também fazem parte da resposta original — sem
  // capturá-los, o replay devolvia status/corpo sem eles.
  headers?: Record<string, string | string[]>;
  // FIX-AUTH-144: bytes aproximados da entrada (corpo + headers) para
  // o orçamento agregado do store.
  bytes: number;
  expiresAt: number;
}

// Nunca replayar: set-cookie reemitiria cookie (sessão) da resposta
// original num retry; content-length é recalculado pelo Express no
// replay; os demais são hop-by-hop da conexão original.
const NON_REPLAYABLE_HEADERS = new Set([
  'set-cookie',
  'content-length',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'te',
  'trailer',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'x-idempotent-replay',
]);

function captureHeaders(res: Response): Record<string, string | string[]> | undefined {
  if (typeof res.getHeaders !== 'function') return undefined;
  const headers: Record<string, string | string[]> = {};
  for (const [name, value] of Object.entries(res.getHeaders())) {
    const lower = name.toLowerCase();
    if (NON_REPLAYABLE_HEADERS.has(lower) || value === undefined) continue;
    headers[lower] = Array.isArray(value) ? value.map(String) : String(value);
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
}

// FIX-AUTH-140: o corpo era guardado por referência — handler (ou
// middleware posterior) que muta o objeto após res.json/res.send
// alterava o replay futuro, que deixava de ser a resposta original.
// Snapshot na captura e cópia nova a cada replay: objeto/array via
// round-trip JSON (exatamente o que foi para o fio), Buffer copiado.
// Corpo não serializável (circular/BigInt) cai na referência — o
// res.json original lançaria de qualquer forma; resíduo declarado.
function cloneBody(body: unknown): unknown {
  if (Buffer.isBuffer(body)) return Buffer.from(body);
  if (body === null || typeof body !== 'object') return body;
  try {
    return JSON.parse(JSON.stringify(body)) as unknown;
  } catch {
    return body;
  }
}

// FIX-AUTH-143: só o acúmulo de res.write/res.end tinha teto (1 MiB,
// FIX-AUTH-138) — corpo grande via res.json/res.send era cacheado sem
// limite, e o store guarda até 10.000 entradas por 24h: um tenant com
// respostas 2xx grandes (exportação, listagem) enchia a memória do
// processo entrada a entrada. Acima do teto a resposta não é cacheada
// e a key não é gasta (retry reexecuta), mesmo resíduo declarado do
// stream grande da 138.
const MAX_CACHED_BODY_BYTES = 1024 * 1024;

// FIX-AUTH-144: o teto da 143 é por entrada — o store aceita 10.000
// entradas de até 1 MiB por 24h, ou seja, ~10 GiB teóricos de respostas
// cacheadas na memória do processo, bastando keys distintas com
// respostas grandes. Orçamento agregado: acima dele a varredura despeja
// as entradas mais antigas (mesma ordem do teto de entradas), então a
// key despejada simplesmente reexecuta no retry em vez de o processo
// crescer sem limite.
const MAX_STORE_BYTES = 64 * 1024 * 1024;

// FIX-AUTH-146: os headers capturados (FIX-AUTH-139) não tinham teto
// por entrada — um único header gigante (Location/URL assinada longa,
// header customizado refletindo entrada) entrava no store e a
// varredura do orçamento agregado despejava as entradas mais antigas
// até caber, ou seja, uma resposta despejava o cache inteiro e todas
// as keys despejadas reexecutavam no retry. Headers acima do teto não
// são cacheados nem gastam a key (retry reexecuta), mesmo resíduo
// declarado do corpo acima de 1 MiB da 143.
const MAX_CACHED_HEADER_BYTES = 64 * 1024;

function snapshotBody(body: unknown): { body: unknown; bytes: number } {
  if (body === undefined) return { body, bytes: 0 };
  if (Buffer.isBuffer(body)) return { body: Buffer.from(body), bytes: body.length };
  if (typeof body === 'string') return { body, bytes: Buffer.byteLength(body) };
  if (body === null || typeof body !== 'object') {
    return { body, bytes: Buffer.byteLength(String(body)) };
  }
  try {
    const serialized = JSON.stringify(body) as string | undefined;
    if (serialized === undefined) return { body, bytes: 0 };
    return {
      body: JSON.parse(serialized) as unknown,
      bytes: Buffer.byteLength(serialized),
    };
  } catch {
    // Não serializável (circular/BigInt): não cachear — o res.json
    // original lançaria de qualquer forma.
    return { body, bytes: Number.POSITIVE_INFINITY };
  }
}

const store = new Map<string, CachedResponse>();

// FIX-AUTH-141: a key só era gravada quando a resposta 2xx saía —
// requisição concorrente com a mesma key (retry do outbox enquanto a
// primeira ainda executa) não achava nada no store e executava a
// mutação em paralelo, quebrando o efeito único. A primeira execução
// reserva a key em voo: concorrente com o mesmo payload recebe 409
// IDEMPOTENCY_KEY_IN_PROGRESS (retry posterior faz replay) e com
// payload diferente recebe o mesmo 409 de conflito. A reserva é
// liberada na captura 2xx, em resposta não-2xx, no finish/close da
// resposta ou ao expirar (handler que nunca responde não trava a key
// para sempre) — sempre só a própria reserva, por identidade.
const IN_FLIGHT_TTL_MS = 10 * 60 * 1000; // 10min
interface InFlight {
  payloadHash: string;
  expiresAt: number;
}
const inFlight = new Map<string, InFlight>();

// FIX-AUTH-145: o middleware é montado mais de uma vez na mesma cadeia
// (routes.ts: /api/leads e /api/leads/:leadId/notes) — POST de nota
// atravessa a primeira montagem sem casar rota em leadRoutes e cai na
// segunda, que achava a reserva em voo da própria requisição e
// respondia 409 IDEMPOTENCY_KEY_IN_PROGRESS contra si mesma, sem nunca
// executar o handler. Requisição que já reservou esta key nesta
// passagem atravessa as montagens seguintes direto (sem nova reserva
// nem captura duplicada); requisição distinta com a mesma key segue
// 409, e a mesma requisição com key diferente processa normalmente.
let processedRequests = new WeakMap<object, Set<string>>();

function storeKey(organizationId: string, userId: string, idempotencyKey: string): string {
  // Tupla JSON, nunca concatenação crua: ('org', '-Ashared') e
  // ('org-A', 'shared') colidiriam no mesmo namespace e uma org receberia
  // replay da resposta da outra (FIX-AUTH-103).
  // FIX-AUTH-147: o namespace era só a organização — outro usuário da
  // mesma org com a mesma key (previsível/reutilizada) e o mesmo payload
  // recebia o replay da resposta original sem passar pela autorização da
  // rota (o middleware é montado antes do requireRole, ex.: /api/mobile),
  // e a reserva em voo também vazava entre usuários. A identidade do
  // usuário entra na tupla: retry do mesmo usuário deduplica igual,
  // usuário distinto executa (e é autorizado) por conta própria.
  return JSON.stringify([organizationId, userId, idempotencyKey]);
}

// FIX-AUTH-150: teto de profundidade da serialização do hash. Corpo
// JSON válido profundamente aninhado (o JSON.parse aceita dezenas de
// milhares de níveis dentro do limite de tamanho) estourava a
// recursão do stableStringify com RangeError síncrono no middleware —
// 500 sem executar a mutação, e todo retry com a mesma key quebrava
// igual. O teto também corta corpo circular (mutação de req.body por
// middleware anterior) antes da pilha. Payload legítimo não chega
// perto: acima do teto o hash falha e não deduplica (abaixo).
const MAX_PAYLOAD_DEPTH = 512;

/** Serialização estável (chaves de objeto ordenadas) para hash determinístico do payload. */
function stableStringify(value: unknown, depth = 0): string {
  if (depth > MAX_PAYLOAD_DEPTH) {
    throw new Error('payload acima da profundidade máxima para hash de idempotência');
  }
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'undefined';
  }
  // FIX-AUTH-149: a serialização não seguia a semântica JSON para
  // undefined/function/symbol — {a: undefined} e {} são o mesmo
  // payload no fio (a chave é omitida), e [undefined] e [null]
  // também (vira null no array), mas o hash diferia e o retry com a
  // mesma key recebia 409 IDEMPOTENCY_KEY_CONFLICT em vez do replay,
  // travando o cliente numa mutação já executada. Propriedade com
  // valor não serializável é omitida e item de array vira null, como
  // no JSON.stringify; {a: undefined} × {a: null} seguem payloads
  // distintos ({} × {"a":null} no fio) e o conflito é preservado.
  if (Array.isArray(value)) {
    return `[${value
      .map((item) => {
        const serialized = stableStringify(item, depth + 1);
        return serialized === 'undefined' ? 'null' : serialized;
      })
      .join(',')}]`;
  }
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => [k, stableStringify((value as Record<string, unknown>)[k], depth + 1)] as const)
    .filter(([, serialized]) => serialized !== 'undefined')
    .map(([k, serialized]) => `${JSON.stringify(k)}:${serialized}`);
  return `{${entries.join(',')}}`;
}

// FIX-AUTH-152: o hash usava req.originalUrl cru — a mesma mutação
// com a query reserializada pelo cliente (pares em outra ordem,
// '+' × '%20', chave percent-codificada, 'flag' × 'flag=', '?' vazio)
// é o mesmo payload para o parser do Express (req.query idêntico),
// mas o hash diferia e o retry com a mesma key recebia 409
// IDEMPOTENCY_KEY_CONFLICT em vez do replay, travando o cliente numa
// mutação já executada (mesma classe das FIX-AUTH-149/151). A query
// entra no hash na forma canônica: pares decodificados ordenados
// pela raiz da chave. A ordenação é estável e só pela raiz (parte
// antes de '[') porque a ordem entre pares da mesma raiz é
// significativa no qs — '?tag=a&tag=b' × '?tag=b&tag=a' e
// '?a[]=2&a=1' × '?a=1&a[]=2' são payloads distintos e seguem com
// 409 preservado; raízes distintas não interagem no parse. O path
// segue cru: grafia distinta de caminho (barra final, caixa) continua
// payload distinto — resíduo declarado, fundir caixa de parâmetro
// de caminho replayaria resposta de outro recurso.
// FIX-AUTH-153: só a caixa dos hexadecimais dos percent-triplets do
// path é normalizada — '%2f' × '%2F' e '%c3%a9' × '%C3%A9' são o
// mesmo parâmetro decodificado pelo Express, mas o hash cru diferia
// e o retry com a mesma key recebia 409 de conflito em vez do
// replay (mesma classe da 152, reserialização pelo cliente).
// Nenhum caractere é decodificado: '%2F' × '/' e '%31' × '1' seguem
// payloads distintos — decodificar fundiria segmento estático com
// parâmetro de rota (o Express não casa '%6ceads' com a rota
// estática, mas casa como ':id'), replayando resposta de outro
// handler.
function canonicalPath(path: string): string {
  return path.replace(/%[0-9a-fA-F]{2}/g, (triplet) => triplet.toUpperCase());
}

function canonicalUrl(originalUrl: string): string {
  const queryIndex = originalUrl.indexOf('?');
  if (queryIndex === -1) return canonicalPath(originalUrl);
  const path = canonicalPath(originalUrl.slice(0, queryIndex));
  const pairs = [...new URLSearchParams(originalUrl.slice(queryIndex + 1))];
  if (pairs.length === 0) return path;
  const rootOf = (key: string): string => {
    const bracket = key.indexOf('[');
    return bracket === -1 ? key : key.slice(0, bracket);
  };
  const sorted = pairs
    .map((pair, index) => ({ pair, index }))
    .sort((a, b) => {
      const rootA = rootOf(a.pair[0]);
      const rootB = rootOf(b.pair[0]);
      if (rootA < rootB) return -1;
      if (rootA > rootB) return 1;
      return a.index - b.index;
    })
    .map(({ pair }) => pair);
  return `${path}?${JSON.stringify(sorted)}`;
}

function payloadHash(req: Request): string | null {
  // FIX-AUTH-150: hash que não pode ser calculado (profundidade acima
  // do teto, corpo circular, BigInt ou getter que lança em req.body
  // mutado por middleware anterior) não derruba a requisição — sem
  // hash não há como comparar payload com segurança, então não
  // deduplica, mesmo fail-open de organização/identidade inválida
  // (FIX-AUTH-103/148). O handler executa como se não houvesse key.
  try {
    // FIX-AUTH-151: corpo ausente e `{}` são a mesma mutação vazia no
    // fio — sem content-type o parser deixa req.body undefined, com
    // application/json e `{}` deixa objeto vazio — mas o hash diferia
    // ('undefined' × '{}') e o retry com a mesma key recebia 409
    // IDEMPOTENCY_KEY_CONFLICT em vez do replay, travando o cliente
    // numa mutação já executada (mesma classe da FIX-AUTH-149).
    // Corpo `null` (JSON null explícito) segue payload distinto.
    const body = req.body === undefined ? {} : req.body;
    return createHash('sha256')
      .update(`${req.method} ${canonicalUrl(req.originalUrl)}\n${stableStringify(body)}`)
      .digest('hex');
  } catch {
    return null;
  }
}

function sweepExpired(now: number): void {
  for (const [k, v] of store) {
    if (v.expiresAt <= now) store.delete(k);
  }
  // FIX-AUTH-142: reservas em voo expiradas só eram removidas quando a
  // mesma key voltava — handler travado com keys distintas acumulava
  // entradas para sempre e o mapa em voo não tinha teto. A varredura
  // (timer + teto abaixo) remove as expiradas de qualquer key.
  for (const [k, v] of inFlight) {
    if (v.expiresAt <= now) inFlight.delete(k);
  }
  // Tetos de memória (entradas e bytes agregados, FIX-AUTH-144): Map
  // preserva ordem de inserção — despeja os mais antigos até caber.
  let totalBytes = 0;
  for (const v of store.values()) totalBytes += v.bytes;
  while (store.size > MAX_ENTRIES || totalBytes > MAX_STORE_BYTES) {
    const oldest = store.keys().next().value;
    if (oldest === undefined) break;
    totalBytes -= store.get(oldest)?.bytes ?? 0;
    store.delete(oldest);
  }
}

const sweepTimer = setInterval(() => sweepExpired(Date.now()), SWEEP_INTERVAL_MS);
sweepTimer.unref?.();

/** Apenas para testes — esvazia o store em memória. */
export function __resetIdempotencyStoreForTests(): void {
  store.clear();
  inFlight.clear();
  processedRequests = new WeakMap<object, Set<string>>();
}

export function idempotencyKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const rawKey = req.get('x-idempotency-key');
  if (typeof rawKey !== 'string' || rawKey.trim().length === 0) {
    next();
    return;
  }
  const idempotencyKey = rawKey.trim();
  if (idempotencyKey.length > MAX_KEY_LENGTH) {
    res.status(400).json({
      success: false,
      code: 'INVALID_IDEMPOTENCY_KEY',
      error: `X-Idempotency-Key excede ${MAX_KEY_LENGTH} caracteres`,
    });
    return;
  }

  const organizationId = (req as AuthRequest).user?.organizationId;
  // Rotas autenticadas sempre têm user.organizationId (requireTenant); se não houver,
  // não há como namespacer com segurança — deixa o fluxo normal decidir (fail-open
  // preserva backward compat; a key simplesmente não deduplica). Fora da forma string
  // não-vazia (em branco, array coagido) também não deduplica: namespace em branco ou
  // coagido seria compartilhado entre tenants (FIX-AUTH-103).
  if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
    next();
    return;
  }

  // FIX-AUTH-147: identidade fora da forma string não-vazia (authenticateToken
  // já rejeita sessão assim, FIX-AUTH-90) não coage — array/objeto com
  // toString não vira o id de outro usuário.
  // FIX-AUTH-148: mas cair num compartimento vazio compartilhado reabriu o
  // vazamento entre usuários que a 147 fechou — duas requisições da mesma
  // org sem identidade válida (id ausente, em branco ou malformado de
  // usuários distintos) dividiam o namespace '' e a segunda recebia replay
  // (ou 409 em voo) da primeira. Sem identidade válida não há como
  // namespacer com segurança: não deduplica, mesmo fail-open da
  // organizationId em branco/não-string (FIX-AUTH-103).
  const rawUserId: unknown = (req as AuthRequest).user?.id;
  if (typeof rawUserId !== 'string' || rawUserId.trim().length === 0) {
    next();
    return;
  }
  const userId = rawUserId;

  const now = Date.now();
  const key = storeKey(organizationId, userId, idempotencyKey);
  // FIX-AUTH-145: segunda montagem na mesma requisição (leads → notes)
  // não é concorrente de si mesma — atravessa sem 409 nem recaptura.
  if (processedRequests.get(req)?.has(key)) {
    next();
    return;
  }
  const hash = payloadHash(req);
  if (hash === null) {
    // FIX-AUTH-150: payload sem hash calculável não deduplica nem
    // reserva a key (passthrough, como organização inválida).
    next();
    return;
  }
  const cached = store.get(key);

  if (cached) {
    if (cached.expiresAt <= now) {
      store.delete(key);
    } else if (cached.payloadHash !== hash) {
      res.status(409).json({
        success: false,
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        error:
          'X-Idempotency-Key já utilizada com payload diferente nesta organização. ' +
          'Gere uma nova chave para uma nova mutação.',
      });
      return;
    } else {
      // Replay idempotente: mesma key + mesmo payload → resposta original, efeito único.
      if (cached.headers) {
        for (const [name, value] of Object.entries(cached.headers)) {
          res.set(name, value);
        }
      }
      res.set('X-Idempotent-Replay', 'true');
      if (cached.via === 'send') {
        if (cached.contentType) res.set('Content-Type', cached.contentType);
        res.status(cached.statusCode).send(cloneBody(cached.body));
      } else if (cached.via === 'end') {
        if (cached.contentType) res.set('Content-Type', cached.contentType);
        res.status(cached.statusCode);
        res.end(cloneBody(cached.body) as string | Buffer | undefined);
      } else {
        res.status(cached.statusCode).json(cloneBody(cached.body));
      }
      return;
    }
  }

  const pending = inFlight.get(key);
  if (pending) {
    if (pending.expiresAt <= now) {
      inFlight.delete(key);
    } else if (pending.payloadHash !== hash) {
      res.status(409).json({
        success: false,
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        error:
          'X-Idempotency-Key já utilizada com payload diferente nesta organização. ' +
          'Gere uma nova chave para uma nova mutação.',
      });
      return;
    } else {
      res.set('Retry-After', '1');
      res.status(409).json({
        success: false,
        code: 'IDEMPOTENCY_KEY_IN_PROGRESS',
        error:
          'X-Idempotency-Key com requisição idêntica ainda em execução nesta ' +
          'organização. Aguarde e repita para receber o replay da resposta original.',
      });
      return;
    }
  }
  // FIX-AUTH-142: teto do mapa em voo, mesmo limite do store. Cheio de
  // reservas ainda válidas, nega fail-closed (503) em vez de crescer sem
  // limite ou executar sem reserva e quebrar o efeito único.
  if (inFlight.size >= MAX_ENTRIES) {
    sweepExpired(now);
    if (inFlight.size >= MAX_ENTRIES) {
      res.set('Retry-After', '1');
      res.status(503).json({
        success: false,
        code: 'IDEMPOTENCY_IN_FLIGHT_LIMIT',
        error:
          'Limite de requisições com X-Idempotency-Key em execução atingido ' +
          'neste processo. Aguarde e repita a requisição.',
      });
      return;
    }
  }
  const reservation: InFlight = { payloadHash: hash, expiresAt: now + IN_FLIGHT_TTL_MS };
  inFlight.set(key, reservation);
  // Só marca quem de fato reservou: passthrough sem organização/key
  // numa montagem não impede a montagem seguinte de processar.
  const processed = processedRequests.get(req) ?? new Set<string>();
  processed.add(key);
  processedRequests.set(req, processed);
  const releaseReservation = (): void => {
    if (inFlight.get(key) === reservation) inFlight.delete(key);
  };
  if (typeof res.once === 'function') {
    res.once('finish', releaseReservation);
    res.once('close', releaseReservation);
  }

  // Primeira execução: captura a resposta para replay futuro. Só respostas 2xx são
  // cacheadas — falhas não consomem a key.
  // FIX-AUTH-137: só res.json era capturado — handler 2xx via res.send
  // (DELETE de lead/note responde 204 send()) não gastava a key e o
  // retry com mesma key/payload reexecutava a mutação, quebrando o
  // efeito único prometido. res.send (e res.sendStatus, que o chama)
  // também captura, com status/corpo/content-type para o replay.
  // Guarda de captura única: res.json do Express chama res.send por
  // dentro — a primeira captura (json) vence, sem sobrescrever.
  // FIX-AUTH-138: res.end direto (resíduo declarado da 137) também
  // captura — handler 2xx que fecha com res.end(chunk) não gastava a
  // key e o retry reexecutava a mutação. res.send do Express chama
  // res.end por dentro, mas a captura send (primeira) vence. Chunks de
  // res.write anteriores ao end são acumulados para o replay não sair
  // truncado; write após captura/end não entra (resposta já fechada).
  let captured = false;
  const capture = (via: 'json' | 'send' | 'end', body: unknown): void => {
    if (captured) return;
    if (res.statusCode < 200 || res.statusCode >= 300) {
      // Resposta final não-2xx não consome a key: libera a reserva em
      // voo para o retry reexecutar (FIX-AUTH-141).
      releaseReservation();
      return;
    }
    captured = true;
    const snapshot = snapshotBody(body);
    if (snapshot.bytes > MAX_CACHED_BODY_BYTES) {
      // Corpo acima do teto não entra no store nem gasta a key
      // (FIX-AUTH-143): libera a reserva para o retry reexecutar.
      releaseReservation();
      return;
    }
    const headers = captureHeaders(res);
    const headerBytes = headers
      ? Object.entries(headers).reduce(
          (sum, [name, value]) =>
            sum +
            Buffer.byteLength(name) +
            (Array.isArray(value)
              ? value.reduce((s, v) => s + Buffer.byteLength(v), 0)
              : Buffer.byteLength(value)),
          0,
        )
      : 0;
    if (headerBytes > MAX_CACHED_HEADER_BYTES) {
      // Headers acima do teto não entram no store nem gastam a key
      // (FIX-AUTH-146): libera a reserva para o retry reexecutar, em
      // vez de uma resposta despejar o cache inteiro na varredura.
      releaseReservation();
      return;
    }
    store.set(key, {
      payloadHash: hash,
      statusCode: res.statusCode,
      body: snapshot.body,
      via,
      contentType: via === 'json' ? undefined : res.get?.('content-type'),
      headers,
      bytes: snapshot.bytes + headerBytes,
      expiresAt: Date.now() + TTL_MS,
    });
    releaseReservation();
    sweepExpired(Date.now());
  };
  const originalJson = res.json.bind(res);
  res.json = ((body?: unknown) => {
    capture('json', body);
    return originalJson(body);
  }) as Response['json'];
  if (typeof res.send === 'function') {
    const originalSend = res.send.bind(res);
    res.send = ((body?: unknown) => {
      capture('send', body);
      return originalSend(body);
    }) as Response['send'];
  }
  if (typeof res.end === 'function') {
    const written: Buffer[] = [];
    // Teto do acúmulo: stream acima dele não é capturado (replay truncado
    // seria pior que não gastar a key) — resíduo declarado.
    let writtenBytes = 0;
    let writtenOverflow = false;
    const pushWritten = (buf: Buffer): void => {
      writtenBytes += buf.length;
      if (writtenBytes > 1024 * 1024) {
        writtenOverflow = true;
        written.length = 0;
        return;
      }
      if (!writtenOverflow) written.push(buf);
    };
    const toBuffer = (chunk: unknown, encoding: unknown): Buffer | undefined => {
      if (typeof chunk === 'string') {
        return Buffer.from(
          chunk,
          typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8',
        );
      }
      if (Buffer.isBuffer(chunk)) return Buffer.from(chunk);
      if (chunk instanceof Uint8Array) return Buffer.from(chunk);
      return undefined;
    };
    if (typeof res.write === 'function') {
      const originalWrite = res.write.bind(res);
      res.write = ((chunk: unknown, encoding?: unknown, callback?: unknown) => {
        if (!captured) {
          const buf = toBuffer(chunk, encoding);
          if (buf) pushWritten(buf);
        }
        return (originalWrite as (...args: unknown[]) => boolean)(chunk, encoding, callback);
      }) as Response['write'];
    }
    const originalEnd = res.end.bind(res);
    res.end = ((chunk?: unknown, encoding?: unknown, callback?: unknown) => {
      const last = toBuffer(chunk, encoding);
      if (last) pushWritten(last);
      const body =
        written.length === 0
          ? undefined
          : written.length === 1 && typeof chunk === 'string'
            ? chunk
            : Buffer.concat(written);
      if (!writtenOverflow) capture('end', body);
      else releaseReservation();
      return (originalEnd as (...args: unknown[]) => Response)(chunk, encoding, callback);
    }) as Response['end'];
  }

  next();
}
