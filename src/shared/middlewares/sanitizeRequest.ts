import type { NextFunction, Request, Response } from 'express';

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
