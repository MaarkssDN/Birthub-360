import type { NextFunction, Request, Response } from 'express';
import { AppError } from './errorHandler.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively removes prototype pollution keys and null bytes from request inputs.
 */
export function sanitizeValue<T>(val: T): T {
  if (val === null || val === undefined) return val;

  if (typeof val === 'string') {
    // Strip dangerous null-byte injections
    return val.replace(/\0/g, '') as unknown as T;
  }

  if (Array.isArray(val)) {
    return val.map(sanitizeValue) as unknown as T;
  }

  if (typeof val === 'object') {
    // Sem escrita dinâmica `obj[chave] = ...`: as entradas válidas são coletadas e materializadas
    // por Object.fromEntries (CreateDataProperty — nunca aciona setters nem altera protótipo).
    const safeEntries: Array<[string, unknown]> = [];
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) {
        continue; // drop malicious prototype pollution attempts
      }
      safeEntries.push([k, sanitizeValue(v)]);
    }
    return Object.fromEntries(safeEntries) as T;
  }

  return val;
}

/** Limites do varrimento (entrada hostil): profundidade e quantidade de nós inspecionados. */
const MAX_INPUT_DEPTH = 64;
const MAX_INPUT_NODES = 200_000;

/** true se `text` tem NUL ou surrogate solto (UTF-16 malformado) — o Postgres rejeita ambos (22021/22P05). */
function hasInvalidText(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code === 0) return true;
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i += 1; // par válido
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/**
 * Rejeita (400) NUL e surrogates desemparelhados em CHAVES e VALORES de body/query, e `%00` no
 * caminho (params). Varrimento iterativo (sem recursão), com limite de profundidade e de nós.
 * Lança AppError 400 — nunca deixa o valor chegar ao Prisma/Postgres (22021/22P05 → 500).
 */
export function assertWellFormedInput(root: unknown, label: string): void {
  const stack: Array<[unknown, number]> = [[root, 0]];
  let visited = 0;
  while (stack.length > 0) {
    const [node, depth] = stack.pop() as [unknown, number];
    visited += 1;
    if (visited > MAX_INPUT_NODES || depth > MAX_INPUT_DEPTH) {
      throw new AppError(`Entrada em "${label}" excede o limite de tamanho/profundidade.`, 400);
    }
    if (typeof node === 'string') {
      if (hasInvalidText(node)) {
        throw new AppError(
          `Texto inválido em "${label}" (NUL ou caractere Unicode malformado).`,
          400,
        );
      }
    } else if (Array.isArray(node)) {
      for (const item of node) stack.push([item, depth + 1]);
    } else if (node !== null && typeof node === 'object') {
      for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
        if (hasInvalidText(key)) {
          throw new AppError(
            `Chave inválida em "${label}" (NUL ou caractere Unicode malformado).`,
            400,
          );
        }
        stack.push([value, depth + 1]);
      }
    }
  }
}

/** `%00` no caminho cru (path params decodificam para NUL). Padrão literal fixo — sem ReDoS. */
const ENCODED_NUL = /%00/i;

/**
 * FIX-AUTH-120: segmento atrás de accessor em `req` (o `req.query` do
 * Express 5 é getter-only e devolve objeto novo a cada leitura) faz a
 * sanitização valer só para o objeto efêmero lido no middleware — o
 * handler lia outro objeto, com a chave proibida. Havendo accessor na
 * cadeia, o sanitizado é instalado como propriedade própria de `req`;
 * se a instalação falhar (accessor não-configurável, req congelado),
 * retorna false e o chamador nega 400 fail-closed.
 */
function hasAccessor(req: Request, key: 'body' | 'query' | 'params'): boolean {
  let obj: object | null = req;
  while (obj !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(obj, key);
    if (descriptor) return 'get' in descriptor || 'set' in descriptor;
    obj = Object.getPrototypeOf(obj);
  }
  return false;
}

function installSanitized(
  req: Request,
  key: 'body' | 'query' | 'params',
  sanitized: unknown,
): boolean {
  if (!hasAccessor(req, key)) return false;
  return Reflect.defineProperty(req, key, {
    configurable: true,
    enumerable: true,
    value: sanitized,
    writable: true,
  });
}

// FIX-AUTH-123: conferir cada segmento só na hora de instalar não
// basta — body já sanitizado/instalado (e query já esvaziada in-place)
// ficava na requisição quando um segmento posterior não podia ser
// instalado (query congelada, getter não-configurável), e error
// handler/retry enxergava estado parcialmente sanitizado, com o
// segmento cru ao lado do limpo. A instalabilidade de todos os
// segmentos é conferida antes de mutar qualquer um; segmento
// impossível nega fail-closed sem mutar nenhum.
function canInstallSanitized(
  req: Request,
  key: 'body' | 'query' | 'params',
  raw: unknown,
  sanitized: unknown,
): boolean {
  let obj: object | null = req;
  let descriptor: PropertyDescriptor | undefined;
  let own = false;
  while (obj !== null) {
    descriptor = Object.getOwnPropertyDescriptor(obj, key);
    if (descriptor) {
      own = obj === req;
      break;
    }
    obj = Object.getPrototypeOf(obj);
  }
  if (descriptor && ('get' in descriptor || 'set' in descriptor)) {
    // Accessor: o sanitizado entra como propriedade própria (FIX-AUTH-120).
    return own ? Boolean(descriptor.configurable) : Object.isExtensible(req);
  }
  if (key === 'query' && raw !== null && typeof raw === 'object') {
    // Query sem accessor é sanitizada in-place, preservando a
    // identidade que o Express entrega ao handler.
    const queryObj = raw as Record<string, unknown>;
    const sanitizedObj = sanitized as Record<string, unknown>;
    const remaining = Object.getOwnPropertyNames(queryObj);
    const sanitizedKeys = Object.keys(sanitizedObj);
    // Já idêntica ao sanitizado: a conferência pós-instalação passa
    // mesmo sem conseguir apagar/definir (ex.: query congelada limpa).
    if (
      Object.getOwnPropertySymbols(queryObj).length === 0 &&
      remaining.length === sanitizedKeys.length &&
      sanitizedKeys.every((name) => queryObj[name] === sanitizedObj[name])
    ) {
      return true;
    }
    if (!Object.isExtensible(queryObj)) return false;
    return [...remaining, ...Object.getOwnPropertySymbols(queryObj)].every(
      (name) => Object.getOwnPropertyDescriptor(queryObj, name)?.configurable,
    );
  }
  if (!descriptor) return Object.isExtensible(req);
  return Boolean(descriptor.writable) && (own || Object.isExtensible(req));
}

/**
 * Defensive Middleware for Prototype Pollution and String Poisoning Prevention
 */
export const sanitizeRequest = (req: Request, _res: Response, next: NextFunction): void => {
  // Express 5 (body-parser 2.x) deixa `req.body` como `undefined` quando a requisição não tem
  // corpo (ou o Content-Type não é JSON) — o Express 4 entregava `{}`. Sem este default, qualquer
  // handler que faz `const { campo } = req.body` explode com TypeError e o errorHandler devolve
  // 500 em vez de 400 de validação (achado do fuzz Schemathesis, PR #567). Com `{}` o fluxo
  // normal de validação (Zod/guards) responde 400 com a lista de campos ausentes.
  try {
    // FIX-AUTH-120: cada segmento é lido uma única vez — getter em
    // req pode devolver objeto diferente a cada leitura.
    let rawBody: unknown = req.body;
    const rawQuery: unknown = req.query;
    const rawParams: unknown = req.params;
    // FIX-AUTH-123: o default `{}` também só entra depois da
    // pré-conferência de todos os segmentos — instalar antes deixava
    // a requisição mutada quando query/params negava.
    if (rawBody === undefined) {
      rawBody = {};
    }
    assertWellFormedInput(rawBody, 'body');
    assertWellFormedInput(rawQuery, 'query');
    // FIX-AUTH-105: params também varridos — NUL/surrogate solto em valor/chave de
    // path param (ex.: decode de %ED%A0%80) não chega ao handler/Prisma como 500.
    assertWellFormedInput(rawParams, 'params');
    assertWellFormedInput(req.body, 'body');
    assertWellFormedInput(req.query, 'query');
    assertWellFormedInput(req.params, 'params');
    const rawPath = req.originalUrl ?? req.url ?? '';
    if (typeof rawPath !== 'string') {
      throw new AppError('Parâmetro de caminho inválido.', 400);
    }
    const queryStart = rawPath.indexOf('?');
    if (ENCODED_NUL.test(queryStart === -1 ? rawPath : rawPath.slice(0, queryStart))) {
      throw new AppError('Parâmetro de caminho inválido (NUL).', 400);
    }
    // FIX-AUTH-117: sanitizar sem conferir o resultado não basta — em
    // query congelada/não-configurável o Reflect.delete/define falha em
    // silêncio e a chave proibida seguia para o handler com next() de
    // sucesso; atribuição a req congelado/setter que ignora também
    // lançava fora do try ou mantinha o objeto não sanitizado. Qualquer
    // divergência entre o sanitizado e o que ficou na requisição nega
    // fail-closed (400) em vez de seguir sem sanitizar.
    // FIX-AUTH-119: getter/Proxy pode devolver texto limpo na
    // varredura inicial e surrogate solto na leitura da sanitização
    // (TOCTOU entre assert e sanitize) — o sanitizado é reconferido
    // antes de entrar na requisição, senão o surrogate chegava ao
    // handler/Prisma como 500 apesar da varredura.
    // FIX-AUTH-123: todos os sanitizados são computados e a
    // instalabilidade de todos os segmentos é conferida antes de
    // mutar qualquer um — sem estado parcialmente sanitizado quando
    // um segmento posterior nega.
    type Segment = 'body' | 'query' | 'params';
    const installs: Array<{ key: Segment; raw: unknown; sanitized: unknown }> = [];
    const raws: Array<[Segment, unknown]> = [
      ['body', rawBody],
      ['query', rawQuery],
      ['params', rawParams],
    ];
    for (const [key, raw] of raws) {
      if (raw && typeof raw === 'object') {
        const sanitized = sanitizeValue(raw);
        assertWellFormedInput(sanitized, key);
        installs.push({ key, raw, sanitized });
      }
    }
    for (const { key, raw, sanitized } of installs) {
      if (!canInstallSanitized(req, key, raw, sanitized)) {
        throw new AppError(`Entrada inválida (${key} não sanitizável).`, 400);
      }
    }
    for (const { key, raw, sanitized } of installs) {
      if (hasAccessor(req, key)) {
        // Express 5: req.query é getter-only — instalar o sanitizado
        // como propriedade própria, senão o handler relê o getter.
        if (!installSanitized(req, key, sanitized)) {
          throw new AppError(`Entrada inválida (${key} não sanitizável).`, 400);
        }
        if (req[key] !== sanitized) {
          throw new AppError(`Entrada inválida (${key} não sanitizável).`, 400);
        }
      } else if (key === 'query') {
        const queryObj = raw as Record<string, unknown>;
        const sanitizedQuery = sanitized as Record<string, unknown>;
        // FIX-AUTH-118: Object.keys só enxerga enumeráveis — chave
        // proibida/com NUL não-enumerável ou Symbol sobrevivia à
        // sanitização in-place e à conferência, seguindo ao handler.
        // Apagar e conferir todas as propriedades próprias.
        for (const name of Object.getOwnPropertyNames(queryObj)) {
          Reflect.deleteProperty(queryObj, name);
        }
        for (const name of Object.getOwnPropertySymbols(queryObj)) {
          Reflect.deleteProperty(queryObj, name);
        }
        for (const [name, value] of Object.entries(sanitizedQuery)) {
          Reflect.defineProperty(queryObj, name, {
            configurable: true,
            enumerable: true,
            value,
            writable: true,
          });
        }
        const remainingKeys = Object.getOwnPropertyNames(queryObj);
        const sanitizedKeys = Object.keys(sanitizedQuery);
        if (
          Object.getOwnPropertySymbols(queryObj).length !== 0 ||
          remainingKeys.length !== sanitizedKeys.length ||
          sanitizedKeys.some((name) => queryObj[name] !== sanitizedQuery[name])
        ) {
          throw new AppError('Entrada inválida (query não sanitizável).', 400);
        }
      } else {
        (req as unknown as Record<string, unknown>)[key] = sanitized;
        if (req[key] !== sanitized) {
          throw new AppError(`Entrada inválida (${key} não sanitizável).`, 400);
        }
      }
    }
  } catch (err) {
    next(
      err instanceof AppError
        ? err
        : new AppError('Entrada inválida (não sanitizável).', 400),
    );
    return;
  }
  next();
};
