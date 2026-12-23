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
function storeKey(organizationId: string, idempotencyKey: string): string {
  // Separador obrigatório: sem ele, org 'ab' + key 'c' colide com org 'a' +
  // key 'bc' — replay/conflito cross-tenant. Comprimento prefixado torna a
  // fronteira inequívoca mesmo se a key contiver ':'.
  return `${organizationId.length}:${organizationId}:${idempotencyKey}`;
  // Separador NUL: sem ele, org "ab"+key "c" colide com org "a"+key "bc" —
  // replay/conflict cruzado entre tenants. NUL não aparece em UUID nem em header HTTP.
  return `${organizationId}\u0000${idempotencyKey}`;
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
function stableStringify(value: unknown, depth = 0, key = '', applyToJSON = true): string {
  // FIX-AUTH-156: a semântica JSON da 149 não cobria toJSON nem
  // primitivos encaixotados — corpo transformado por middleware
  // anterior (ex.: data coagida para Date) serializava pelas chaves
  // próprias, ou seja '{}' para qualquer Date/Map/Set, e duas
  // mutações distintas com a mesma key colidiam no hash: a segunda
  // recebia o replay da primeira em vez de 409 de conflito, sem
  // executar. Como no JSON.stringify, toJSON é aplicado uma vez por
  // nível (com a chave do nível) e String/Number/Boolean
  // encaixotados desembrulham para o primitivo; Date distinta vira
  // payload distinto e Date × sua string ISO é o mesmo payload.
  // toJSON que devolve o próprio objeto estoura no teto de
  // profundidade e cai no fail-open da 150.
  if (
    applyToJSON &&
    value !== null &&
    (typeof value === 'object' || typeof value === 'function')
  ) {
    const toJSON = (value as { toJSON?: unknown }).toJSON;
    if (typeof toJSON === 'function') {
      return stableStringify(
        (toJSON as (k: string) => unknown).call(value, key),
        depth + 1,
        key,
        false,
      );
    }
  if (value instanceof String || value instanceof Number || value instanceof Boolean) {
    return JSON.stringify(value.valueOf()) ?? 'undefined';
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
      .map((item, index) => {
        const serialized = stableStringify(item, depth + 1, String(index));
        return serialized === 'undefined' ? 'null' : serialized;
      })
      .join(',')}]`;
  }
  const entries = Object.keys(value as Record<string, unknown>)
    .sort()
    .map((k) => [k, stableStringify((value as Record<string, unknown>)[k], depth + 1)] as const)
    .map((k) => [k, stableStringify((value as Record<string, unknown>)[k], depth + 1, k)] as const)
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

// FIX-AUTH-154: a ordenação da 152 era estável só pela raiz —
// subchaves da mesma raiz reordenadas pelo cliente
// ('filter[name]=x&filter[status]=y' × invertido) são o mesmo
// req.query no qs ({filter:{name,status}}), mas o hash diferia e o
// retry com a mesma key recebia 409 de conflito em vez do replay.
// Dentro da raiz, pares sem conflito de caminho são ordenados pela
// chave completa; havendo qualquer conflito no grupo, a ordem
// original é preservada inteira, porque nela a ordem é significativa
// no qs: mesma chave repetida vira array na ordem dos pares
// ('tag=a&tag=b'), caminho prefixo do outro também ('a[]=2&a=1' ×
// 'a=1&a[]=2' e 'a[b]=1&a[b][]=2' × invertido geram arrays em ordens
// distintas) e segmento numérico/vazio contra nomeado mistura
// array com objeto. Chave malformada conta como conflito — sem
// canonizar o que o parser pode ler de outro jeito (colchete sem
// fechar é segmento literal, FIX-AUTH-179).
function keySegments(key: string): string[] | null {
  // FIX-AUTH-178: grupo aninhado balanceado ('a[[b]]', 'a[b[c]]')
  // era lido como malformado, mas o qs lê o conteúdo balanceado
  // como um segmento só ('[b]', 'b[c]', conferido localmente) —
  // irmão nomeado reordenado ('a[[b]]=1&a[c]=2' × invertido, mesmo
  // req.query), folha repetida ('a[[b]]=1&a[[b]]=2' =
  // 'a[[b]][0]=1&a[[b]][1]=2') e as demais normalizações dos
  // outros pares ficavam bloqueadas e o retry reserializado
  // recebia 409 de conflito em vez do replay, travando o cliente
  // numa mutação já executada (resíduo declarado da FIX-AUTH-167).
  // O segmento guarda o conteúdo balanceado cru e a reconstrução
  // '[segmento]' devolve a grafia original. Texto entre grupos
  // não removido pela FIX-AUTH-167 segue malformado, sem
  // canonizar.
  // FIX-AUTH-179: colchete sem fechar ('a[b', 'a[[b]', 'a[b[c')
  // era lido como malformado, mas o qs lê o restante cru como um
  // segmento só ('[b', '[[b]', '[b[c', conferido localmente) —
  // irmão nomeado reordenado ('a[b=1&a[c]=2' × invertido, mesmo
  // req.query), folha repetida com irmão e as demais
  // normalizações dos outros pares ficavam bloqueadas e o retry
  // reserializado recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada (resíduo
  // declarado da FIX-AUTH-178). O segmento guarda o restante
  // cru com o '[' inicial, distinto do segmento fechado de
  // mesmo nome ('[b' × 'b') e do balanceado ('[b]'); na raiz
  // ('[a') a chave inteira é o segmento literal do qs.
  const first = key.indexOf('[');
  const root = first === -1 ? key : key.slice(0, first);
  if (root.length === 0) {
    // Raiz vazia com grupo balanceado ('[]', '[a][b]' já
    // normalizado antes) segue malformada; sem fechar é literal.
    let level = 0;
    for (const char of key) {
      if (char === '[') level += 1;
      else if (char === ']') level -= 1;
      if (level === 0) return null;
    }
    return [key];
  }
  const segments = [root];
  let pos = first;
  while (pos >= 0 && pos < key.length) {
    if (key[pos] !== '[') return null;
    let level = 1;
    let i = pos + 1;
    let close = -1;
    while (i < key.length && close < 0) {
      if (key[i] === '[') level += 1;
      else if (key[i] === ']') {
        level -= 1;
        if (level === 0) close = i;
      }
      i += 1;
    }
    if (close < 0) {
      // FIX-AUTH-179: restante sem fechar é um segmento literal só.
      segments.push(key.slice(pos));
      break;
    }
    segments.push(key.slice(pos + 1, close));
    pos = close + 1;
  }
  return segments;
}

function keysConflict(a: string, b: string, counts: Map<string, number>): boolean {
  // FIX-AUTH-170: chave idêntica repetida no grupo ('a[0]=1&a[0]=2',
  // 'a[]=1&a[]=2', 'a[b]=1&a[b]=2') contava como conflito e o grupo
  // inteiro preservava a ordem original — irmão nomeado reordenado
  // ('a[0]=1&a[0]=2&a[b]=3' × 'a[b]=3&a[0]=1&a[0]=2', mesmo
  // req.query {a:{'0':['1','2'],b:'3'}} no qs, conferido
  // localmente) diferia no hash e o retry reserializado recebia 409
  // de conflito em vez do replay, travando o cliente numa mutação já
  // executada (mesma classe das FIX-AUTH-154/168/169; resíduo
  // declarado da 169). Ordenar pela chave completa é estável entre
  // as repetições, então a ordem dos valores delas segue payload
  // distinto; prefixo distinto e vazio contra numérico seguem
  // conflito abaixo.
  if (a === b) return false;
  // FIX-AUTH-174: segmento numérico que o qs lê como chave de
  // objeto — canônico >= 20 (fora do arrayLimit, FIX-AUTH-172) ou
  // grafia não-canônica com zero à esquerda ('020', '00', '01'):
  // 'a[]=1&a[020]=2' × invertido e 'a=1&a=2&a[020]=3' × invertido
  // são o mesmo req.query no qs ({a:{'0':'1','020':'2'}} e
  // {a:{'0':'1','1':'2','020':'3'}}, conferido localmente), mas a
  // grafia não-canônica ainda contava como conflito e o grupo
  // preservava a ordem original — retry reserializado recebia 409
  // de conflito em vez do replay, travando o cliente numa mutação
  // já executada (resíduo declarado das FIX-AUTH-172/173). A
  // grafia crua segue na forma canônica ('020' × '20' e '00' × '0'
  // são chaves distintas no qs); só a ordem deixa de importar.
  // Numérico canônico < 20 segue índice de array: contra '[]' e
  // como descendente de folha repetida a ordem decide o parse.
  const objectIndex = (segment: string): boolean =>
    /^\d+$/.test(segment) && (/^0\d/.test(segment) || Number(segment) >= 20);
  const segmentsA = keySegments(a);
  const segmentsB = keySegments(b);
  if (segmentsA === null || segmentsB === null) return true;
  const shared = Math.min(segmentsA.length, segmentsB.length);
  for (let i = 0; i < shared; i += 1) {
    if (segmentsA[i] === segmentsB[i]) continue;
    // Índices numéricos distintos ordenam sem mudar o parse
    // ('a[0]' × 'a[1]'). FIX-AUTH-168: vazio contra nomeado não é
    // conflito — 'a[]=1&a[b]=2' e o invertido são o mesmo
    // req.query ({a:{'0':'1',b:'2'}}, conferido localmente no qs:
    // o '[]' vira o índice sequencial entre os '[]' do pai e o
    // irmão nomeado não muda isso), mas o grupo preservava a ordem
    // original e o retry reserializado recebia 409 de conflito em
    // vez do replay, travando o cliente numa mutação já executada
    // (mesma classe das FIX-AUTH-154/162). Ordenar pela chave
    // completa é estável entre os '[]' repetidos, então a ordem
    // dos valores deles segue payload distinto.
    // FIX-AUTH-169: numérico contra nomeado também não é conflito
    // (resíduo declarado da 168) — 'a[0]=1&a[b]=2', 'a[2]=1&a[b]=2'
    // e 'a[20]=1&a[b]=2' e os invertidos são o mesmo req.query no
    // qs (objeto misto com a chave numérica crua, conferido
    // localmente), mas o grupo preservava a ordem original e o
    // retry reserializado recebia 409 em vez do replay. A
    // compactação esparsa da FIX-AUTH-161 já está bloqueada pelo
    // irmão nomeado, então o índice cru ordenado não funde grafias
    // que o qs lê distintas ('a[2]' × 'a[0]' com irmão nomeado).
    // Só vazio contra numérico segue conflito: 'a[]=1&a[0]=2' ×
    // invertido gera arrays em ordens distintas no qs.
    // FIX-AUTH-172: numérico canônico >= 20 é exceção (resíduo
    // declarado da 171) — fora do arrayLimit do qs ele é chave de
    // objeto, e 'a[]=1&a[]=2&a[20]=3' × invertido é o mesmo
    // req.query ({a:{'0':'1','1':'2','20':'3'}}, conferido
    // localmente), mas o grupo preservava a ordem original e o
    // retry reserializado recebia 409 de conflito em vez do
    // replay, travando o cliente numa mutação já executada.
    // Ordenar pela chave completa é estável entre os '[]'
    // repetidos, então a ordem dos valores deles segue payload
    // distinto. Numérico canônico < 20 segue conflito abaixo;
    // grafia não-canônica ('020', '00') é chave de objeto no qs e
    // também ordena (FIX-AUTH-174, ver objectIndex acima).
    const emptyVsNumeric =
      (segmentsA[i] === '' &&
        /^\d+$/.test(segmentsB[i] as string) &&
        !objectIndex(segmentsB[i] as string)) ||
      (segmentsB[i] === '' &&
        /^\d+$/.test(segmentsA[i] as string) &&
        !objectIndex(segmentsA[i] as string));
    return emptyVsNumeric;
  }
  // Um caminho distinto é prefixo do outro: a ordem dos pares
  // decide o array resultante no qs.
  // FIX-AUTH-171: folha repetida com descendente nomeado é exceção
  // (resíduo declarado da 170) — 'a=1&a=2&a[b]=3' e o invertido são
  // o mesmo req.query no qs ({a:{'0':'1','1':'2',b:'3'}}, conferido
  // localmente; idem 'a[b]=1&a[b]=2&a[b][c]=3'), porque a repetição
  // já fez o pai virar objeto e o filho nomeado entra por chave,
  // mas o grupo preservava a ordem original e o retry reserializado
  // recebia 409 de conflito em vez do replay, travando o cliente
  // numa mutação já executada. Ordenar pela chave completa é
  // estável entre as repetições, então a ordem dos valores delas
  // segue payload distinto. Folha única ('a=1&a[b]=2' o qs lê
  // array na ordem dos pares), descendente vazio/numérico
  // ('a[]=3', 'a[0]=3' idem) e folha vazia repetida
  // ('a[]=1&a[]=2&a[][b]=3') seguem conflito abaixo.
  const shorter = segmentsA.length < segmentsB.length ? segmentsA : segmentsB;
  const longer = segmentsA.length < segmentsB.length ? segmentsB : segmentsA;
  const shorterKey = segmentsA.length < segmentsB.length ? a : b;
  const extra = longer[shared] as string;
  // FIX-AUTH-172: descendente numérico canônico >= 20 idem — fora
  // do arrayLimit do qs ele é chave de objeto, e
  // 'a=1&a=2&a[20]=3' × invertido é o mesmo req.query
  // ({a:{'0':'1','1':'2','20':'3'}}, conferido localmente; idem
  // folha nomeada aninhada), mas o grupo preservava a ordem
  // original e o retry reserializado recebia 409 em vez do
  // replay. FIX-AUTH-174: descendente em grafia não-canônica
  // ('020', '00') idem — chave de objeto no qs, mesma classe.
  // Descendente numérico canônico < 20 ('a[0]=3' a ordem decide o
  // array), vazio e folha vazia repetida seguem conflito abaixo.
  if (
    (counts.get(shorterKey) ?? 0) >= 2 &&
    shorter[shorter.length - 1] !== '' &&
    extra !== '' &&
    (!/^\d+$/.test(extra) || objectIndex(extra))
  ) {
    return false;
  }
  return true;
}

// FIX-AUTH-157: os pares eram decodificados com URLSearchParams, que
// substitui percent-encoding UTF-8 inválido pelo caractere de
// substituição — '?note=%FF' e '?note=%FE' viravam o mesmo par
// ('note', '�') e colidiam no hash, mas o qs do Express mantém a
// sequência crua quando decodeURIComponent lança, ou seja, são
// req.query distintos ('%FF' × '%FE'): a segunda mutação com a mesma
// key recebia o replay da primeira em vez de 409 de conflito, sem
// executar. A decodificação segue a do qs: '+' vira espaço,
// decodeURIComponent no restante e, se lançar, o componente cru
// (com '+' já trocado) é o valor — assim '%25FF' e '%FF', que o qs
// lê como o mesmo '%FF', seguem o mesmo payload, e '%FF' ×
// '%EF%BF%BD' (o '�' de verdade) seguem payloads distintos.
function decodeQueryComponent(raw: string): string {
  const plusAsSpace = raw.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(plusAsSpace);
  } catch {
    return plusAsSpace;
  }
}

// FIX-AUTH-159: par com segmento próprio de Object.prototype
// ('toString=x', 'a[__proto__]=x', 'filter[constructor]=x') entrava
// na forma canônica, mas a guarda de protótipo do qs o descarta
// inteiro ('?note=a&toString=x' e '?note=a' são o mesmo req.query)
// — retry reserializado com o par (ou sem ele) diferia no hash e
// recebia 409 de conflito em vez do replay, travando o cliente numa
// mutação já executada (mesma classe da FIX-AUTH-158). O par sai da
// forma canônica, como sai do parse. A guarda do qs olha a raiz e o
// conteúdo dos 5 primeiros grupos de colchetes balanceados: além da
// profundidade o restante vira chave literal ('[toString]') e
// 'prototype' não é próprio de Object.prototype — ambos seguem
// payload distinto, como o qs os lê.
function qsDropsKey(key: string): boolean {
  const own = (segment: string): boolean =>
    Object.prototype.hasOwnProperty.call(Object.prototype, segment);
  const first = key.indexOf('[');
  const parent = first === -1 ? key : key.slice(0, first);
  if (parent.length > 0 && own(parent)) return true;
  let open = first;
  for (let collected = 0; open >= 0 && collected < 5; collected += 1) {
    let level = 1;
    let i = open + 1;
    let close = -1;
    while (i < key.length && close < 0) {
      if (key[i] === '[') level += 1;
      else if (key[i] === ']') {
        level -= 1;
        if (level === 0) close = i;
      }
      i += 1;
    }
    if (close < 0) return false;
    if (own(key.slice(open + 1, close))) return true;
    open = key.indexOf('[', close + 1);
  }
  return false;
}

// FIX-AUTH-158: par de chave vazia ('=x') entrava na forma canônica,
// mas o qs do Express o ignora ('?a=1&=x' e '?a=1' são o mesmo
// req.query) — retry reserializado com o par vazio (ou sem ele)
// diferia no hash e recebia 409 de conflito em vez do replay,
// travando o cliente numa mutação já executada (mesma classe das
// FIX-AUTH-152/154/157). Par de chave vazia sai da forma canônica,
// como sai do parse; '[]=x' e '[a]=x' seguem payload (o qs os lê
// como {'0':'x'} e {a:'x'}) e chave só de espaços também.
// FIX-AUTH-161: índice numérico esparso abaixo do arrayLimit do qs
// (20) é compactado no parse — '?tag[2]=x', '?tag[19]=x' e
// '?tag[0]=x' são o mesmo req.query (['x']), e '?tag[5]=y&tag[2]=x'
// é ['x','y'] como '?tag[0]=x&tag[1]=y' — mas o índice cru entrava
// na forma canônica e o retry reserializado com outra grafia de
// índice recebia 409 de conflito em vez do replay, travando o
// cliente numa mutação já executada (mesma classe das
// FIX-AUTH-158/159/160). O índice vira o posto entre os irmãos
// numéricos do mesmo pai. Só quando todos os irmãos são índices
// canônicos abaixo do limite e nenhum par termina no pai: irmão
// nomeado/vazio ([]) ou índice >= 20 faz o qs ler objeto com a
// chave crua ('2' × '0' distintos), e par no pai interage com a
// ordem — nesses casos a grafia segue payload distinto. Além dos
// 5 grupos de colchetes o restante é chave literal, sem compactar.
function normalizeSparseIndices(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  const parsed = pairs.map(([key]) => keySegments(key));
  if (parsed.some((segments) => segments === null)) return pairs;
  const paths = parsed as string[][];
  const canonicalIndex = (segment: string): number | null => {
    if (!/^(0|[1-9]\d*)$/.test(segment)) return null;
    const value = Number(segment);
    return value < 20 ? value : null;
  };
  const siblings = new Map<string, { values: Set<number>; blocked: boolean }>();
  const entryFor = (parent: string): { values: Set<number>; blocked: boolean } => {
    const entry = siblings.get(parent) ?? { values: new Set<number>(), blocked: false };
    siblings.set(parent, entry);
    return entry;
  };
  for (const segments of paths) {
    for (let depth = 1; depth < segments.length && depth <= 5; depth += 1) {
      const entry = entryFor(JSON.stringify(segments.slice(0, depth)));
      const index = canonicalIndex(segments[depth] as string);
      if (index === null) entry.blocked = true;
      else entry.values.add(index);
    }
    // Par que termina no pai de outro bloqueia a compactação dele.
    if (segments.length <= 5) {
      entryFor(JSON.stringify(segments)).blocked = true;
    }
  }
  return pairs.map(([key, value], i) => {
    const segments = [...(paths[i] as string[])];
    for (let depth = 1; depth < segments.length && depth <= 5; depth += 1) {
      const entry = siblings.get(JSON.stringify((paths[i] as string[]).slice(0, depth)));
      if (!entry || entry.blocked) continue;
      const rank = [...entry.values]
        .sort((a, b) => a - b)
        .indexOf(Number(segments[depth]));
      if (rank >= 0) segments[depth] = String(rank);
    }
    const [root, ...rest] = segments;
    return [`${root}${rest.map((segment) => `[${segment}]`).join('')}`, value];
  });
}

// FIX-AUTH-162: array folha com colchete vazio ('tag[]=x&tag[]=y')
// é o mesmo req.query que o índice explícito ('tag[0]=x&tag[1]=y'),
// mas a grafia '[]' entrava crua na forma canônica e o retry
// reserializado com índice (ou vice-versa) recebia 409 de conflito
// em vez do replay, travando o cliente numa mutação já executada
// (mesma classe das FIX-AUTH-158/159/160/161). O '[]' folha vira o
// índice sequencial entre os irmãos, na ordem dos pares. Só quando
// todos os irmãos do pai são '[]' folha: irmão numérico/nomeado,
// par que termina no pai ou '[]' não-folha ('a[][b]=1&a[][c]=2' o
// qs funde num objeto só, diferente de 'a[0][b]=1&a[1][c]=2')
// interage com a ordem/forma do parse — nesses casos a grafia segue
// payload distinto. Além dos 5 grupos de colchetes o restante é
// chave literal no qs, sem converter.
function normalizeEmptyIndices(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  const parsed = pairs.map(([key]) => keySegments(key));
  if (parsed.some((segments) => segments === null)) return pairs;
  const paths = parsed as string[][];
  interface ParentEntry {
    count: number;
    blocked: boolean;
    // FIX-AUTH-173: ocorrências '[]' do pai em ordem — 'leaf' é
    // folha, 'branch' é '[]' com descendente nomeado (caminho
    // completo guardado para as FIX-AUTH-176/177).
    occurrences: Array<{ kind: 'leaf' | 'branch'; segment: string }>;
  }
  const parents = new Map<string, ParentEntry>();
  const entryFor = (parent: string): ParentEntry => {
    const entry = parents.get(parent) ?? { count: 0, blocked: false, occurrences: [] };
    parents.set(parent, entry);
    return entry;
  };
  for (const segments of paths) {
    for (let depth = 1; depth < segments.length; depth += 1) {
      const entry = entryFor(JSON.stringify(segments.slice(0, depth)));
      const isEmptyLeaf =
        segments[depth] === '' && depth === segments.length - 1 && depth <= 5;
      // FIX-AUTH-173: '[]' com descendente nomeado na ponta das
      // ocorrências do pai ('a[]=1&a[]=2&a[][b]=3' ou
      // 'a[][b]=3&a[]=1&a[]=2') é o mesmo req.query que o índice
      // explícito sequencial ('a[0]=1&a[1]=2&a[2][b]=3', conferido
      // localmente no qs), mas o '[]' não-folha bloqueava a
      // conversão da 162 e a grafia crua diferia no hash — retry
      // reserializado com índice recebia 409 de conflito em vez do
      // replay, travando o cliente numa mutação já executada
      // (resíduo declarado das FIX-AUTH-171/172). Só um único
      // descendente, na primeira ou última ocorrência: dois
      // 'a[][b]' fundem num objeto só no qs, descendente no meio
      // ('a[]=1&a[][b]=3&a[]=2' lê ['1','2',{b:'3'}]) muda a
      // posição e descendente vazio/numérico ('a[][]', 'a[][0]')
      // achata no parse — nesses casos a grafia segue distinta.
      const extra = segments[depth + 1];
      const isEmptyBranch =
        segments[depth] === '' &&
        depth < segments.length - 1 &&
        depth <= 5 &&
        extra !== undefined &&
        extra !== '' &&
        !/^\d+$/.test(extra);
      if (isEmptyLeaf) entry.occurrences.push({ kind: 'leaf', segment: '' });
      else if (isEmptyBranch) {
        entry.occurrences.push({
          kind: 'branch',
          segment: JSON.stringify(segments.slice(depth + 1)),
        });
      }
      else entry.blocked = true;
    }
    // Par que termina no pai de outro bloqueia a conversão dele.
    if (segments.length <= 5) {
      entryFor(JSON.stringify(segments)).blocked = true;
    }
  }
  // FIX-AUTH-175: descendente único no meio das folhas
  // ('a[]=1&a[][b]=3&a[]=2') e dois ou mais descendentes sem folha
  // ('a[][b]=1&a[][c]=2') seguiam grafia distinta (resíduo
  // declarado da 173), mas são o mesmo req.query que o índice
  // explícito no qs (conferido localmente): no primeiro as folhas
  // ocupam os primeiros índices na ordem dos pares e o objeto do
  // descendente é o último elemento (['1','2',{b:'3'}] =
  // 'a[0]=1&a[1]=2&a[2][b]=3'); no segundo os descendentes fundem
  // num objeto só ([{b:'1',c:'2'}] = 'a[0][b]=1&a[0][c]=2').
  // Retry reserializado com índice explícito recebia 409 de
  // conflito em vez do replay, travando o cliente numa mutação já
  // executada. Descendente misturado com folha fora do caso único
  // segue distinto: 'a[]=x&a[][b]=1&a[][c]=2' o qs lê objetos
  // separados (['x',{b:'1'},{c:'2'}]), não o fundido de
  // 'a[0]=x&a[1][b]=1&a[1][c]=2'.
  const computeIndices = (entry: ParentEntry): number[] | null => {
    if (entry.blocked) return null;
    const branches = entry.occurrences.filter((o) => o.kind === 'branch').length;
    const leaves = entry.occurrences.length - branches;
    if (branches === 0 || entry.occurrences[0]?.kind === 'branch' && branches === 1) {
      return entry.occurrences.map((_, index) => index);
    }
    if (branches === 1) {
      let leafIndex = 0;
      return entry.occurrences.map((o) =>
        o.kind === 'branch' ? leaves : leafIndex++,
      );
    }
    if (leaves === 0) return entry.occurrences.map(() => 0);
    // FIX-AUTH-176: dois ou mais descendentes misturados com folha
    // seguiam grafia distinta (resíduo declarado da 175), mas são o
    // mesmo req.query que o índice explícito no qs (conferido
    // localmente): descendente primeiro funde todos no índice 0 e
    // as folhas ocupam os seguintes na ordem dos pares
    // ('a[][b]=1&a[]=x&a[][c]=2' = [{b:'1',c:'2'},'x'] =
    // 'a[0][b]=1&a[1]=x&a[0][c]=2'); folha primeiro põe as folhas
    // nos primeiros índices e cada descendente no seu, na ordem
    // dos pares ('a[]=x&a[][b]=1&a[][c]=2' = ['x',{b:'1'},{c:'2'}]
    // = 'a[0]=x&a[1][b]=1&a[2][c]=2'). Retry reserializado com
    // índice explícito recebia 409 de conflito em vez do replay,
    // travando o cliente numa mutação já executada.
    // FIX-AUTH-177: descendente repetido após folha seguia grafia
    // distinta (resíduo declarado da 176), mas o qs só funde
    // caminho completo idêntico no objeto anterior
    // ('a[]=x&a[][b]=1&a[][b]=2' lê ['x',{b:['1','2']}] =
    // 'a[0]=x&a[1][b]=1&a[1][b]=2', conferido localmente);
    // caminho distinto, mesmo com o mesmo primeiro segmento,
    // ganha objeto próprio ('a[]=x&a[][b]=1&a[][b][d]=2' lê
    // ['x',{b:'1'},{b:{d:'2'}}] =
    // 'a[0]=x&a[1][b]=1&a[2][b][d]=2'). Retry reserializado com
    // índice explícito recebia 409 de conflito em vez do replay,
    // travando o cliente numa mutação já executada. Fundir no
    // índice explícito sequencial segue payload distinto com 409
    // preservado, como a ordem dos valores da repetição.
    if (entry.occurrences[0]?.kind === 'branch') {
      let leafIndex = 1;
      return entry.occurrences.map((o) =>
        o.kind === 'branch' ? 0 : leafIndex++,
      );
    }
    let leafIndex = 0;
    let branchIndex = leaves;
    const branchIndices = new Map<string, number>();
    return entry.occurrences.map((o) => {
      if (o.kind !== 'branch') return leafIndex++;
      const existing = branchIndices.get(o.segment);
      if (existing !== undefined) return existing;
      const index = branchIndex++;
      branchIndices.set(o.segment, index);
      return index;
    });
  };
  // FIX-AUTH-181: o teto era 20 ocorrências e bloqueava a
  // conversão acima dele, mas o qs lê igual ao índice explícito
  // além do arrayLimit quando só há folhas ('a[]=v0&...&a[]=v20'
  // e 'a[0]=v0&...&a[20]=v20' são o mesmo objeto
  // {'0':'v0',...,'20':'v20'}, conferido localmente) e também
  // com descendente enquanto o maior índice atribuído é 20
  // (20 folhas + 'a[][b]=z' = 'a[20][b]=z'). Retry
  // reserializado com índice explícito recebia 409 de conflito
  // em vez do replay, travando o cliente numa mutação já
  // executada. Com descendente e maior índice acima de 20 o qs
  // funde de outro jeito ('a[][b]=z' + 21 folhas lê
  // {'0':[{b:'z'},'v0'],'1':'v1',...}) — aí a grafia segue
  // payload distinto com 409 preservado.
  // FIX-AUTH-182: descendente único com maior índice acima de 20
  // (21+ folhas) seguia grafia distinta (resíduo declarado da
  // 181), mas o qs funde a primeira folha com o descendente num
  // array aninhado no índice 0, conferido localmente:
  // descendente primeiro lê {'0':[{b:'z'},'v0'],'1':'v1',...}
  // (= 'a[0][0][b]=z&a[0][1]=v0&a[1]=v1&...') e folha primeiro,
  // em qualquer posição do descendente, lê
  // {'0':['v0',{b:'z'}],'1':'v1',...}
  // (= 'a[0][0]=v0&a[0][1][b]=z&a[1]=v1&...'). Retry
  // reserializado nessa forma explícita recebia 409 de conflito
  // em vez do replay, travando o cliente numa mutação já
  // executada. O '[]' vira esse caminho aninhado na forma
  // canônica; o índice explícito sequencial da guarda da 181
  // ('a[0][b]=z&a[1]=v0&...', parse distinto) segue payload
  // distinto com 409 preservado, como a ordem das folhas. Só
  // sem '[]' no restante e com o caminho canônico dentro dos 5
  // grupos que o qs lê (profundidade do '[]' + restante <= 4):
  // além da profundidade o restante vira chave literal.
  // FIX-AUTH-183: dois ou mais descendentes com maior índice
  // acima de 20 seguiam grafia distinta (resíduo declarado da
  // 182), mas o qs funde todos no índice 0, conferido
  // localmente: descendentes antes da primeira folha fundem no
  // objeto aninhado dela ('a[][b]=z&a[][c]=w' + 21 folhas lê
  // {'0':[{b:'z',c:'w'},'v0'],...} =
  // 'a[0][0][b]=z&a[0][0][c]=w&a[0][1]=v0&a[1]=v1&...');
  // descendente depois da primeira folha, com caminho distinto
  // do primeiro, funde direto no objeto do índice 0
  // ('a[]=v0&...&a[][b]=z&a[][c]=w' lê
  // {'0':{'0':'v0','1':{b:'z'},c:'w'},...} =
  // 'a[0][0]=v0&a[1]=v1&...&a[0][1][b]=z&a[0][c]=w'; idem
  // 'a[][b]=z&a[]=v0&a[][c]=w&...' com o primeiro em
  // 'a[0][0][b]=z'); caminho completo idêntico ao de um
  // descendente anterior reusa o objeto dele, como na
  // FIX-AUTH-177. Retry reserializado nessas formas explícitas
  // recebia 409 de conflito em vez do replay, travando o
  // cliente numa mutação já executada. O '[]' vira esse caminho
  // na forma canônica; fundir descendente distinto no objeto
  // aninhado do primeiro e a ordem das folhas seguem payload
  // distinto com 409 preservado.
  const replacementsFor = (
    entry: ParentEntry,
    depth: number,
  ): string[][] | null => {
    const indices = computeIndices(entry);
    if (!indices) return null;
    const branches = entry.occurrences.filter((o) => o.kind === 'branch');
    if (branches.length === 0 || Math.max(...indices) <= 20) {
      return indices.map((index) => [String(index)]);
    }
    for (const branch of branches) {
      const rest = JSON.parse(branch.segment) as string[];
      // FIX-AUTH-185: '[]' no restante com maior índice acima de
      // 20 seguia grafia distinta (resíduo declarado da 184),
      // mas o qs funde igual ao descendente sem '[]' interno,
      // conferido localmente: 'a[][b][]=z' + 21 folhas lê
      // {'0':[{b:['z']},'v0'],...} (= 'a[0][0][b][0]=z&
      // a[0][1]=v0&...') e folhas primeiro lê
      // {'0':['v0',{b:['z']}],...} (= 'a[0][0]=v0&...&
      // a[0][1][b][0]=z'); idem dois descendentes com '[]'
      // interno e 'a[][b][c][]'. O '[]' externo vira o caminho
      // aninhado das FIX-AUTH-182/183 e o interno converte pelo
      // pai original (FIX-AUTH-184) — retry reserializado na
      // forma explícita recebia 409 de conflito em vez do
      // replay, travando o cliente numa mutação já executada.
      // Só a profundidade segue bloqueando: além dos 5 grupos
      // que o qs lê o restante vira chave literal.
      if (depth + rest.length > 4) {
        return null;
      }
    }
    const branchFirst = entry.occurrences[0]?.kind === 'branch';
    let leafIndex = 0;
    let seenLeaf = false;
    const branchReplacements = new Map<string, string[]>();
    return entry.occurrences.map((o) => {
      if (o.kind === 'branch') {
        const existing = branchReplacements.get(o.segment);
        if (existing) return existing;
        const replacement =
          branchReplacements.size === 0
            ? branchFirst
              ? ['0', '0']
              : ['0', '1']
            : seenLeaf
              ? ['0']
              : ['0', '0'];
        branchReplacements.set(o.segment, replacement);
        return replacement;
      }
      const index = leafIndex;
      leafIndex += 1;
      seenLeaf = true;
      if (index === 0) return branchFirst ? ['0', '1'] : ['0', '0'];
      return [String(index)];
    });
  };
  // FIX-AUTH-184: descendente com '[]' no restante
  // ('a[][b][]=1&a[][b][]=2', mesmo [{b:['1','2']}] que
  // 'a[0][b][0]=1&a[0][b][1]=2' no qs, conferido localmente;
  // idem 'a[][b][c][]' e misturado com folha/irmão nomeado)
  // seguia grafia distinta (resíduo declarado da 183): só o
  // primeiro '[]' do caminho convertia e o interno entrava cru
  // na forma canônica — retry reserializado com índice
  // explícito recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Todos os
  // '[]' do caminho convertem, cada um pelo pai original; se
  // um não converte ('a[][]' achata no qs, irmão numérico do
  // interno), os seguintes também não, sem canonizar o que o parser lê
  // de outro jeito. Ordem dos valores segue payload distinto.
  return pairs.map(([key, value], i) => {
    const original = paths[i] as string[];
    const segments = [...original];
    let offset = 0;
    for (let depth = 1; depth < original.length && depth <= 5; depth += 1) {
      if (original[depth] !== '') continue;
      const entry = parents.get(JSON.stringify(original.slice(0, depth)));
      const replacements = entry ? replacementsFor(entry, depth) : null;
      if (!entry || !replacements) break;
      const replacement = replacements[entry.count] as string[];
      segments.splice(depth + offset, 1, ...replacement);
      offset += replacement.length - 1;
      entry.count += 1;
    }
    const [root, ...rest] = segments;
    return [`${root}${rest.map((segment) => `[${segment}]`).join('')}`, value];
  });
}

// FIX-AUTH-163: chave folha nomeada repetida ('tag=x&tag=y') é o
// mesmo req.query que o array explícito ('tag[0]=x&tag[1]=y' ou
// 'tag[]=x&tag[]=y', ['x','y'] no qs), mas a grafia repetida entrava
// crua na forma canônica e o retry reserializado com índice (ou
// vice-versa) recebia 409 de conflito em vez do replay, travando o
// cliente numa mutação já executada (mesma classe das
// FIX-AUTH-158/159/160/161/162). A repetição vira o índice
// sequencial entre as ocorrências, na ordem dos pares. Só folha
// nomeada (raiz ou último segmento não-numérico/não-vazio:
// 'tag[0]=x&tag[0]=y' o qs lê [['x','y']], distinto), sem par filho
// da chave ('tag=x&tag=y&tag[]=z' interage com a ordem) e com até
// 4 grupos de colchetes (o índice acrescentado é o 5º que o qs
// lê, FIX-AUTH-180); fora disso a grafia segue payload distinto.
function normalizeRepeatedLeafKeys(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  const parsed = pairs.map(([key]) => keySegments(key));
  if (parsed.some((segments) => segments === null)) return pairs;
  const paths = parsed as string[][];
  const counts = new Map<string, number>();
  for (const [key] of pairs) counts.set(key, (counts.get(key) ?? 0) + 1);
  const convertible = (key: string, segments: string[]): boolean => {
    // FIX-AUTH-180: o teto era 6 segmentos (raiz + 5 grupos) e o
    // índice acrescentado virava o 6º grupo — mas além dos 5
    // grupos que o qs lê o restante é chave literal, então
    // 'a[b][c][d][e][f]=1&a[b][c][d][e][f]=2' ({f:['1','2']})
    // canonizava igual ao índice explícito
    // 'a[b][c][d][e][f][0]=1&a[b][c][d][e][f][1]=2'
    // ({f:{'[0]':'1','[1]':'2'}}, conferido localmente no qs):
    // mutação distinta com a mesma key recebia o replay da
    // primeira em vez de 409 de conflito, sem executar. Só
    // converte com até 4 grupos (o índice é o 5º); na borda a
    // grafia repetida segue na forma canônica e o irmão nomeado
    // reordenado continua ordenando sem conflito.
    if ((counts.get(key) ?? 0) < 2 || segments.length > 5) return false;
    const leaf = segments[segments.length - 1] as string;
    if (leaf === '' || /^\d+$/.test(leaf)) return false;
    return !paths.some(
      (other) =>
        other.length > segments.length &&
        segments.every((segment, i) => other[i] === segment),
    );
  };
  const seen = new Map<string, number>();
  return pairs.map(([key, value], i) => {
    const segments = paths[i] as string[];
    if (!convertible(key, segments)) return [key, value];
    const index = seen.get(key) ?? 0;
    seen.set(key, index + 1);
    return [`${key}[${index}]`, value];
  });
}

// FIX-AUTH-164: folha nomeada misturada com colchete vazio
// ('tag=x&tag[]=y', 'tag[]=x&tag=y', 'tag=x&tag=y&tag[]=z') é o
// mesmo req.query que o array explícito ('tag[0]=x&tag[1]=y', ['x','y']
// no qs), mas as grafias entravam cruas na forma canônica — retry
// reserializado com índice (ou vice-versa) recebia 409 de conflito em
// vez do replay, travando o cliente numa mutação já executada (mesma
// classe das FIX-AUTH-158/159/160/161/162/163; resíduo declarado da
// 163). Folha e '[]' viram o índice sequencial entre si, na ordem dos
// pares. Só sem outro filho do pai, sem par ancestral e dentro dos 5
// grupos de colchetes que o qs lê: filho numérico/nomeado ou ancestral
// interage com a forma do parse ('a=x&a[b]=y&a[b][]=z' o qs lê
// objeto misto) — nesses casos a grafia segue payload distinto.
function normalizeMixedLeafAndEmptyIndices(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  const parsed = pairs.map(([key]) => keySegments(key));
  if (parsed.some((segments) => segments === null)) return pairs;
  const paths = parsed as string[][];
  const parents = new Map<string, { segments: string[]; leaf: boolean; empty: boolean }>();
  const entryFor = (segments: string[]) => {
    const id = JSON.stringify(segments);
    const entry = parents.get(id) ?? { segments, leaf: false, empty: false };
    parents.set(id, entry);
    return entry;
  };
  for (const segments of paths) {
    const leaf = segments[segments.length - 1] as string;
    if (leaf !== '' && !/^\d+$/.test(leaf) && segments.length <= 5) {
      entryFor(segments).leaf = true;
    }
    if (leaf === '' && segments.length >= 2 && segments.length <= 6) {
      entryFor(segments.slice(0, -1)).empty = true;
    }
  }
  const convertible = new Set<string>();
  for (const [id, entry] of parents) {
    if (!entry.leaf || !entry.empty) continue;
    const parent = entry.segments;
    const blocked = paths.some((other) => {
      const isLeaf =
        other.length === parent.length && parent.every((s, i) => other[i] === s);
      const isEmpty =
        other.length === parent.length + 1 &&
        other[other.length - 1] === '' &&
        parent.every((s, i) => other[i] === s);
      if (isLeaf || isEmpty) return false;
      // Ancestral do pai ou descendente dele interage com o parse.
      const shared = Math.min(other.length, parent.length);
      return parent.slice(0, shared).every((s, i) => other[i] === s) &&
        (other.length < parent.length || other.length > parent.length);
    });
    if (!blocked) convertible.add(id);
  }
  if (convertible.size === 0) return pairs;
  const seen = new Map<string, number>();
  return pairs.map(([key, value], i) => {
    const segments = paths[i] as string[];
    const leaf = segments[segments.length - 1] as string;
    const parent = leaf === '' ? segments.slice(0, -1) : segments;
    const id = JSON.stringify(parent);
    if (!convertible.has(id)) return [key, value];
    const index = seen.get(id) ?? 0;
    seen.set(id, index + 1);
    const [root, ...rest] = parent;
    return [`${root}${rest.map((s) => `[${s}]`).join('')}[${index}]`, value];
  });
}

// FIX-AUTH-165: chave com colchete inicial ('[tag]=x', '[filter][tag]=x')
// é o mesmo req.query que a raiz sem colchetes ('tag=x',
// 'filter[tag]=x' no qs, conferido localmente), mas a grafia entrava
// crua na forma canônica — e keySegments a lia como malformada,
// bloqueando também as demais normalizações dos outros pares — então
// retry reserializado com a outra grafia recebia 409 de conflito em
// vez do replay, travando o cliente numa mutação já executada (mesma
// classe das FIX-AUTH-158/159/160/161/162/163/164). O colchete inicial
// sai da forma canônica. Só chave bem-formada com raiz não-vazia e até
// 5 grupos de colchetes no total: o grupo inicial consome um dos 5 que
// o qs lê, e com 6 o restante vira chave literal ('[a][b][c][d][e][f]'
// o qs lê {a:{b:{c:{d:{e:{'[f]':...}}}}}}), distinto de
// 'a[b][c][d][e][f]' — fora disso a grafia segue payload distinto.
// Raiz vazia ('[]=x', '[0]=x') também segue distinta: é índice na raiz,
// não nome.
function normalizeLeadingBracketRoot(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  return pairs.map(([key, value]) => {
    // FIX-AUTH-199: folha '[0]=x' misturada com par '[]' não
    // perde o colchete — com descendente além da profundidade
    // ela lê [{a:...},'x'], ordem oposta à folha explícita
    // '0=x' (['x',{a:...}]); apagar fundiria payloads que o qs
    // lê diferentes e a segunda mutação receberia o replay da
    // primeira em vez de 409. Sem par '[]', '[0]=x' e '0=x'
    // seguem o mesmo payload.
    if (
      /^\[(0|[1-9]\d*)\]$/.test(key) &&
      pairs.some(([other]) => other !== key && other.startsWith('[]'))
    ) {
      return [key, value];
    }
    // FIX-AUTH-179: o último grupo pode estar sem fechar
    // ('[a][b' lê {a:{'[b'}} no qs, como 'a[b').
    const match = /^\[([^\[\]]+)\]((?:\[[^\[\]]*\])*(?:\[[^\[\]]*)?)$/.exec(key);
    if (match) {
      const groups = 1 + ((match[2] as string).match(/\[/g)?.length ?? 0);
      if (groups <= 5) return [`${match[1]}${match[2]}`, value];
    }
    // FIX-AUTH-186: colchete inicial com 6+ grupos
    // ('[a][b][c][d][e][f]=1', '[a][b][c][d][e][f][g]=1')
    // seguia grafia distinta (resíduo declarado da FIX-AUTH-165),
    // mas o grupo inicial consome um dos 5 que o qs lê e o
    // restante vira chave literal sob o 5º grupo — o mesmo
    // req.query que o segmento balanceado com o restante cru
    // ('a[b][c][d][e][[f]]=1' lê {e:{'[f]':'1'}} e
    // 'a[b][c][d][e][[f][g]]=1' lê {e:{'[f][g]':'1'}},
    // conferido localmente no qs; idem '[]'/'[0]' no restante,
    // texto após ele ('[f]x', '[f]x[g]') e restante aninhado
    // ('[[f]]')). Retry reserializado na forma balanceada
    // recebia 409 de conflito em vez do replay, travando o
    // cliente numa mutação já executada. O restante balanceado
    // vira o conteúdo do 5º grupo na forma canônica; restante
    // com ']' sobrando segue grafia distinta, sem canonizar o
    // que o parser lê de outro jeito, como '[f]' × 'f' segue
    // payload distinto.
    // FIX-AUTH-187: restante sem nenhum ']' ('[a][b][c][d][e][f',
    // '[a][b][c][d][e][[f', '[a][b][c][d][e][0') seguia grafia
    // distinta (resíduo declarado da FIX-AUTH-186), mas é o
    // mesmo req.query que o segmento literal sem fechar sob o
    // 5º grupo ('a[b][c][d][e][f' lê {e:{'[f':'1'}},
    // conferido localmente no qs; idem irmão reordenado e
    // repetição) — retry reserializado nessa forma recebia 409
    // de conflito em vez do replay, travando o cliente numa
    // mutação já executada. Só o colchete da raiz sai da forma
    // canônica. Restante com ']' e sem fechar no fim
    // ('[f][g') segue distinto: sem o colchete da raiz ele
    // leria {f:{'[g'}}, outro payload.
    const rootMatch = /^\[([^\[\]]+)\]/.exec(key);
    if (!rootMatch) return [key, value];
    let pos = rootMatch[0].length;
    for (let group = 0; group < 4; group += 1) {
      if (key[pos] !== '[') return [key, value];
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) return [key, value];
      pos = close + 1;
    }
    const remainder = key.slice(pos);
    if (!remainder.startsWith('[')) return [key, value];
    if (!remainder.includes(']')) {
      return [`${rootMatch[1]}${key.slice(rootMatch[0].length)}`, value];
    }
    let level = 0;
    for (const char of remainder) {
      if (char === '[') level += 1;
      else if (char === ']') level -= 1;
      if (level < 0) return [key, value];
    }
    if (level !== 0) return [key, value];
    return [`${rootMatch[1]}${key.slice(rootMatch[0].length, pos)}[${remainder}]`, value];
  });
}

// FIX-AUTH-166: colchete vazio folha na raiz ('[]=x&[]=y') é o
// mesmo req.query que o índice explícito na raiz ('0=x&1=y' ou
// '[0]=x&[1]=y', {'0':'x','1':'y'} no qs, conferido localmente),
// mas a grafia entrava crua na forma canônica — e keySegments a lia
// como malformada, bloqueando também as demais normalizações dos
// outros pares — então retry reserializado com a outra grafia
// recebia 409 de conflito em vez do replay, travando o cliente numa
// mutação já executada (mesma classe das
// FIX-AUTH-158/159/160/161/162/163/164/165; resíduo declarado da
// 165). O '[]' folha na raiz vira o índice sequencial entre si, na
// ordem dos pares. Só sem raiz numérica canônica em outro par
// ('[]=x&0=y' o qs lê {'0':['y','x']}, ordem própria) e sem '[]'
// não-folha ('[][a]=1' funde no mesmo '0'); nesses casos a grafia
// segue payload distinto. Raiz '00' não interage (chave própria no
// qs) e não bloqueia.
function normalizeRootEmptyIndices(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  // FIX-AUTH-188: '[]' na raiz com descendente nomeado
  // ('[][a]=1&[][b]=2') seguia grafia distinta (resíduo declarado
  // da 166), mas é o mesmo req.query que o índice explícito
  // ('0[a]=1&0[b]=2', {0:{a:'1',b:'2'}}, conferido localmente no
  // qs; idem misturado com '[]' folha, '[]=x&[][a]=1' =
  // '0=x&0[a]=1', e filho balanceado/sem fechar/não-canônico
  // ('[][[a]]', '[][a', '[][020]')) — e keySegments a lia como
  // malformada, bloqueando também as demais normalizações dos
  // outros pares, então o retry reserializado recebia 409 de
  // conflito em vez do replay, travando o cliente numa mutação já
  // executada. O '[]' com descendente vira o índice 0 explícito e
  // o '[]' folha segue o sequencial da 166. Só com até 5 grupos
  // no total (o '[]' consome um dos que o qs lê; com 6 o restante
  // vira chave literal, distinto de '0[a][b][c][d][e]') e filho
  // não-vazio/não-numérico-canônico: '[][]' e '[][0]' achatam na
  // raiz no qs ({0:'1'}, distinto de '0[0]') e seguem grafia
  // distinta, bloqueando o sequencial da folha como antes.
  const isRootBranch = (key: string): boolean => {
    if (!key.startsWith('[][')) return false;
    const rest = key.slice(2);
    if (rest.startsWith('[]') || /^\[(0|[1-9]\d*)\]/.test(rest)) return false;
    let pos = 0;
    let groups = 0;
    while (pos < key.length) {
      if (key[pos] !== '[') return false;
      groups += 1;
      if (groups > 5) return false;
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) break;
      pos = close + 1;
    }
    return true;
  };
  // FIX-AUTH-189: filho numérico canônico do '[]' na raiz
  // ('[][2][a]=1&[][3]=3') seguia grafia distinta (resíduo
  // declarado da 188), mas o qs achata o '[]' e lê o mesmo
  // req.query que o índice explícito ('2[a]=1&3=3', conferido
  // localmente no qs; idem filho balanceado/sem fechar e '[]'
  // interno, '[][2][]' = '2[]') — retry reserializado recebia
  // 409 de conflito em vez do replay, travando o cliente numa
  // mutação já executada. O '[][N]' vira 'N' na forma canônica.
  // Só até 5 grupos no total (com 6 o restante vira chave
  // literal, distinto de 'N[a][b][c][d]') e sem mistura que muda
  // a ordem do parse: '[]' folha ('[]=x&[][0]=1' lê
  // {0:['x','1']}, mas '[]=x&0=1' lê {0:['1','x']}), descendente
  // nomeado ('[][a]=1&[][0]=2' × '0[a]=1&0=2'), outro '[]' na
  // raiz ('[][]') ou raiz explícita igual a N ('[][0]=1&0=2' lê
  // {0:['2','1']}, mas '0=1&0=2' lê {0:['1','2']}) — nesses
  // casos a grafia segue payload distinto, sem colidir hash de
  // payloads que o qs lê diferentes. Filho vazio ('[][]', que
  // achata sequencial como o '[]' folha) segue distinto.
  const numericChild = (key: string): string | null => {
    const match = /^\[\]\[(0|[1-9]\d*)\]/.exec(key);
    if (!match) return null;
    let pos = 0;
    let groups = 0;
    while (pos < key.length) {
      if (key[pos] !== '[') return null;
      groups += 1;
      if (groups > 5) return null;
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) break;
      pos = close + 1;
    }
    return match[1] as string;
  };
  // FIX-AUTH-190: filho vazio do '[]' na raiz ('[][]=1&[][]=2',
  // idem '[][][]' até 5 grupos) seguia grafia distinta (resíduo
  // declarado das FIX-AUTH-188/189), mas o qs achata os colchetes
  // vazios e lê o mesmo req.query que o índice explícito
  // sequencial ('0=1&1=2', conferido localmente no qs; idem
  // misturado com filho numérico, '[][]=1&[][2]=2' = '0=1&2=2')
  // — retry reserializado recebia 409 de conflito em vez do
  // replay, travando o cliente numa mutação já executada. O
  // '[][]' folha vira o índice sequencial entre si. Só sem
  // mistura que muda a ordem do parse: '[]' folha ('[][]=1&[]=2'
  // lê {0:['1','2']}, mas '[]=1&[]=2' lê {'0':'1','1':'2'}),
  // descendente nomeado ('[][a]=2&[][]=1' lê {0:[{a:'2'},'1']},
  // mas '0[a]=2&0=1' lê {0:['1',{a:'2'}]}), raiz numérica
  // explícita ('[][]=1&0=2' lê {0:['2','1']}, mas '0=1&0=2' lê
  // {0:['1','2']}) ou outro '[]' na raiz ('[][][a]') — nesses
  // casos a grafia segue payload distinto, sem colidir hash de
  // payloads que o qs lê diferentes. Além de 5 grupos o restante
  // vira chave literal ('[][][][][][]' lê {0:{'[]':...}}) e
  // segue distinto.
  const isRootEmptyLeaf = (key: string): boolean => /^(\[\]){2,5}$/.test(key);
  // FIX-AUTH-191: filho vazio com descendente nomeado
  // ('[][][a]=1&[][][b]=2') seguia grafia distinta (resíduo
  // declarado da FIX-AUTH-190), mas o qs achata os colchetes
  // vazios e lê o mesmo req.query que o índice 0 explícito
  // ('0[a]=1&0[b]=2', {0:{a:'1',b:'2'}}, conferido localmente
  // no qs; idem '[][][a][b]', filho balanceado/sem fechar/
  // não-canônico e misturado com descendente nomeado
  // ('[][][a]=1&[][b]=2')) — retry reserializado recebia 409 de
  // conflito em vez do replay, travando o cliente numa mutação
  // já executada. O '[][]' vira o índice 0 explícito. Só até 5
  // grupos no total (com 6 o restante vira chave literal,
  // distinto de '0[a][b][c][d]') e neto não-vazio/não-numérico-
  // canônico: '[][][2]' achata para a raiz ('2', distinto de
  // '0[2]') e segue grafia distinta, bloqueando as demais
  // conversões da raiz como antes. Misturado com '[]' folha,
  // filho vazio folha ou filho numérico, só este converte e os
  // demais seguem crus (bloqueios abaixo), sem colidir hash de
  // payloads que o qs lê diferentes ('[][][a]=1&[][]=2' lê
  // {0:[{a:'1'},'2']}, mas '0[a]=1&0=2' lê {0:['2',{a:'1'}]}).
  // FIX-AUTH-193: três ou quatro colchetes vazios com
  // descendente nomeado ('[][][][a]=1&[][][][][b]=2') seguiam
  // grafia distinta (resíduo da FIX-AUTH-191, que só cobria
  // dois), mas o qs achata os colchetes vazios e lê o mesmo
  // req.query que o índice 0 explícito ('0[a]=1&0[b]=2',
  // {0:{a:'1',b:'2'}}, conferido localmente no qs; idem
  // misturado com descendente nomeado de um/dois vazios, filho
  // balanceado/sem fechar/não-canônico dentro do teto) — retry
  // reserializado recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Os colchetes
  // vazios viram o índice 0 explícito. Só até 5 grupos no total
  // (cinco vazios + nomeado lê {0:{'[a]':'1'}}, distinto de
  // '0[a]') e descendente não-vazio/não-numérico-canônico:
  // '[][][][2]' achata para a raiz ('2', distinto de '0[2]') e
  // segue grafia distinta. Misturado com folha vazia, só este
  // converte e a folha segue crua (bloqueios abaixo), sem
  // colidir hash de payloads que o qs lê diferentes
  // ('[][][][a]=1&[][][]=2' lê {0:[{a:'1'},'2']}, mas
  // '0[a]=1&0=2' lê {0:['2',{a:'1'}]}).
  const rootEmptyBranchPrefixLength = (key: string): number | null => {
    const prefix = /^(\[\]){2,4}(?=\[)/.exec(key);
    if (!prefix) return null;
    const rest = key.slice(prefix[0].length);
    if (rest.startsWith('[]') || /^\[(0|[1-9]\d*)\]/.test(rest)) return null;
    let pos = 0;
    let groups = 0;
    while (pos < key.length) {
      if (key[pos] !== '[') return null;
      groups += 1;
      if (groups > 5) return null;
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) break;
      pos = close + 1;
    }
    return prefix[0].length;
  };
  const isRootEmptyBranch = (key: string): boolean =>
    rootEmptyBranchPrefixLength(key) !== null;
  // FIX-AUTH-192: neto numérico canônico do filho vazio
  // ('[][][2]=1&[][][3][a]=2') seguia grafia distinta (resíduo
  // declarado da FIX-AUTH-191), mas o qs achata os colchetes
  // vazios e lê o mesmo req.query que a raiz explícita
  // ('2=1&3[a]=2', conferido localmente no qs; idem '[][][2][]',
  // neto balanceado/sem fechar) — retry reserializado recebia
  // 409 de conflito em vez do replay, travando o cliente numa
  // mutação já executada. O '[][][N]' vira 'N' na forma
  // canônica. Só até 5 grupos no total (com 6 o restante vira
  // chave literal, distinto de 'N[a][b][c]') e sem mistura que
  // muda a ordem do parse: '[]' folha ('[]=x&[][][0]=1' lê
  // {0:['x','1']}, mas '[]=x&0=1' lê {0:['1','x']}),
  // descendente nomeado ('[][a]=1&[][][0]=2' × '0[a]=1&0=2'),
  // filho vazio folha/nomeado, filho numérico ('[][2]=2&
  // [][][2]=1' × '[][2]=2&2=1') ou raiz explícita igual a N
  // ('[][][2]=1&2=2' lê {2:['2','1']}, mas '2=1&2=2' lê
  // {2:['1','2']}) — nesses casos a grafia segue payload
  // distinto, sem colidir hash de payloads que o qs lê
  // diferentes.
  // FIX-AUTH-194: três ou quatro colchetes vazios com
  // descendente numérico canônico ('[][][][2]=1&
  // [][][][][3]=3') seguiam grafia distinta (resíduo da
  // FIX-AUTH-193; a 192 só cobria dois vazios), mas o qs
  // achata os colchetes vazios e lê o mesmo req.query que a
  // raiz explícita ('2=1&3=3', conferido localmente no qs;
  // idem '[][][][2][a]', '[][][][2][]', neto balanceado/sem
  // fechar dentro do teto e misturado com neto numérico de
  // dois vazios) — retry reserializado recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. Os colchetes vazios viram a raiz
  // explícita. Só até 5 grupos no total (cinco vazios +
  // numérico lê {0:{'[2]':'1'}}, distinto de '2'; quatro
  // vazios + numérico + nomeado idem) e sem as misturas que
  // mudam a ordem do parse já bloqueadas abaixo ('[]' folha,
  // descendente nomeado, folha vazia, filho numérico ou raiz
  // explícita igual a N), sem colidir hash de payloads que o
  // qs lê diferentes.
  const emptyNumericChild = (key: string): string | null => {
    const match = /^(\[\]){2,4}\[(0|[1-9]\d*)\]/.exec(key);
    if (!match) return null;
    let pos = 0;
    let groups = 0;
    while (pos < key.length) {
      if (key[pos] !== '[') return null;
      groups += 1;
      if (groups > 5) return null;
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) break;
      pos = close + 1;
    }
    return match[2] as string;
  };
  // FIX-AUTH-195: cinco colchetes vazios com restante além da
  // profundidade ('[][][][][][a]=1&[][][][][][b]=2',
  // '[][][][][][]=1') seguiam grafia distinta (resíduo das
  // FIX-AUTH-193/194, que paravam nos 5 grupos que o qs lê),
  // mas os vazios consomem os 5 grupos e o restante vira chave
  // literal sob o índice 0 — o mesmo req.query que a forma
  // balanceada explícita ('0[[a]]=1&0[[b]]=2', {0:{'[a]':'1',
  // '[b]':'2'}}; '0[[]]=1', {0:{'[]':'1'}}, conferido
  // localmente no qs; idem restante '[a][b]', '[]'/'[2]',
  // texto após ele e misturado com descendente nomeado de um
  // vazio). Retry reserializado na forma explícita recebia 409
  // de conflito em vez do replay, travando o cliente numa
  // mutação já executada. O restante balanceado vira o
  // conteúdo do grupo sob o 0 na forma canônica; restante sem
  // nenhum ']' ('[][][][][][a', mesmo {0:{'[a':'1'}} que
  // '0[a') vira '0' + restante, como na FIX-AUTH-187.
  // Restante com fechamento parcial ('[a][b') ou ']' sobrando
  // ('[a]]') segue grafia distinta, sem canonizar o que o
  // parser lê de outro jeito, como '[a]' × 'a' segue payload
  // distinto.
  const deepEmptyRemainder = (key: string): string | null => {
    if (!key.startsWith('[][][][][]')) return null;
    const remainder = key.slice(10);
    if (!remainder.startsWith('[')) return null;
    if (!remainder.includes(']')) return `0${remainder}`;
    let level = 0;
    for (const char of remainder) {
      if (char === '[') level += 1;
      else if (char === ']') level -= 1;
      if (level < 0) return null;
    }
    if (level !== 0) return null;
    return `0[${remainder}]`;
  };
  // FIX-AUTH-196: um a quatro colchetes vazios com descendente
  // além da profundidade ('[][a][b][c][d][e]=1',
  // '[][][a][b][c][d]=1', '[][2][a][b][c][d]=1',
  // '[][][][][2][a]=1') seguiam grafia distinta (resíduo das
  // FIX-AUTH-188/191/193, que paravam nos 5 grupos que o qs
  // lê), mas os vazios consomem grupos da profundidade e o
  // restante vira chave literal sob o último grupo lido — o
  // mesmo req.query que a forma balanceada explícita
  // ('0[a][b][c][d][[e]]=1', {0:{a:{b:{c:{d:{'[e]':'1'}}}}}};
  // '2[a][b][c][[d]]=1', conferido localmente no qs; idem
  // restante '[e][f]'/'[]'/'[2]', texto após ele, descendente
  // não-canônico '[020]' e misturado com descendente nomeado
  // de um vazio). Retry reserializado na forma explícita
  // recebia 409 de conflito em vez do replay, travando o
  // cliente numa mutação já executada. O restante balanceado
  // vira o conteúdo do grupo seguinte na forma canônica;
  // restante sem nenhum ']' ('[][a][b][c][d][e', mesmo
  // {0:{a:{b:{c:{d:{'[e':'1'}}}}}} que '0[a][b][c][d][e')
  // segue cru após o prefixo explícito, como na FIX-AUTH-195.
  // Restante com fechamento parcial ('[e][f') ou ']' sobrando
  // ('[e]]') segue grafia distinta, sem canonizar o que o
  // parser lê de outro jeito. Misturado com '[]' folha, folha
  // vazia ou filho numérico na mesma raiz, só os demais seguem
  // crus e este não converte (bloqueio abaixo), sem colidir
  // hash de payloads que o qs lê em ordens distintas.
  // FIX-AUTH-197: a mistura com raiz distinta seguia grafia
  // distinta (resíduo declarado da FIX-AUTH-196), mas raízes
  // distintas não interagem no parse, conferido localmente no
  // qs: descendente nomeado além da profundidade com filho
  // numérico ('[][a][b][c][d][e]=1&[][2]=x&[][][3]=y' =
  // '0[a][b][c][d][[e]]=1&2=x&3=y') e descendente numérico com
  // folhas sequenciais abaixo da raiz dele
  // ('[][2][a][b][c][d]=1&[]=x&[]=y', idem folha vazia, =
  // '2[a][b][c][[d]]=1&0=x&1=y') são o mesmo req.query que a
  // forma explícita — retry reserializado recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. Todos convertem juntos. Mesma raiz
  // segue distinta: filho numérico igual à raiz
  // ('[][a][b][c][d][e]=1&[][0]=x' lê {0:[{a:...},'x']}, mas
  // '0[a][b][c][d][[e]]=1&0=x' lê {0:['x',{a:...}]}), '[]'
  // folha alcançando a raiz numérica (três folhas com raiz 2
  // idem) e '[]' folha com raiz 0 seguem com 409 preservado.
  const deepEmptyBranchRemainder = (key: string): string | null => {
    if (key.startsWith('[][][][][]')) return null;
    const prefix = /^(\[\]){1,4}(?=\[)/.exec(key);
    if (!prefix) return null;
    const empties = prefix[0].length / 2;
    const rest = key.slice(prefix[0].length);
    const numeric = /^\[(0|[1-9]\d*)\]/.exec(rest);
    const root = numeric ? (numeric[1] as string) : '0';
    const pathStart = prefix[0].length + (numeric ? numeric[0].length : 0);
    const readGroups = numeric ? 4 - empties : 5 - empties;
    let pos = pathStart;
    for (let group = 0; group < readGroups; group += 1) {
      if (key[pos] !== '[') return null;
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      if (close < 0) return null;
      pos = close + 1;
    }
    const remainder = key.slice(pos);
    if (!remainder.startsWith('[')) return null;
    const explicit = `${root}${key.slice(pathStart, pos)}`;
    if (!remainder.includes(']')) return `${explicit}${remainder}`;
    let level = 0;
    for (const char of remainder) {
      if (char === '[') level += 1;
      else if (char === ']') level -= 1;
      if (level < 0) return null;
    }
    if (level !== 0) return null;
    return `${explicit}[${remainder}]`;
  };
  // FIX-AUTH-197: raiz do descendente além da profundidade —
  // o descendente numérico, ou 0 no nomeado. Mistura só bloqueia
  // na mesma raiz (ver comentário acima); folha sequencial
  // ('[]' ou vazia) ocupa os índices 0..count-1.
  const deepBranchRoot = (key: string): string | null =>
    deepEmptyBranchRemainder(key) === null
      ? null
      : (/^(\[\]){1,4}\[(0|[1-9]\d*)\]/.exec(key)?.[2] ?? '0');
  const sequentialLeaves = pairs.filter(
    ([key]) => key === '[]' || isRootEmptyLeaf(key),
  ).length;
  // FIX-AUTH-198: mistura além da profundidade na MESMA raiz
  // seguia grafia distinta (resíduo declarado da FIX-AUTH-197),
  // mas o qs funde descendente e folha da raiz num array só e
  // a forma aninhada explícita lê igual, conferido localmente:
  // '[][a][b][c][d][e]=1&[]=x&[]=y' lê
  // {0:[{a:{b:{c:{d:{'[e]':'1'}}}}},'x'],1:'y'} =
  // '0[0][a][b][c][d][e]=1&0[1]=x&1=y' (o grupo aninhado
  // consome um dos 5 que o qs lê e o restante segue literal);
  // idem folha primeiro ('[]=x&[][][a][b][c][d]=1' =
  // '0[0]=x&0[1][a][b][c][[d]]=1'), raiz numérica alcançada
  // pelas folhas ('[][2][a][b][c][d]=1&[]=x&[]=y&[]=z' =
  // '2[0][a][b][c][[d]]=1&0=x&1=y&2[1]=z'), folha numérica da
  // raiz ('[][][][][][a]=1&[][0]=x' = '0[0][[a]]=1&0[1]=x')
  // e folha de neto numérico idem. Retry reserializado na
  // forma aninhada recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Só com uma
  // única folha colidindo na raiz, fora do meio dos
  // descendentes dela: folha entre descendentes
  // ('[][a]...[e]=1&[]=x&[][f]...[j]=2' lê objeto, não o
  // array fundido), segunda folha colidindo, descendente
  // numérico da raiz ('[][0][a]=x' funde no objeto),
  // descendente nomeado da raiz e raiz explícita seguem
  // payload distinto com 409 preservado, sem colidir hash de
  // payloads que o qs lê em ordens/formas distintas.
  const deepRootOf = (key: string): string | null =>
    deepBranchRoot(key) ?? (deepEmptyRemainder(key) !== null ? '0' : null);
  const deepNestedForm = (key: string, nestedIndex: number): string => {
    if (deepEmptyRemainder(key) !== null) {
      const remainder = key.slice(10);
      return remainder.includes(']')
        ? `0[${nestedIndex}][${remainder}]`
        : `0[${nestedIndex}]${remainder}`;
    }
    const prefix = /^(\[\]){1,4}(?=\[)/.exec(key) as RegExpExecArray;
    const empties = prefix[0].length / 2;
    const rest = key.slice(prefix[0].length);
    const numeric = /^\[(0|[1-9]\d*)\]/.exec(rest);
    const root = numeric ? (numeric[1] as string) : '0';
    const pathStart = prefix[0].length + (numeric ? numeric[0].length : 0);
    const readGroups = numeric ? 4 - empties : 5 - empties;
    let pos = pathStart;
    for (let group = 0; group < readGroups; group += 1) {
      let level = 1;
      let i = pos + 1;
      let close = -1;
      while (i < key.length && close < 0) {
        if (key[i] === '[') level += 1;
        else if (key[i] === ']') {
          level -= 1;
          if (level === 0) close = i;
        }
        i += 1;
      }
      pos = close + 1;
    }
    const remainder = key.slice(pos);
    const nested = `${root}[${nestedIndex}]${key.slice(pathStart, pos)}`;
    // Um vazio nomeado: o restante já cai além da profundidade
    // no aninhado e segue cru; nos demais, restante fechado
    // precisa do grupo balanceado para seguir chave literal.
    return remainder.includes(']') && (numeric !== null || empties > 1)
      ? `${nested}[${remainder}]`
      : `${nested}${remainder}`;
  };
  interface SameRootPlan {
    deepIndex: number;
    candidateIndex: number;
    candidatePair: number;
  }
  const sameRootPlans = new Map<string, SameRootPlan>();
  {
    const deepPairsByRoot = new Map<string, number[]>();
    pairs.forEach(([key], i) => {
      const root = deepRootOf(key);
      if (root === null) return;
      const list = deepPairsByRoot.get(root) ?? [];
      list.push(i);
      deepPairsByRoot.set(root, list);
    });
    let seqIndex = -1;
    const sequentialIndexOf = pairs.map(([key]) =>
      key === '[]' || isRootEmptyLeaf(key) ? (seqIndex += 1) : -1,
    );
    for (const [root, deepPairs] of deepPairsByRoot) {
      const candidates = pairs
        .map(([key], i) => {
          if (sequentialIndexOf[i] === Number(root)) return i;
          if (/^\[\]\[(0|[1-9]\d*)\]$/.exec(key)?.[1] === root) return i;
          if (/^(?:\[\]){2,4}\[(0|[1-9]\d*)\]$/.exec(key)?.[1] === root)
            return i;
          return -1;
        })
        .filter((i) => i >= 0);
      if (candidates.length !== 1) continue;
      const candidate = candidates[0] as number;
      const firstDeep = deepPairs[0] as number;
      const lastDeep = deepPairs[deepPairs.length - 1] as number;
      if (candidate > firstDeep && candidate < lastDeep) continue;
      // FIX-AUTH-204: folha antes de dois ou mais descendentes
      // não funde todos no mesmo índice (ver plano abaixo).
      if (deepPairs.length > 1 && candidate < firstDeep) continue;
      const blocked = pairs.some(([key], i) => {
        if (i === candidate || deepPairs.includes(i)) return false;
        if (deepRootOf(key) !== null) return false;
        if (key === '[]' || isRootEmptyLeaf(key)) return false;
        if (numericChild(key) !== null) return numericChild(key) === root;
        if (emptyNumericChild(key) !== null)
          return emptyNumericChild(key) === root;
        if (/^(0|[1-9]\d*)(\[|$)/.test(key)) return true;
        if (root === '0' && key.startsWith('[]')) return true;
        return false;
      });
      if (blocked) continue;
      const candidateFirst = candidate < firstDeep;
      sameRootPlans.set(root, {
        deepIndex: candidateFirst ? 1 : 0,
        candidateIndex: candidateFirst ? 0 : 1,
        candidatePair: candidate,
      });
    }
  }
  // FIX-AUTH-204: dois ou mais descendentes além da
  // profundidade com uma única folha colidindo na raiz
  // seguiam grafia distinta (resíduo declarado da
  // FIX-AUTH-198: folha entre descendentes lê objeto, não o
  // array fundido), mas a forma explícita lê igual,
  // conferido localmente no qs: folha sequencial/numérica
  // entre descendentes ('[][a][b][c][d][e]=1&[]=x&
  // [][f][g][h][i][j]=2' = '0[0][a][b][c][d][e]=1&0[1]=x&
  // 0[f][g][h][i][[j]]=2'; idem '[][]=x', '[][0]=x',
  // descendentes antes da folha fundidos no índice 0 e raiz
  // numérica alcançada pelas folhas), folha antes de todos
  // ('[]=x&[][a]...[e]=1&[][f]...[j]=2' = '0[0]=x&
  // 0[1][a][b][c][d][e]=1&0[f][g][h][i][[j]]=2' — antes
  // convertia todos os descendentes no índice 1, colidindo
  // com o array que o qs lê diferente) e folha explícita em
  // qualquer posição ('[][a]...[e]=1&0=x&[][f]...[j]=2' e
  // depois de todos leem a folha primeiro no objeto, como
  // na FIX-AUTH-199). Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada.
  // Descendentes antes da folha viram o índice 0, a folha o
  // 1 e os seguintes a forma normal; folha antes/explícita
  // vira o 0, o primeiro descendente o 1 e os demais a
  // forma normal. Segunda folha colidindo, outro par da
  // raiz em grafia '[]'/explícita e folha sequencial depois
  // de todos (array fundido da FIX-AUTH-198) seguem como
  // antes, sem colidir hash de payloads distintos.
  interface MultiDeepLeafPlan {
    candidatePair: number;
    candidateIndex: number;
    nested: Map<number, number>;
    normal: Set<number>;
  }
  const multiDeepLeafPlans = new Map<string, MultiDeepLeafPlan>();
  {
    const deepPairsByRoot = new Map<string, number[]>();
    pairs.forEach(([key], i) => {
      const root = deepRootOf(key);
      if (root === null) return;
      const list = deepPairsByRoot.get(root) ?? [];
      list.push(i);
      deepPairsByRoot.set(root, list);
    });
    let seqIndex = -1;
    const sequentialIndexOf = pairs.map(([key]) =>
      key === '[]' || isRootEmptyLeaf(key) ? (seqIndex += 1) : -1,
    );
    for (const [root, deepPairs] of deepPairsByRoot) {
      if (deepPairs.length < 2 || sameRootPlans.has(root)) continue;
      const candidates = pairs
        .map(([key], i) => {
          if (key === root) return i;
          if (sequentialIndexOf[i] === Number(root)) return i;
          if (/^\[\]\[(0|[1-9]\d*)\]$/.exec(key)?.[1] === root) return i;
          if (/^(?:\[\]){2,4}\[(0|[1-9]\d*)\]$/.exec(key)?.[1] === root)
            return i;
          return -1;
        })
        .filter((i) => i >= 0);
      if (candidates.length !== 1) continue;
      const candidate = candidates[0] as number;
      const explicit = pairs[candidate]?.[0] === root;
      const firstDeep = deepPairs[0] as number;
      const lastDeep = deepPairs[deepPairs.length - 1] as number;
      if (!explicit && candidate > lastDeep) continue;
      const blocked = pairs.some(([key], i) => {
        if (i === candidate || deepPairs.includes(i)) return false;
        if (deepRootOf(key) !== null) return false;
        if (key === '[]' || isRootEmptyLeaf(key)) return false;
        return (
          key.startsWith('[]') ||
          key.startsWith(`${root}[`) ||
          key.startsWith(`[${root}]`)
        );
      });
      if (blocked) continue;
      const nested = new Map<number, number>();
      const normal = new Set<number>();
      let candidateIndex: number;
      if (explicit || candidate < firstDeep) {
        candidateIndex = 0;
        nested.set(firstDeep, 1);
        for (const i of deepPairs.slice(1)) normal.add(i);
      } else {
        candidateIndex = 1;
        for (const i of deepPairs) {
          if (i < candidate) nested.set(i, 0);
          else normal.add(i);
        }
      }
      multiDeepLeafPlans.set(root, {
        candidatePair: candidate,
        candidateIndex,
        nested,
        normal,
      });
    }
  }
  // FIX-AUTH-199: mistura além da profundidade com folha da
  // raiz explícita seguia grafia distinta (resíduo declarado
  // da FIX-AUTH-198), mas o qs põe a folha explícita primeiro
  // no array fundido, em qualquer ordem dos pares, conferido
  // localmente: '[][a][b][c][d][e]=1&0=x' e o invertido leem
  // {0:['x',{a:{b:{c:{d:{'[e]':'1'}}}}}]}, igual à forma
  // aninhada explícita '0[0]=x&0[1][a][b][c][d][e]=1'; idem
  // raiz numérica ('[][2][a][b][c][d]=1&2=x' =
  // '2[0]=x&2[1][a][b][c][[d]]=1'), cinco vazios
  // ('[][][][][][a]=1&0=x' = '0[0]=x&0[1][[a]]=1') e outro
  // par de raiz distinta. Retry reserializado na forma
  // aninhada recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Só um único
  // descendente e uma única folha explícita da raiz, sem
  // outro par dela: segunda folha explícita
  // ('[][a]...[e]=1&0=x&0=y' lê objeto), folha '[0]=x' depois
  // do descendente (lê [{a:...},'x'], ordem oposta), '[]'
  // folha/descendente e filho da raiz seguem payload distinto
  // com 409 preservado.
  const explicitRootPlans = new Map<string, number>();
  // FIX-AUTH-200: duas ou mais folhas explícitas da raiz com um
  // único descendente além da profundidade seguiam grafia
  // distinta (resíduo declarado da FIX-AUTH-199), mas o qs lê
  // objeto, conferido localmente: '[][a][b][c][d][e]=1&0=x&0=y'
  // e o invertido leem {0:{'0':'x','1':'y',a:{b:{c:{d:
  // {'[e]':'1'}}}}}}, igual à forma explícita
  // '0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1'; idem raiz numérica
  // ('[][2][a][b][c][d]=1&2=x&2=y' =
  // '2[0]=x&2[1]=y&2[a][b][c][[d]]=1'), cinco vazios
  // ('[][][][][][a]=1&0=x&0=y' = '0[0]=x&0[1]=y&0[[a]]=1') e
  // outro par de raiz distinta. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. As folhas
  // viram os índices sequenciais do objeto e o descendente
  // converte na forma normal (não aninhada); ordem dos valores
  // das folhas, folha '[0]=x', '[]' folha/descendente e filho
  // da raiz seguem payload distinto com 409 preservado.
  const multiExplicitRootPlans = new Map<string, number[]>();
  // FIX-AUTH-201: duas ou mais folhas numéricas idênticas da
  // raiz com um único descendente além da profundidade
  // seguiam grafia distinta (resíduo declarado da
  // FIX-AUTH-198), mas o qs lê objeto, conferido localmente:
  // '[][a][b][c][d][e]=1&[][0]=x&[][0]=y' e o invertido leem
  // {0:{'0':'x','1':'y',a:{b:{c:{d:{'[e]':'1'}}}}}}, igual à
  // forma explícita '0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1';
  // idem raiz numérica ('[][2][a][b][c][d]=1&[][2]=x&[][2]=y'
  // = '2[0]=x&2[1]=y&2[a][b][c][[d]]=1'), cinco vazios
  // ('[][][][][][a]=1&[][0]=x&[][0]=y' =
  // '0[0]=x&0[1]=y&0[[a]]=1'), folha de filho vazio idêntica
  // ('[][][0]=x&[][][0]=y') e outro par de raiz distinta.
  // Retry reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. As folhas viram os índices
  // sequenciais do objeto e o descendente converte na forma
  // normal (não aninhada), como na FIX-AUTH-200. Só folhas
  // de grafia idêntica: misturar formas ('[][0]=x&[][][0]=y')
  // ou com folha explícita/sequencial ('0=x&[][0]=y',
  // '[]=x&[][0]=y') o qs lê array fundido, não objeto — segue
  // payload distinto com 409 preservado, como a ordem dos
  // valores das folhas e filho da raiz.
  const multiNumericLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-207: exatamente duas folhas numéricas de forma
  // mista com dois ou mais descendentes além da profundidade
  // e menos de duas folhas antes do primeiro seguiam grafia
  // distinta (resíduo declarado da FIX-AUTH-206), mas com
  // pelo menos uma folha entre o primeiro e o segundo
  // descendente o qs lê objeto igual à forma explícita,
  // conferido localmente: '[][0]=x&[][a][b][c][d][e]=1&
  // [][][0]=y&[][f][g][h][i][j]=2' lê {0:{'0':'x',1:{a:{...}},
  // '2':'y',f:{...}}}, igual a '0[0]=x&0[1][a][b][c][d][e]=1&
  // 0[2]=y&0[f][g][h][i][[j]]=2'; folhas entre os
  // descendentes ('[][a]...[e]=1&[][0]=x&[][][0]=y&
  // [][f]...[j]=2', segunda depois do segundo idem) leem
  // {0:{0:{a:{...}},'1':'x','2':'y',f:{...}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&
  // 0[f][g][h][i][[j]]=2'; idem grafias trocadas, raiz
  // numérica e cinco vazios. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Folhas e
  // primeiro descendente viram os índices do objeto na
  // ordem dos pares (primeiro aninhado) e os demais
  // descendentes convertem na forma normal. Nenhuma folha
  // entre o primeiro e o segundo descendente (uma antes e
  // outra depois de todos, ou ambas depois — o qs lê array
  // fundido de outra forma), três ou mais folhas com menos
  // de duas antes do primeiro, mistura com folha
  // explícita/sequencial, ordem dos valores e filho da raiz
  // seguem payload distinto com 409 preservado.
  const mixedMultiDeepLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-208: exatamente duas folhas numéricas de forma
  // mista depois de todos os dois ou mais descendentes além
  // da profundidade seguiam grafia distinta (resíduo
  // declarado da FIX-AUTH-207: nenhuma folha entre o
  // primeiro e o segundo descendente), mas o qs lê array
  // fundido igual à forma explícita, conferido localmente:
  // '[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&
  // [][][0]=y' e com as grafias trocadas leem
  // {0:[{a:{b:{c:{d:{'[e]':'1'}}}},f:{g:{h:{i:{'[j]':'2'}}}}},
  // 'x','y']}, igual a '0[0][a][b][c][d][e]=1&
  // 0[0][f][g][h][i][j]=2&0[1]=x&0[2]=y'; idem três
  // descendentes, raiz numérica, cinco vazios e outro par
  // de raiz distinta. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. Os
  // descendentes viram o índice 0 aninhado e as folhas os
  // índices seguintes na ordem dos pares. Uma folha antes
  // e outra depois de todos (o primeiro descendente lê
  // aninhado num nível a mais, sem forma explícita
  // equivalente), três ou mais folhas com menos de duas
  // antes do primeiro, mistura com folha
  // explícita/sequencial, ordem dos valores e filho da raiz
  // seguem payload distinto com 409 preservado.
  const mixedAfterMultiDeepLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-209: exatamente três folhas numéricas com a
  // primeira e a terceira da mesma grafia e a do meio de
  // outra, com a folha ímpar entre descendentes além da
  // profundidade, seguiam grafia distinta (resíduo declarado
  // das FIX-AUTH-207/208: três ou mais folhas com menos de
  // duas antes do primeiro descendente), mas o qs lê objeto
  // igual à forma explícita, conferido localmente:
  // '[][a][b][c][d][e]=1&[][0]=x&[][][0]=y&[][0]=z&
  // [][f][g][h][i][j]=2' lê {0:{0:{'0':'x','1':'z',
  // a:{b:{c:{d:{'[e]':'1'}}}}},'1':'y',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[0][0]=x&0[1]=y&0[0][1]=z&
  // 0[f][g][h][i][[j]]=2'; idem primeira folha antes do
  // primeiro descendente, terceira depois do último, folha
  // ímpar entre o segundo e o terceiro descendente (os
  // anteriores a ela aninham no índice 0), grafias trocadas,
  // raiz numérica, cinco vazios e outro par de raiz
  // distinta. Retry reserializado na forma explícita recebia
  // 409 de conflito em vez do replay, travando o cliente
  // numa mutação já executada. As folhas da grafia repetida
  // viram os índices do objeto aninhado no 0, a ímpar o
  // índice 1, descendentes antes dela aninham no 0 e os
  // demais convertem na forma normal. Outra sequência
  // de grafias, mistura com folha explícita/sequencial,
  // ordem dos valores e filho da raiz seguem payload
  // distinto com 409 preservado.
  // FIX-AUTH-210: a mesma sequência de três folhas com a
  // folha ímpar depois de todos os descendentes além da
  // profundidade também seguia grafia distinta (resíduo
  // declarado da FIX-AUTH-209), mas o qs lê array fundido
  // igual à forma explícita aninhada, conferido localmente:
  // '[][a][b][c][d][e]=1&[][f][g][h][i][j]=2&[][0]=x&
  // [][][0]=y&[][0]=z' lê {0:[{0:'x',1:'z',
  // a:{b:{c:{d:{'[e]':'1'}}}},
  // f:{g:{h:{i:{'[j]':'2'}}}}},'y']}, igual a
  // '0[0][a][b][c][d][e]=1&0[0][f][g][h][i][j]=2&
  // 0[0][0]=x&0[1]=y&0[0][1]=z'; idem primeira folha antes
  // dos descendentes, grafias trocadas, três descendentes,
  // raiz numérica e cinco vazios. Retry reserializado na
  // forma explícita recebia 409 de conflito em vez do
  // replay, travando o cliente numa mutação já executada.
  // A conversão é a mesma da FIX-AUTH-209: todos os
  // descendentes antes da ímpar aninham no índice 0. Folha
  // ímpar antes das repetidas depois de todos (array
  // fundido na ordem dos pares), outra sequência de
  // grafias, mistura com folha explícita/sequencial, ordem
  // dos valores e filho da raiz seguem payload distinto
  // com 409 preservado.
  // FIX-AUTH-211: exatamente três folhas numéricas com as
  // duas primeiras da mesma grafia e a ímpar por último,
  // com a ímpar depois do primeiro descendente além da
  // profundidade, também seguiam grafia distinta (resíduo
  // declarado da FIX-AUTH-210: outra sequência de
  // grafias), mas o qs lê igual à forma explícita
  // aninhada, conferido localmente:
  // '[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][][0]=z&
  // [][f][g][h][i][j]=2' lê {0:{0:{'0':'x','1':'y',
  // a:{b:{c:{d:{'[e]':'1'}}}}},'1':'z',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=y&0[1]=z&
  // 0[f][g][h][i][[j]]=2'; idem ímpar depois de todos os
  // descendentes (array fundido), primeira repetida antes
  // do primeiro descendente, grafias trocadas, raiz
  // numérica, cinco vazios e outro par de raiz distinta.
  // Retry reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. A conversão é a mesma das
  // FIX-AUTH-209/210: repetidas e descendentes antes da
  // ímpar aninham no índice 0, ímpar no 1 e demais
  // descendentes na forma normal. Ímpar primeiro ou no
  // meio com repetidas depois (array/objeto na ordem dos
  // pares), outra sequência de grafias, mistura com folha
  // explícita/sequencial, ordem dos valores e filho da
  // raiz seguem payload distinto com 409 preservado.
  const mixedThreeLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-212: exatamente três folhas numéricas com a
  // ímpar primeiro e as duas repetidas depois, com a ímpar
  // depois do primeiro descendente além da profundidade e
  // nenhum descendente entre a ímpar e a primeira repetida,
  // também seguiam grafia distinta (resíduo declarado da
  // FIX-AUTH-211: ímpar primeiro), mas o qs lê igual à
  // forma explícita, conferido localmente:
  // '[][a][b][c][d][e]=1&[][][0]=x&[][0]=y&[][0]=z&
  // [][f][g][h][i][j]=2' lê {0:{0:{a:{b:{c:{d:
  // {'[e]':'1'}}}}},'1':'x','2':'y','3':'z',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y&0[3]=z&
  // 0[f][g][h][i][[j]]=2'; idem ímpar e repetidas depois
  // de todos os descendentes (array fundido, descendentes
  // aninhados no índice 0), descendente entre as repetidas
  // ou depois delas, grafias trocadas, raiz numérica e
  // cinco vazios. Retry reserializado na forma explícita
  // recebia 409 de conflito em vez do replay, travando o
  // cliente numa mutação já executada. As folhas viram os
  // índices 1, 2 e 3 na ordem dos pares, descendentes
  // antes da ímpar aninham no índice 0 e os demais
  // convertem na forma normal. Ímpar antes do primeiro
  // descendente, descendente entre a ímpar e a primeira
  // repetida (o qs funde parte das folhas no objeto do
  // descendente), outra sequência de grafias, mistura com
  // folha explícita/sequencial, ordem dos valores e filho
  // da raiz seguem payload distinto com 409 preservado.
  const mixedOddFirstThreeLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-213: a mesma sequência de três folhas com a
  // ímpar sozinha antes do primeiro descendente além da
  // profundidade, exatamente um descendente entre ela e a
  // primeira repetida e outro descendente depois da
  // primeira repetida, também seguia grafia distinta
  // (resíduo declarado da FIX-AUTH-212: ímpar antes do
  // primeiro descendente), mas o qs lê objeto igual à
  // forma explícita, conferido localmente:
  // '[][][0]=x&[][a][b][c][d][e]=1&[][0]=y&[][0]=z&
  // [][f][g][h][i][j]=2' e com a segunda repetida depois
  // do segundo descendente leem {0:{'0':'x',
  // '1':{a:{b:{c:{d:{'[e]':'1'}}}}},'2':'y','3':'z',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a '0[0]=x&
  // 0[1][a][b][c][d][e]=1&0[2]=y&0[3]=z&
  // 0[f][g][h][i][[j]]=2'; idem grafias trocadas, raiz
  // numérica, cinco vazios e outro par de raiz distinta.
  // Retry reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. A ímpar vira o índice 0, o
  // descendente antes da primeira repetida aninha no
  // índice 1, as repetidas viram os índices 2 e 3 e os
  // demais descendentes convertem na forma normal. Dois
  // ou mais descendentes antes da primeira repetida (o qs
  // funde folhas e descendentes em arrays aninhados),
  // descendente entre a ímpar e a primeira repetida com a
  // ímpar depois do primeiro descendente, outra sequência
  // de grafias, mistura com folha explícita/sequencial,
  // ordem dos valores e filho da raiz seguem payload
  // distinto com 409 preservado.
  const mixedOddBeforeDeepThreeLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-214: exatamente quatro folhas numéricas, três
  // da mesma grafia e uma ímpar, com a ímpar não sendo a
  // primeira folha e depois do primeiro descendente além
  // da profundidade, também seguiam grafia distinta
  // (resíduo declarado das FIX-AUTH-209/210/211: outra
  // sequência de grafias), mas o qs lê igual à forma
  // explícita aninhada, conferido localmente:
  // '[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][0]=z&
  // [][][0]=w&[][f][g][h][i][j]=2' lê {0:{0:{'0':'x',
  // '1':'y','2':'z',a:{b:{c:{d:{'[e]':'1'}}}}},'1':'w',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[0][0]=x&0[0][1]=y&
  // 0[0][2]=z&0[1]=w&0[f][g][h][i][[j]]=2'; idem ímpar
  // no meio das repetidas, ímpar depois de todos os
  // descendentes (array fundido), primeira repetida antes
  // do primeiro descendente, grafias trocadas, raiz
  // numérica, cinco vazios e outro par de raiz distinta.
  // Retry reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. As repetidas viram os índices
  // do objeto aninhado no 0, a ímpar o índice 1,
  // descendentes antes dela aninham no 0 e os demais
  // convertem na forma normal, como nas
  // FIX-AUTH-209/210/211. Ímpar primeiro (o qs funde
  // folhas e descendentes em arrays/objeto na ordem dos
  // pares), outra sequência de grafias, mistura com folha
  // explícita/sequencial, ordem dos valores e filho da
  // raiz seguem payload distinto com 409 preservado.
  const mixedFourLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-215: as mesmas quatro folhas com a ímpar
  // primeiro também seguiam grafia distinta (resíduo
  // declarado da FIX-AUTH-214), mas o qs lê igual à forma
  // explícita, conferido localmente, em dois subcasos:
  // ímpar depois do primeiro descendente e nenhum
  // descendente entre ela e a primeira repetida
  // ('[][a][b][c][d][e]=1&[][][0]=w&[][0]=x&[][0]=y&
  // [][0]=z&[][f][g][h][i][j]=2' lê {0:{0:{a:{b:{c:{d:
  // {'[e]':'1'}}}}},'1':'w','2':'x','3':'y','4':'z',
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0][a][b][c][d][e]=1&0[1]=w&0[2]=x&0[3]=y&0[4]=z&
  // 0[f][g][h][i][[j]]=2'; idem repetidas depois de todos
  // os descendentes — array fundido, descendentes
  // aninhados no índice 0 —, descendente entre as
  // repetidas ou depois delas, grafias trocadas, raiz
  // numérica e cinco vazios); e ímpar antes do primeiro
  // descendente com exatamente um descendente antes da
  // primeira repetida ('[][][0]=w&[][a][b][c][d][e]=1&
  // [][0]=x&[][0]=y&[][0]=z&[][f][g][h][i][j]=2' lê
  // {0:{'0':'w',1:{a:{b:{c:{d:{'[e]':'1'}}}}},'2':'x',
  // '3':'y','4':'z',f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0]=w&0[1][a][b][c][d][e]=1&0[2]=x&0[3]=y&0[4]=z&
  // 0[f][g][h][i][[j]]=2'; idem grafias trocadas).
  // Retry reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. No primeiro subcaso os
  // descendentes antes da ímpar aninham no índice 0, a
  // ímpar vira o 1 e as repetidas os 2, 3 e 4; no segundo
  // a ímpar vira o 0, o descendente antes da primeira
  // repetida aninha no 1 e as repetidas viram os 2, 3 e
  // 4; nos dois, descendentes depois da primeira
  // repetida convertem na forma normal. Descendente
  // entre a ímpar e a primeira repetida com a ímpar
  // depois do primeiro descendente, dois ou mais
  // descendentes antes da primeira repetida com a ímpar
  // antes deles (o qs funde folhas e descendentes em
  // arrays aninhados), outra sequência de grafias,
  // mistura com folha explícita/sequencial, ordem dos
  // valores e filho da raiz seguem payload distinto com
  // 409 preservado.
  const mixedOddFirstFourLeafPlans = new Map<
    string,
    { leaves: number[]; oddIndex: number }
  >();
  // FIX-AUTH-216: exatamente cinco folhas numéricas,
  // quatro da mesma grafia e uma ímpar não-primeira depois
  // do primeiro descendente além da profundidade, também
  // seguiam grafia distinta (resíduo declarado das
  // FIX-AUTH-214/215: outra sequência de grafias), mas o
  // qs lê igual à forma explícita aninhada, conferido
  // localmente: '[][a][b][c][d][e]=1&[][0]=v&[][0]=x&
  // [][0]=y&[][0]=z&[][][0]=w&[][f][g][h][i][j]=2' lê
  // {0:{0:{'0':'v','1':'x','2':'y','3':'z',a:{b:{c:{d:
  // {'[e]':'1'}}}}},'1':'w',f:{g:{h:{i:{'[j]':'2'}}}}}},
  // igual a '0[0][a][b][c][d][e]=1&0[0][0]=v&0[0][1]=x&
  // 0[0][2]=y&0[0][3]=z&0[1]=w&0[f][g][h][i][[j]]=2';
  // idem ímpar no meio das repetidas, ímpar depois de
  // todos os descendentes (array fundido), primeira
  // repetida antes do primeiro descendente, grafias
  // trocadas, raiz numérica e cinco vazios. Retry
  // reserializado na forma explícita recebia 409 de
  // conflito em vez do replay, travando o cliente numa
  // mutação já executada. As repetidas viram os índices
  // do objeto aninhado no 0, a ímpar o índice 1,
  // descendentes antes dela aninham no 0 e os demais
  // convertem na forma normal, como na FIX-AUTH-214.
  // Ímpar primeiro, outra sequência de grafias, mistura
  // com folha explícita/sequencial, ordem dos valores e
  // filho da raiz seguem payload distinto com 409
  // preservado.
  const mixedFiveLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-202: exatamente duas folhas numéricas de forma
  // mista ('[][0]=x&[][][0]=y') com um único descendente além
  // da profundidade seguiam grafia distinta (resíduo declarado
  // da FIX-AUTH-201), mas o qs lê igual à forma explícita,
  // conferido localmente: as duas antes do descendente leem
  // objeto ('[][0]=x&[][][0]=y&[][a][b][c][d][e]=1' =
  // '0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1', como na 201); com
  // folha depois dele leem array fundido na ordem dos pares
  // ('[][a][b][c][d][e]=1&[][0]=x&[][][0]=y' =
  // '0[0][a][b][c][d][e]=1&0[1]=x&0[2]=y';
  // '[][0]=x&[][a][b][c][d][e]=1&[][][0]=y' =
  // '0[0]=x&0[1][a][b][c][d][e]=1&0[2]=y'; idem raiz numérica
  // e cinco vazios). Retry reserializado na forma explícita
  // recebia 409 de conflito em vez do replay, travando o
  // cliente numa mutação já executada. Antes do descendente
  // convertem como na 201; fora disso, descendente e folhas
  // viram os índices do array na ordem dos pares. Três ou
  // mais folhas mistas (o qs funde parte no objeto do
  // descendente), mistura com folha explícita/sequencial,
  // ordem dos valores e filho da raiz seguem payload
  // distinto com 409 preservado.
  const mixedNumericLeafPlans = new Map<string, number[]>();
  // FIX-AUTH-203: três ou mais folhas numéricas de forma
  // mista com pelo menos duas antes do descendente além da
  // profundidade seguiam grafia distinta (resíduo declarado
  // da FIX-AUTH-202), mas o qs lê objeto com os índices
  // agrupados por grafia, conferido localmente:
  // '[][0]=x&[][][0]=y&[][0]=z&[][a][b][c][d][e]=1' e com a
  // terceira folha depois do descendente leem
  // {0:{'0':'x','1':'z','2':'y',a:{b:{c:{d:{'[e]':'1'}}}}}}},
  // igual à forma explícita
  // '0[0]=x&0[1]=z&0[2]=y&0[a][b][c][d][[e]]=1'; idem raiz
  // numérica, cinco vazios, três grafias intercaladas e
  // outro par de raiz distinta. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. As folhas
  // viram os índices do objeto agrupados por grafia (ordem
  // de primeira aparição da grafia, pares dentro dela) e o
  // descendente converte na forma normal, como na 201.
  // Menos de duas folhas antes do descendente (o qs lê array
  // fundido/objeto de outra forma), mistura com folha
  // explícita/sequencial, ordem dos valores e filho da raiz
  // seguem payload distinto com 409 preservado.
  // FIX-AUTH-205: duas ou mais folhas explícitas da raiz ou
  // numéricas idênticas com dois ou mais descendentes além
  // da profundidade seguiam grafia distinta (resíduo
  // declarado da FIX-AUTH-204: segunda folha
  // colidindo/explícita), mas o qs lê objeto igual à forma
  // explícita, conferido localmente:
  // '[][a][b][c][d][e]=1&0=x&0=y&[][f][g][h][i][j]=2' e
  // '[][a][b][c][d][e]=1&[][0]=x&[][0]=y&[][f][g][h][i][j]=2'
  // leem {0:{'0':'x','1':'y',a:{b:{c:{d:{'[e]':'1'}}}},
  // f:{g:{h:{i:{'[j]':'2'}}}}}}, igual a
  // '0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2';
  // idem folhas antes/depois de todos, três folhas, raiz
  // numérica, cinco vazios, folha de filho vazio idêntica e
  // outro par de raiz distinta. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. As folhas
  // viram os índices do objeto e os descendentes convertem
  // na forma normal, como nas FIX-AUTH-200/201. Folha mista
  // com dois ou mais descendentes, mistura com folha
  // explícita/sequencial, ordem dos valores e filho da raiz
  // seguem payload distinto com 409 preservado.
  // FIX-AUTH-206: folhas numéricas de forma mista com dois ou
  // mais descendentes além da profundidade seguiam grafia
  // distinta (resíduo declarado da FIX-AUTH-205), mas com pelo
  // menos duas folhas antes do primeiro descendente o qs lê
  // objeto igual à forma explícita, conferido localmente:
  // '[][0]=x&[][][0]=y&[][a][b][c][d][e]=1&[][f][g][h][i][j]=2'
  // e '[][0]=x&[][][0]=y&[][0]=z&[][a][b][c][d][e]=1&
  // [][f][g][h][i][j]=2' (terceira folha depois do primeiro
  // descendente ou de todos idem) leem {0:{'0':'x','1':'y',
  // a:{...},f:{...}}} e {0:{'0':'x','1':'z','2':'y',a:{...},
  // f:{...}}}, igual a '0[0]=x&0[1]=y&0[a][b][c][d][[e]]=1&
  // 0[f][g][h][i][[j]]=2' e '0[0]=x&0[1]=z&0[2]=y&
  // 0[a][b][c][d][[e]]=1&0[f][g][h][i][[j]]=2'; idem raiz
  // numérica e cinco vazios. Retry reserializado na forma
  // explícita recebia 409 de conflito em vez do replay,
  // travando o cliente numa mutação já executada. As folhas
  // viram os índices do objeto agrupados por grafia e os
  // descendentes convertem na forma normal, como nas
  // FIX-AUTH-202/203/205. Menos de duas folhas antes do
  // primeiro descendente (folhas entre descendentes leem
  // objeto com o primeiro aninhado no índice 0, não a forma
  // normal), mistura com folha explícita/sequencial, ordem
  // dos valores e filho da raiz seguem payload distinto com
  // 409 preservado.
  {
    const deepPairsByRoot = new Map<string, number[]>();
    pairs.forEach(([key], i) => {
      const root = deepRootOf(key);
      if (root === null) return;
      const list = deepPairsByRoot.get(root) ?? [];
      list.push(i);
      deepPairsByRoot.set(root, list);
    });
    for (const [root, deepPairs] of deepPairsByRoot) {
      if (sameRootPlans.has(root) || multiDeepLeafPlans.has(root)) continue;
      const candidates = pairs
        .map(([key], i) => (key === root ? i : -1))
        .filter((i) => i >= 0);
      const blocked = pairs.some(([key], i) => {
        if (candidates.includes(i) || deepPairs.includes(i)) return false;
        if (deepRootOf(key) !== null) return false;
        return (
          key.startsWith('[]') ||
          key.startsWith(`${root}[`) ||
          key.startsWith(`[${root}]`)
        );
      });
      if (candidates.length > 0 && blocked) continue;
      if (candidates.length === 1 && deepPairs.length === 1)
        explicitRootPlans.set(root, candidates[0] as number);
      else if (candidates.length > 1)
        multiExplicitRootPlans.set(root, candidates);
      // FIX-AUTH-201: folhas numéricas repetidas idênticas.
      const numericLeaves = pairs
        .map(([key], i) =>
          key === `[][${root}]` ||
          new RegExp(`^(?:\\[\\]){2,4}\\[${root}\\]$`).test(key)
            ? i
            : -1,
        )
        .filter((i) => i >= 0);
      if (numericLeaves.length < 2) continue;
      const numericBlocked = pairs.some(([key], i) => {
        if (numericLeaves.includes(i) || deepPairs.includes(i)) return false;
        if (deepRootOf(key) !== null) return false;
        return (
          key === root ||
          key.startsWith('[]') ||
          key.startsWith(`${root}[`) ||
          key.startsWith(`[${root}]`)
        );
      });
      if (numericBlocked) continue;
      const identical =
        new Set(numericLeaves.map((i) => pairs[i]?.[0])).size === 1;
      const deepPair = deepPairs[0] as number;
      const leavesBeforeDeep = numericLeaves.filter(
        (i) => i < deepPair,
      ).length;
      // FIX-AUTH-214: grafia repetida três vezes e folha
      // ímpar única entre as quatro folhas numéricas.
      const spellingCounts = new Map<string, number>();
      for (const i of numericLeaves) {
        const spelling = pairs[i]?.[0] as string;
        spellingCounts.set(spelling, (spellingCounts.get(spelling) ?? 0) + 1);
      }
      const fourLeafOdd = numericLeaves.find(
        (i) => spellingCounts.get(pairs[i]?.[0] as string) === 1,
      );
      if (
        identical ||
        (numericLeaves.length === 2 && leavesBeforeDeep === 2) ||
        (numericLeaves.length >= 3 && leavesBeforeDeep >= 2)
      ) {
        // FIX-AUTH-203: índices agrupados por grafia da folha.
        const spellingRank = new Map<string, number>();
        for (const i of numericLeaves) {
          const spelling = pairs[i]?.[0] as string;
          if (!spellingRank.has(spelling))
            spellingRank.set(spelling, spellingRank.size);
        }
        multiNumericLeafPlans.set(
          root,
          [...numericLeaves].sort(
            (a, b) =>
              (spellingRank.get(pairs[a]?.[0] as string) as number) -
                (spellingRank.get(pairs[b]?.[0] as string) as number) ||
              a - b,
          ),
        );
      } else if (numericLeaves.length === 2 && deepPairs.length === 1)
        mixedNumericLeafPlans.set(
          root,
          [...numericLeaves, deepPair].sort((a, b) => a - b),
        );
      else if (
        numericLeaves.length === 2 &&
        deepPairs.length >= 2 &&
        numericLeaves.some(
          (i) => i > deepPair && i < (deepPairs[1] as number),
        )
      )
        // FIX-AUTH-207: folhas e primeiro descendente nos
        // índices do objeto na ordem dos pares.
        mixedMultiDeepLeafPlans.set(
          root,
          [...numericLeaves, deepPair].sort((a, b) => a - b),
        );
      else if (
        numericLeaves.length === 2 &&
        deepPairs.length >= 2 &&
        numericLeaves.every(
          (i) => i > (deepPairs[deepPairs.length - 1] as number),
        )
      )
        // FIX-AUTH-208: folhas depois de todos os
        // descendentes, na ordem dos pares.
        mixedAfterMultiDeepLeafPlans.set(root, numericLeaves);
      else if (
        numericLeaves.length === 3 &&
        deepPairs.length >= 2 &&
        pairs[numericLeaves[0] as number]?.[0] ===
          pairs[numericLeaves[2] as number]?.[0] &&
        pairs[numericLeaves[0] as number]?.[0] !==
          pairs[numericLeaves[1] as number]?.[0] &&
        (numericLeaves[1] as number) > deepPair
      )
        // FIX-AUTH-209/210: folha ímpar entre descendentes
        // ou depois de todos eles. Plano guardado como
        // [repetida, repetida, ímpar].
        mixedThreeLeafPlans.set(root, [
          numericLeaves[0] as number,
          numericLeaves[2] as number,
          numericLeaves[1] as number,
        ]);
      else if (
        numericLeaves.length === 3 &&
        deepPairs.length >= 2 &&
        pairs[numericLeaves[0] as number]?.[0] ===
          pairs[numericLeaves[1] as number]?.[0] &&
        pairs[numericLeaves[0] as number]?.[0] !==
          pairs[numericLeaves[2] as number]?.[0] &&
        (numericLeaves[2] as number) > deepPair
      )
        // FIX-AUTH-211: repetidas primeiro, folha ímpar por
        // último depois do primeiro descendente.
        mixedThreeLeafPlans.set(root, numericLeaves);
      else if (
        numericLeaves.length === 3 &&
        deepPairs.length >= 2 &&
        pairs[numericLeaves[0] as number]?.[0] !==
          pairs[numericLeaves[1] as number]?.[0] &&
        pairs[numericLeaves[1] as number]?.[0] ===
          pairs[numericLeaves[2] as number]?.[0] &&
        (numericLeaves[0] as number) > deepPair &&
        deepPairs.every(
          (i) =>
            i < (numericLeaves[0] as number) ||
            i > (numericLeaves[1] as number),
        )
      )
        // FIX-AUTH-212: folha ímpar primeiro depois do
        // primeiro descendente, sem descendente entre ela e
        // a primeira repetida.
        mixedOddFirstThreeLeafPlans.set(root, numericLeaves);
      else if (
        numericLeaves.length === 3 &&
        deepPairs.length >= 2 &&
        pairs[numericLeaves[0] as number]?.[0] !==
          pairs[numericLeaves[1] as number]?.[0] &&
        pairs[numericLeaves[1] as number]?.[0] ===
          pairs[numericLeaves[2] as number]?.[0] &&
        (numericLeaves[0] as number) < deepPair &&
        deepPair < (numericLeaves[1] as number) &&
        (deepPairs[1] as number) > (numericLeaves[1] as number)
      )
        // FIX-AUTH-213: folha ímpar sozinha antes do
        // primeiro descendente, exatamente um descendente
        // antes da primeira repetida e outro depois dela.
        mixedOddBeforeDeepThreeLeafPlans.set(root, numericLeaves);
      else if (
        numericLeaves.length === 4 &&
        deepPairs.length >= 2 &&
        spellingCounts.size === 2 &&
        fourLeafOdd !== undefined &&
        fourLeafOdd !== numericLeaves[0] &&
        fourLeafOdd > deepPair
      )
        // FIX-AUTH-214: três folhas da mesma grafia e a
        // ímpar não-primeira depois do primeiro
        // descendente. Plano guardado como
        // [repetida, repetida, repetida, ímpar].
        mixedFourLeafPlans.set(root, [
          ...numericLeaves.filter((i) => i !== fourLeafOdd),
          fourLeafOdd,
        ]);
      else if (
        numericLeaves.length === 4 &&
        deepPairs.length >= 2 &&
        spellingCounts.size === 2 &&
        fourLeafOdd === numericLeaves[0] &&
        ((fourLeafOdd > deepPair &&
          deepPairs.every(
            (i) =>
              i < fourLeafOdd || i > (numericLeaves[1] as number),
          )) ||
          (fourLeafOdd < deepPair &&
            deepPairs.filter(
              (i) => i < (numericLeaves[1] as number),
            ).length === 1))
      )
        // FIX-AUTH-215: folha ímpar primeiro entre as
        // quatro folhas numéricas. Plano guardado como
        // [ímpar, repetida, repetida, repetida] e o índice
        // da ímpar no objeto explícito.
        mixedOddFirstFourLeafPlans.set(root, {
          leaves: numericLeaves,
          oddIndex: fourLeafOdd > deepPair ? 1 : 0,
        });
      else if (
        numericLeaves.length === 5 &&
        deepPairs.length >= 2 &&
        spellingCounts.size === 2 &&
        fourLeafOdd !== undefined &&
        fourLeafOdd !== numericLeaves[0] &&
        fourLeafOdd > deepPair
      )
        // FIX-AUTH-216: quatro folhas da mesma grafia e a
        // ímpar não-primeira depois do primeiro
        // descendente. Plano guardado como [repetida,
        // repetida, repetida, repetida, ímpar].
        mixedFiveLeafPlans.set(root, [
          ...numericLeaves.filter((i) => i !== fourLeafOdd),
          fourLeafOdd,
        ]);
    }
  }
  const deepBranchBlockedFor = (key: string): boolean => {
    const root = deepBranchRoot(key) as string;
    if (sameRootPlans.has(root) || multiDeepLeafPlans.has(root)) return false;
    return pairs.some(
      ([other]) =>
        ((other === '[]' || isRootEmptyLeaf(other)) &&
          Number(root) < sequentialLeaves) ||
        numericChild(other) === root ||
        emptyNumericChild(other) === root,
    );
  };
  const emptyNumericBlockedFor = (root: string): boolean =>
    pairs.some(([key]) => {
      if (
        key === '[]' ||
        isRootBranch(key) ||
        isRootEmptyBranch(key) ||
        isRootEmptyLeaf(key) ||
        new RegExp(`^${root}(\\[|$)`).test(key)
      )
        return true;
      const numeric = numericChild(key);
      if (numeric !== null) return numeric === root;
      if (!key.startsWith('[]') || emptyNumericChild(key) !== null)
        return false;
      const deepRoot = deepBranchRoot(key);
      return deepRoot === null || deepRoot === root;
    });
  const numericBlockedFor = (root: string): boolean =>
    pairs.some(([key]) => {
      if (
        key === '[]' ||
        isRootBranch(key) ||
        new RegExp(`^${root}(\\[|$)`).test(key)
      )
        return true;
      if (
        !key.startsWith('[]') ||
        numericChild(key) !== null ||
        isRootEmptyLeaf(key)
      )
        return false;
      const emptyNumeric = emptyNumericChild(key);
      if (emptyNumeric !== null) return emptyNumeric === root;
      const deepRoot = deepBranchRoot(key);
      return deepRoot === null || deepRoot === root;
    });
  if (
    !pairs.some(
      ([key]) =>
        key === '[]' ||
        isRootBranch(key) ||
        numericChild(key) !== null ||
        isRootEmptyLeaf(key) ||
        isRootEmptyBranch(key) ||
        emptyNumericChild(key) !== null ||
        deepEmptyRemainder(key) !== null ||
        deepEmptyBranchRemainder(key) !== null,
    )
  )
    return pairs;
  const emptyLeafBlocked = pairs.some(([key]) => {
    if (
      key === '[]' ||
      isRootBranch(key) ||
      /^(0|[1-9]\d*)(\[|$)/.test(key) ||
      /^\[(0|[1-9]\d*)\]/.test(key)
    )
      return true;
    if (!key.startsWith('[]') || numericChild(key) !== null || isRootEmptyLeaf(key))
      return false;
    // FIX-AUTH-197: descendente além da profundidade com raiz
    // acima dos índices sequenciais não bloqueia a folha.
    // FIX-AUTH-198: idem o descendente da mesma raiz com plano
    // aninhado — as demais folhas seguem os índices delas.
    const deepRoot = deepRootOf(key);
    return (
      deepRoot === null ||
      (Number(deepRoot) < sequentialLeaves &&
        !sameRootPlans.has(deepRoot) &&
        !multiDeepLeafPlans.has(deepRoot))
    );
  });
  const leafBlocked = pairs.some(([key]) => {
    if (/^(0|[1-9]\d*)(\[|$)/.test(key) || /^\[(0|[1-9]\d*)\]/.test(key))
      return true;
    if (!key.startsWith('[]') || key === '[]' || isRootBranch(key))
      return false;
    const deepRoot = deepRootOf(key);
    return (
      deepRoot === null ||
      (Number(deepRoot) < sequentialLeaves &&
        !sameRootPlans.has(deepRoot) &&
        !multiDeepLeafPlans.has(deepRoot))
    );
  });
  let index = 0;
  return pairs.map(([key, value], pairIndex) => {
    // FIX-AUTH-199: folha explícita da raiz e descendente
    // viram o array aninhado explícito juntos, folha primeiro.
    for (const [root, candidatePair] of explicitRootPlans) {
      if (pairIndex === candidatePair) return [`${root}[0]`, value];
      if (deepRootOf(key) === root)
        return [deepNestedForm(key, 1), value];
    }
    // FIX-AUTH-200: folhas explícitas viram os índices do objeto
    // e o descendente converte na forma normal.
    for (const [root, candidatePairs] of multiExplicitRootPlans) {
      const leafIndex = candidatePairs.indexOf(pairIndex);
      if (leafIndex >= 0) return [`${root}[${leafIndex}]`, value];
      if (deepRootOf(key) === root)
        return [
          (deepEmptyRemainder(key) ?? deepEmptyBranchRemainder(key)) as string,
          value,
        ];
    }
    // FIX-AUTH-201: folhas numéricas idênticas viram os índices
    // do objeto e o descendente converte na forma normal.
    for (const [root, candidatePairs] of multiNumericLeafPlans) {
      const leafIndex = candidatePairs.indexOf(pairIndex);
      if (leafIndex >= 0) return [`${root}[${leafIndex}]`, value];
      if (deepRootOf(key) === root)
        return [
          (deepEmptyRemainder(key) ?? deepEmptyBranchRemainder(key)) as string,
          value,
        ];
    }
    // FIX-AUTH-202: folhas mistas e descendente viram os
    // índices do array fundido na ordem dos pares.
    for (const [root, orderedPairs] of mixedNumericLeafPlans) {
      const position = orderedPairs.indexOf(pairIndex);
      if (position < 0) continue;
      if (deepRootOf(key) === root)
        return [deepNestedForm(key, position), value];
      return [`${root}[${position}]`, value];
    }
    // FIX-AUTH-207: folhas mistas e primeiro descendente
    // viram os índices do objeto na ordem dos pares; os
    // demais descendentes convertem na forma normal.
    for (const [root, orderedPairs] of mixedMultiDeepLeafPlans) {
      const position = orderedPairs.indexOf(pairIndex);
      if (position >= 0) {
        if (deepRootOf(key) === root)
          return [deepNestedForm(key, position), value];
        return [`${root}[${position}]`, value];
      }
      if (deepRootOf(key) === root)
        return [
          (deepEmptyRemainder(key) ?? deepEmptyBranchRemainder(key)) as string,
          value,
        ];
    }
    // FIX-AUTH-208: descendentes viram o índice 0 aninhado
    // e as folhas mistas os índices seguintes.
    for (const [root, leafPairs] of mixedAfterMultiDeepLeafPlans) {
      const leafIndex = leafPairs.indexOf(pairIndex);
      if (leafIndex >= 0) return [`${root}[${leafIndex + 1}]`, value];
      if (deepRootOf(key) === root)
        return [deepNestedForm(key, 0), value];
    }
    // FIX-AUTH-209/210/211: folhas da grafia repetida e
    // descendentes antes da ímpar aninham no índice 0; a
    // ímpar vira o índice 1 e os demais descendentes a
    // forma normal. Plano: [repetida, repetida, ímpar].
    for (const [root, leafPairs] of mixedThreeLeafPlans) {
      if (pairIndex === leafPairs[0]) return [`${root}[0][0]`, value];
      if (pairIndex === leafPairs[1]) return [`${root}[0][1]`, value];
      if (pairIndex === leafPairs[2]) return [`${root}[1]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (leafPairs[2] as number)
            ? deepNestedForm(key, 0)
            : ((deepEmptyRemainder(key) ??
                deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-212: folhas viram os índices 1, 2 e 3 na
    // ordem dos pares; descendentes antes da ímpar aninham
    // no índice 0 e os demais convertem na forma normal.
    for (const [root, leafPairs] of mixedOddFirstThreeLeafPlans) {
      const leafIndex = leafPairs.indexOf(pairIndex);
      if (leafIndex >= 0) return [`${root}[${leafIndex + 1}]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (leafPairs[0] as number)
            ? deepNestedForm(key, 0)
            : ((deepEmptyRemainder(key) ??
                deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-213: ímpar vira o índice 0, repetidas os
    // índices 2 e 3; o descendente antes da primeira
    // repetida aninha no índice 1 e os demais convertem
    // na forma normal.
    for (const [root, leafPairs] of mixedOddBeforeDeepThreeLeafPlans) {
      if (pairIndex === leafPairs[0]) return [`${root}[0]`, value];
      if (pairIndex === leafPairs[1]) return [`${root}[2]`, value];
      if (pairIndex === leafPairs[2]) return [`${root}[3]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (leafPairs[1] as number)
            ? deepNestedForm(key, 1)
            : ((deepEmptyRemainder(key) ??
                deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-214: repetidas viram os índices do objeto
    // aninhado no 0 e a ímpar o índice 1; descendentes
    // antes dela aninham no 0 e os demais convertem na
    // forma normal. Plano: [repetida, repetida, repetida,
    // ímpar].
    for (const [root, leafPairs] of mixedFourLeafPlans) {
      const repeatedIndex = leafPairs.slice(0, 3).indexOf(pairIndex);
      if (repeatedIndex >= 0)
        return [`${root}[0][${repeatedIndex}]`, value];
      if (pairIndex === leafPairs[3]) return [`${root}[1]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (leafPairs[3] as number)
            ? deepNestedForm(key, 0)
            : ((deepEmptyRemainder(key) ??
                deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-215: ímpar primeiro vira o índice 0 ou 1,
    // repetidas os 2, 3 e 4; descendentes antes da ímpar
    // aninham no 0, o descendente entre a ímpar e a
    // primeira repetida aninha no 1 e os demais convertem
    // na forma normal. Plano: [ímpar, repetida, repetida,
    // repetida].
    for (const [root, plan] of mixedOddFirstFourLeafPlans) {
      if (pairIndex === plan.leaves[0])
        return [`${root}[${plan.oddIndex}]`, value];
      const repeatedIndex = plan.leaves.slice(1).indexOf(pairIndex);
      if (repeatedIndex >= 0)
        return [`${root}[${repeatedIndex + 2}]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (plan.leaves[0] as number)
            ? deepNestedForm(key, 0)
            : pairIndex < (plan.leaves[1] as number)
              ? deepNestedForm(key, 1)
              : ((deepEmptyRemainder(key) ??
                  deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-216: repetidas viram os índices do objeto
    // aninhado no 0 e a ímpar o índice 1; descendentes
    // antes dela aninham no 0 e os demais convertem na
    // forma normal. Plano: [repetida, repetida, repetida,
    // repetida, ímpar].
    for (const [root, leafPairs] of mixedFiveLeafPlans) {
      const repeatedIndex = leafPairs.slice(0, 4).indexOf(pairIndex);
      if (repeatedIndex >= 0)
        return [`${root}[0][${repeatedIndex}]`, value];
      if (pairIndex === leafPairs[4]) return [`${root}[1]`, value];
      if (deepRootOf(key) === root)
        return [
          pairIndex < (leafPairs[4] as number)
            ? deepNestedForm(key, 0)
            : ((deepEmptyRemainder(key) ??
                deepEmptyBranchRemainder(key)) as string),
          value,
        ];
    }
    // FIX-AUTH-204: folha colidindo e dois ou mais
    // descendentes da mesma raiz viram o objeto explícito.
    for (const [root, plan] of multiDeepLeafPlans) {
      if (pairIndex === plan.candidatePair) {
        if (key === '[]' || isRootEmptyLeaf(key)) index += 1;
        return [`${root}[${plan.candidateIndex}]`, value];
      }
      const nestedIndex = plan.nested.get(pairIndex);
      if (nestedIndex !== undefined)
        return [deepNestedForm(key, nestedIndex), value];
      if (plan.normal.has(pairIndex))
        return [
          (deepEmptyRemainder(key) ?? deepEmptyBranchRemainder(key)) as string,
          value,
        ];
    }
    // FIX-AUTH-198: folha colidindo e descendente da mesma
    // raiz viram o array aninhado explícito juntos.
    for (const [root, plan] of sameRootPlans) {
      if (pairIndex === plan.candidatePair) {
        if (key === '[]' || isRootEmptyLeaf(key)) index += 1;
        return [`${root}[${plan.candidateIndex}]`, value];
      }
      if (deepRootOf(key) === root)
        return [deepNestedForm(key, plan.deepIndex), value];
    }
    if (key === '[]') return [leafBlocked ? key : String(index++), value];
    if (isRootBranch(key)) return [`0${key.slice(2)}`, value];
    const emptyBranchPrefix = rootEmptyBranchPrefixLength(key);
    if (emptyBranchPrefix !== null)
      return [`0${key.slice(emptyBranchPrefix)}`, value];
    const numeric = numericChild(key);
    if (numeric !== null && !numericBlockedFor(numeric))
      return [`${numeric}${key.slice(4 + numeric.length)}`, value];
    const emptyNumeric = emptyNumericChild(key);
    if (emptyNumeric !== null && !emptyNumericBlockedFor(emptyNumeric)) {
      const prefixLength = (/^(\[\]){2,4}/.exec(key)?.[0].length ?? 4) + 2;
      return [
        `${emptyNumeric}${key.slice(prefixLength + emptyNumeric.length)}`,
        value,
      ];
    }
    const deepEmpty = deepEmptyRemainder(key);
    if (deepEmpty !== null) return [deepEmpty, value];
    const deepBranch = deepEmptyBranchRemainder(key);
    if (deepBranch !== null && !deepBranchBlockedFor(key))
      return [deepBranch, value];
    if (isRootEmptyLeaf(key) && !emptyLeafBlocked)
      return [String(index++), value];
    return [key, value];
  });
}

// FIX-AUTH-167: texto entre grupos de colchetes ou depois do
// último ('a[b]x=1', 'a[b]c[d]=1', 'a[b]]=1', 'a[]x=1') entrava cru
// na forma canônica — e keySegments o lia como malformado,
// bloqueando também as demais normalizações dos outros pares — mas
// o qs do Express ignora esse texto ('?a[b]x=1' e '?a[b]=1' são o
// mesmo req.query, conferido localmente): retry reserializado com a
// outra grafia recebia 409 de conflito em vez do replay, travando o
// cliente numa mutação já executada (mesma classe das
// FIX-AUTH-158/159/160/161/162/163/164/165/166). O texto sai da
// forma canônica. Só antes do 6º grupo de colchetes: do 6º em diante
// o restante é chave literal no qs ('a[b][c][d][e][f][g]x' lê
// '[g]x'), e texto ali segue payload distinto. Grupo aninhado
// balanceado ('a[[b]]', segmento '[b]' no qs) é um grupo só
// (FIX-AUTH-178); colchete sem fechar é segmento literal
// (FIX-AUTH-179).
// A raiz (antes do primeiro '[') é mantida
// inteira, inclusive ']' nela ('a]b[c]' lê {'a]b':{c}}).
function normalizeBracketJunk(
  pairs: Array<[string, string]>,
): Array<[string, string]> {
  return pairs.map(([key, value]) => {
    const first = key.indexOf('[');
    if (first === -1) return [key, value];
    let result = key.slice(0, first);
    let pos = first;
    let groups = 0;
    while (pos < key.length) {
      if (key[pos] === '[') {
        // FIX-AUTH-178: grupo aninhado balanceado conta como um
        // grupo só e o texto após ele também é ignorado pelo qs
        // ('a[[b]]x[c]=1' = 'a[[b]][c]=1', conferido localmente).
        let level = 1;
        let i = pos + 1;
        let close = -1;
        while (i < key.length && close < 0) {
          if (key[i] === '[') level += 1;
          else if (key[i] === ']') {
            level -= 1;
            if (level === 0) close = i;
          }
          i += 1;
        }
        if (close === -1) {
          // FIX-AUTH-179: grupo sem fechar é segmento literal no
          // qs; o texto ignorado antes dele ('a[b]x[c' =
          // 'a[b][c') sai igual, sem descartar a normalização.
          result += key.slice(pos);
          break;
        }
        groups += 1;
        if (groups > 5) {
          result += key.slice(pos);
          break;
        }
        result += key.slice(pos, close + 1);
        pos = close + 1;
      } else {
        // Texto fora de grupo: o qs o ignora antes do 6º grupo
        // (inclusive entre o 5º e o 6º) e no fim da chave.
        const next = key.indexOf('[', pos);
        pos = next === -1 ? key.length : next;
      }
    }
    return [result, value];
  });
}

function canonicalUrl(originalUrl: string): string {
  const queryIndex = originalUrl.indexOf('?');
  if (queryIndex === -1) return canonicalPath(originalUrl);
  const path = canonicalPath(originalUrl.slice(0, queryIndex));
  const pairs = [...new URLSearchParams(originalUrl.slice(queryIndex + 1))];
  // FIX-AUTH-160: o qs do Express só lê os primeiros 1000 segmentos
  // da query (parameterLimit padrão, contados crus — segmento vazio
  // e par descartado pela guarda de protótipo também contam), mas a
  // forma canônica incluía todos: retry reserializado que omite ou
  // altera par além do limite é o mesmo req.query, mas diferia no
  // hash e recebia 409 de conflito em vez do replay, travando o
  // cliente numa mutação já executada (mesma classe das
  // FIX-AUTH-158/159). Só os primeiros 1000 segmentos crus entram
  // no hash; par dentro do limite segue payload distinto.
  const rawPairs: Array<[string, string]> = originalUrl
    .slice(queryIndex + 1)
    .split('&')
    .slice(0, 1000)
    .filter((segment) => segment.length > 0)
    .map((segment): [string, string] => {
      const equalsIndex = segment.indexOf('=');
      return equalsIndex === -1
        ? [decodeQueryComponent(segment), '']
        : [
            decodeQueryComponent(segment.slice(0, equalsIndex)),
            decodeQueryComponent(segment.slice(equalsIndex + 1)),
          ];
    })
    .filter(([key]) => key.length > 0 && !qsDropsKey(key));
  // FIX-AUTH-177: colchete vazio converte antes da folha repetida —
  // 'a[][b]=1&a[][b]=2' repetia a folha primeiro e virava
  // 'a[][b][0]'/'a[][b][1]', caminhos distintos que não fundiam
  // no mesmo índice do parse.
  const pairs = normalizeSparseIndices(
    normalizeRepeatedLeafKeys(
      normalizeEmptyIndices(
        normalizeMixedLeafAndEmptyIndices(
          normalizeRootEmptyIndices(
            normalizeLeadingBracketRoot(normalizeBracketJunk(rawPairs)),
          ),
        ),
      ),
    ),
  );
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
  const groups = new Map<string, Array<[string, string]>>();
  for (const pair of pairs) {
    const root = rootOf(pair[0]);
    const group = groups.get(root) ?? [];
    group.push(pair);
    groups.set(root, group);
  }
  const sorted: Array<[string, string]> = [];
  for (const root of [...groups.keys()].sort()) {
    const group = groups.get(root) as Array<[string, string]>;
    const counts = new Map<string, number>();
    for (const [key] of group) counts.set(key, (counts.get(key) ?? 0) + 1);
    const hasConflict = group.some((pairA, i) =>
      group.slice(i + 1).some((pairB) => keysConflict(pairA[0], pairB[0], counts)),
    );
    sorted.push(
      ...(hasConflict
        ? group
        : [...group].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))),
    );
  }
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
      retryable: false,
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
        retryable: false,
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
        return Buffer.from(chunk, typeof encoding === 'string' ? (encoding as BufferEncoding) : 'utf8');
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
      // FIX-AUTH-155: chunk único de string era guardado cru, sem o
      // encoding — handler que fecha com res.end(texto, 'latin1')
      // (ou 'base64'/'hex'/'utf16le') tinha o replay devolvido como
      // string UTF-8, bytes diferentes dos da resposta original
      // ('José' latin1 virava UTF-8, base64 voltava como texto em
      // vez dos bytes decodificados). String crua só quando o
      // encoding é o default UTF-8; nos demais, o corpo capturado é
      // o Buffer já decodificado pelo toBuffer.
      const utf8Chunk =
        typeof encoding !== 'string' || /^utf-?8$/i.test(encoding);
          : written.length === 1 && typeof chunk === 'string' && utf8Chunk
            ? chunk
            : Buffer.concat(written);
      if (!writtenOverflow) capture('end', body);
      else releaseReservation();
      return (originalEnd as (...args: unknown[]) => Response)(chunk, encoding, callback);
    }) as Response['end'];
  }

  next();
}
