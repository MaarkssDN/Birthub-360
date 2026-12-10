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
 * Defensive Middleware for Prototype Pollution and String Poisoning Prevention
 */
export const sanitizeRequest = (req: Request, _res: Response, next: NextFunction): void => {
  // Express 5 (body-parser 2.x) deixa `req.body` como `undefined` quando a requisição não tem
  // corpo (ou o Content-Type não é JSON) — o Express 4 entregava `{}`. Sem este default, qualquer
  // handler que faz `const { campo } = req.body` explode com TypeError e o errorHandler devolve
  // 500 em vez de 400 de validação (achado do fuzz Schemathesis, PR #567). Com `{}` o fluxo
  // normal de validação (Zod/guards) responde 400 com a lista de campos ausentes.
  if (req.body === undefined) {
    req.body = {};
  }
  try {
    assertWellFormedInput(req.body, 'body');
    assertWellFormedInput(req.query, 'query');
    const rawPath = req.originalUrl ?? req.url ?? '';
    const queryStart = rawPath.indexOf('?');
    if (ENCODED_NUL.test(queryStart === -1 ? rawPath : rawPath.slice(0, queryStart))) {
      throw new AppError('Parâmetro de caminho inválido (NUL).', 400);
    }
  } catch (err) {
    next(err);
    return;
  }
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeValue(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    // Express 5: req.query é getter-only — sanitizar in-place
    const sanitizedQuery = sanitizeValue(req.query) as Record<string, unknown>;
    const queryObj = req.query as Record<string, unknown>;
    for (const key of Object.keys(queryObj)) {
      Reflect.deleteProperty(queryObj, key);
    }
    for (const [key, value] of Object.entries(sanitizedQuery)) {
      Reflect.defineProperty(queryObj, key, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
      });
    }
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeValue(req.params) as any;
  }
  next();
};
