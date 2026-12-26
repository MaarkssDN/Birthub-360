import type { NextFunction, Request, Response } from 'express';
import { ZodType, type ZodTypeAny } from 'zod';

export interface RequestValidationSchema {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

/**
 * Universal Request Validator Middleware (Zod)
 *
 * Supports both legacy single-schema validation on `req.body`:
 *   `validateRequest(myBodySchema)`
 *
 * And multi-segment schema validation across body, query and route params:
 *   `validateRequest({ body: myBodySchema, query: myQuerySchema, params: myParamSchema })`
 *
 * Sanitizes and replaces `req.body`, `req.query`, `req.params` with parsed/coerced values.
 */
// FIX-AUTH-112: `parseAsync` capturado na construção — trocar
// `schema.parseAsync` depois (monkey-patch na instância) antes fazia o
// middleware chamar a versão trocada e passar sem validar, apesar do
// snapshot congelado da FIX-AUTH-109.
// FIX-AUTH-113: nem a captura basta — monkey-patch/getter na instância
// antes da construção fazia capturar a versão permissiva.
// FIX-AUTH-114: conferir o nome também não basta — função permissiva
// chamada `_parseAsync` e bindada tem o mesmo nome `bound _parseAsync`
// do bound legítimo que o Zod instala preguiçosamente e passava na
// FIX-AUTH-113 sem validar nada. O parser é obtido pelo getter do
// protótipo (que instala o bound legítimo), ignorando qualquer
// `parseAsync` próprio da instância; próprio não-configurável que
// impeça a instalação falha na construção.
// FIX-AUTH-115: capturar o parser também não basta — trocar
// `schema.def.shape.campo` por schema permissivo (ou o próprio `def`,
// ou um check) depois da construção fazia o parser capturado validar
// com o schema trocado e passar sem validar o conferido. Congelar o
// grafo quebra o Zod (getter preguiçoso de `shape`, JIT e clone), então
// a identidade de def/shape/checks/options é registrada na construção
// e conferida a cada requisição; divergência nega fail-closed em vez
// de validar com schema nunca conferido. `_zod.run` fica fora: o JIT
// do Zod o substitui legitimamente no primeiro parse.
// FIX-AUTH-116: registrar só as chaves existentes também não basta —
// acrescentar chave nova ao shape após a construção (ex.:
// `shape.admin = z.any().optional()`) não divergia de nenhuma entrada
// registrada e o campo nunca conferido entrava no body validado; idem
// item novo em array (checks/options) e chave nova em def/objeto
// plano. O conjunto de chaves e o comprimento dos arrays também são
// registrados e conferidos.
type SegmentParser = (data: unknown) => Promise<unknown>;

const KEYS = Symbol('validateRequest.keys');

type IntegrityEntry = readonly [object, string | number | typeof KEYS, unknown];

const collectIntegrity = (schema: ZodTypeAny): IntegrityEntry[] => {
  const entries: IntegrityEntry[] = [];
  const seen = new Set<object>();
  const visitValue = (value: unknown): void => {
    if (Array.isArray(value)) {
      if (seen.has(value)) return;
      seen.add(value);
      entries.push([value, 'length', value.length]);
      value.forEach((item, index) => {
        entries.push([value, index, item]);
        visitValue(item);
      });
    } else if (value instanceof ZodType) {
      visitSchema(value);
    } else if (
      value !== null &&
      typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype ||
        Object.getPrototypeOf(value) === null)
    ) {
      if (seen.has(value)) return;
      seen.add(value);
      entries.push([value, KEYS, Object.keys(value).join('\0')]);
      for (const [key, item] of Object.entries(value)) {
        entries.push([value, key, item]);
        visitValue(item);
      }
    }
  };
  const visitSchema = (node: ZodTypeAny): void => {
    if (seen.has(node)) return;
    seen.add(node);
    const def = (node as unknown as { def?: Record<string, unknown> }).def;
    entries.push([node, 'def', def]);
    if (!def || typeof def !== 'object') return;
    entries.push([def, KEYS, Object.keys(def).join('\0')]);
    // Materializa o getter preguiçoso de `shape` antes de registrar.
    const shape = def.shape as Record<string, unknown> | undefined;
    entries.push([def, 'shape', shape]);
    if (shape && typeof shape === 'object') {
      entries.push([shape, KEYS, Object.keys(shape).join('\0')]);
      for (const [key, child] of Object.entries(shape)) {
        entries.push([shape, key, child]);
        visitValue(child);
      }
    }
    for (const [key, value] of Object.entries(def)) {
      // 'defaultValue' é getter preguiçoso do Zod (.default): identidade
      // muda a cada leitura, como 'shape' acima; não registrar.
      if (key === 'shape' || key === 'defaultValue') continue;
      entries.push([def, key, value]);
      visitValue(value);
    }
  };
  visitSchema(schema);
  return entries;
};

const assertIntegrity = (entries: IntegrityEntry[]): void => {
  for (const [owner, key, expected] of entries) {
    let actual: unknown;
    try {
      actual = key === KEYS ? Object.keys(owner).join('\0') : (owner as Record<string | number, unknown>)[key];
    } catch {
      actual = undefined;
    }
    if (actual !== expected) {
      throw new TypeError(
        `validateRequest: schema alterado após a construção (${key === KEYS ? 'keys' : String(key)}); validação recusada.`,
      );
    }
  }
};

// FIX-AUTH-121: segmento atrás de accessor em `req` (o `req.query`
// getter-only do Express 5 devolve objeto novo a cada leitura) fazia o
// fallback in-place apagar/atribuir em objetos efêmeros — o middleware
// chamava next() de sucesso e o handler relia o getter com o valor cru
// (sem coerção, sem strip, sem default do schema). Setter que ignora a
// atribuição em body/params idem. O validado é instalado como
// propriedade própria de `req` e a identidade é conferida; objeto
// estável atrás de accessor não-configurável ainda aceita mutação
// in-place conferida; divergência nega fail-closed.
function hasAccessor(req: Request, key: 'body' | 'query' | 'params'): boolean {
  let obj: object | null = req;
  while (obj !== null) {
    const descriptor = Object.getOwnPropertyDescriptor(obj, key);
    if (descriptor) return 'get' in descriptor || 'set' in descriptor;
    obj = Object.getPrototypeOf(obj);
  }
  return false;
}

// FIX-AUTH-122: validar tudo antes de mutar (FIX-AUTH-107) não basta
// se a instalação falha no meio — params já instalado/coagido ficava
// na requisição quando query/body não podia ser instalado (getter
// não-configurável devolvendo objeto novo), e error handler/retry
// enxergava estado parcialmente validado. A instalabilidade de todos
// os segmentos é conferida antes de instalar qualquer um; segmento
// impossível nega fail-closed sem mutar nenhum.
function canInstallInPlace(
  req: Request,
  key: 'body' | 'query' | 'params',
  current: unknown,
  parsed: unknown,
): boolean {
  const target = req as unknown as Record<string, unknown>;
  if (
    current === null ||
    typeof current !== 'object' ||
    Array.isArray(current) ||
    target[key] !== current ||
    parsed === null ||
    typeof parsed !== 'object' ||
    Array.isArray(parsed)
  ) {
    return false;
  }
  const currentObj = current as Record<string, unknown>;
  const parsedObj = parsed as Record<string, unknown>;
  const parsedKeys = Object.keys(parsedObj);
  const remaining = Object.getOwnPropertyNames(currentObj);
  // Já idêntico ao validado: a conferência de installParsed passa
  // mesmo sem conseguir apagar/definir (ex.: objeto congelado).
  if (
    Object.getOwnPropertySymbols(currentObj).length === 0 &&
    remaining.length === parsedKeys.length &&
    parsedKeys.every((name) => currentObj[name] === parsedObj[name])
  ) {
    return true;
  }
  if (!Object.isExtensible(currentObj)) return false;
  return [...remaining, ...Object.getOwnPropertySymbols(currentObj)].every(
    (name) => Object.getOwnPropertyDescriptor(currentObj, name)?.configurable,
  );
}

function canInstall(
  req: Request,
  key: 'body' | 'query' | 'params',
  parsed: unknown,
): boolean {
  const target = req as unknown as Record<string, unknown>;
  let current: unknown;
  try {
    current = target[key];
  } catch {
    return false;
  }
  if (current === parsed) return true;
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
  if (!descriptor) return Object.isExtensible(req);
  if ('get' in descriptor || 'set' in descriptor) {
    if (own ? descriptor.configurable : Object.isExtensible(req)) return true;
  } else if (descriptor.writable && (own || Object.isExtensible(req))) {
    return true;
  }
  return canInstallInPlace(req, key, current, parsed);
}

function installParsed(
  req: Request,
  key: 'body' | 'query' | 'params',
  parsed: unknown,
): void {
  const target = req as unknown as Record<string, unknown>;
  if (hasAccessor(req, key)) {
    Reflect.defineProperty(req, key, {
      configurable: true,
      enumerable: true,
      value: parsed,
      writable: true,
    });
  } else {
    try {
      target[key] = parsed;
    } catch {
      // conferência de identidade abaixo decide
    }
  }
  if (target[key] === parsed) return;
  // Accessor não-configurável: só resta mutar in-place, e só vale se o
  // objeto for estável (mesma identidade em leituras repetidas) — objeto
  // novo a cada leitura tornaria a mutação efêmera.
  const current = target[key];
  if (
    current !== null &&
    typeof current === 'object' &&
    !Array.isArray(current) &&
    target[key] === current &&
    parsed !== null &&
    typeof parsed === 'object' &&
    !Array.isArray(parsed)
  ) {
    const currentObj = current as Record<string, unknown>;
    const parsedObj = parsed as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(currentObj)) {
      Reflect.deleteProperty(currentObj, name);
    }
    for (const symbol of Object.getOwnPropertySymbols(currentObj)) {
      Reflect.deleteProperty(currentObj, symbol);
    }
    for (const [name, value] of Object.entries(parsedObj)) {
      Reflect.defineProperty(currentObj, name, {
        configurable: true,
        enumerable: true,
        value,
        writable: true,
      });
    }
    const remaining = Object.getOwnPropertyNames(currentObj);
    const parsedKeys = Object.keys(parsedObj);
    if (
      Object.getOwnPropertySymbols(currentObj).length === 0 &&
      remaining.length === parsedKeys.length &&
      parsedKeys.every((name) => currentObj[name] === parsedObj[name]) &&
      target[key] === current
    ) {
      return;
    }
  }
  throw new TypeError(
    `validateRequest: segmento "${key}" validado não pôde ser instalado na requisição; validação recusada.`,
  );
}

const captureParser = (schema: ZodTypeAny): SegmentParser => {
  let proto: object | null = Object.getPrototypeOf(schema);
  let descriptor: PropertyDescriptor | undefined;
  descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'parseAsync') : undefined; while (proto && !descriptor) {
    proto = Object.getPrototypeOf(proto); descriptor = proto ? Object.getOwnPropertyDescriptor(proto, 'parseAsync') : undefined;
  }
  let parseAsync: unknown;
  try {
    // Sem getter preguiçoso no protótipo, `parseAsync` próprio só pode
    // ser patch na instância — não capturar.
    parseAsync = descriptor?.get
      ? descriptor.get.call(schema)
      : Object.getOwnPropertyDescriptor(schema, 'parseAsync')
        ? undefined
        : schema.parseAsync;
  } catch {
    parseAsync = undefined;
  }
  if (typeof parseAsync !== 'function') {
    throw new TypeError(
      'validateRequest: informe um schema Zod ou { body?, query?, params? } com schemas Zod.',
    );
  }
  const parser = parseAsync as SegmentParser;
  // O 1º parse aquece o JIT do Zod e pode materializar entradas
  // internas do def (ex.: transform/pipe); recapturar a integridade
  // após esse parse evita falso positivo sem afrouxar a conferência:
  // adulteração antes do 1º parse e depois dele segue detectada.
  let integrity = collectIntegrity(schema);
  let jitWarmed = false;
  // Registro de rotas/OpenAPI no startup pode materializar entradas
  // internas do schema após a construção; recapturar no próximo tick
  // (antes de requisições) evita falso positivo. Adulteração síncrona
  // logo após construir e qualquer uma posterior seguem detectadas.
  setTimeout(() => {
    if (!jitWarmed) integrity = collectIntegrity(schema);
  }, 0);
  return async (data: unknown) => {
    assertIntegrity(integrity);
    try {
      return await parser.call(schema, data);
    } finally {
      if (!jitWarmed) {
        jitWarmed = true;
        integrity = collectIntegrity(schema);
      }
    }
  };
};

export const validateRequest = (schemaOrConfig: ZodTypeAny | RequestValidationSchema) => {
  // FIX-AUTH-106: configuração inválida falha na construção (boot), nunca por
  // requisição — config vazia, chave desconhecida (ex.: `boddy`) ou segmento
  // não-Zod antes passavam sem validar nada (fail-open silencioso).
  const segments = ['body', 'query', 'params'] as const;
  let snapshot: RequestValidationSchema | null = null;
  if (!isZodSchema(schemaOrConfig)) {
    const config = schemaOrConfig as RequestValidationSchema | null | undefined;
    const keys =
      config !== null && typeof config === 'object' && !Array.isArray(config)
        ? Object.keys(config)
        : null;
    // FIX-AUTH-111: lê cada segmento uma única vez e valida o próprio
    // snapshot — getter na config antes devolvia schema válido nas
    // leituras da conferência e schema permissivo/`undefined` na
    // releitura do snapshot (TOCTOU), desligando a validação conferida.
    snapshot =
      keys === null
        ? null
        : Object.freeze({
            body: config?.body,
            query: config?.query,
            params: config?.params,
          });
    if (
      keys === null ||
      snapshot === null ||
      keys.length === 0 ||
      // FIX-AUTH-108: `{ body: undefined }` tinha chave conhecida mas nenhum
      // segmento definido — passava na construção e não validava nada.
      segments.every((segment) => snapshot?.[segment] === undefined) ||
      keys.some((key) => !(segments as readonly string[]).includes(key)) ||
      segments.some(
        (segment) => snapshot?.[segment] !== undefined && !isZodSchema(snapshot[segment]),
      )
    ) {
      throw new TypeError(
        'validateRequest: informe um schema Zod ou { body?, query?, params? } com schemas Zod.',
      );
    }
  }
  // FIX-AUTH-109: congela os segmentos validados na construção — mutar o
  // objeto de config depois (ex.: `config.body = undefined` ou trocar por
  // schema permissivo) antes fazia o middleware passar sem validar nada
  // ou validar com schema nunca conferido, apesar do fail-closed acima.
  const parsers: Record<'body' | 'query' | 'params', SegmentParser | undefined> =
    snapshot === null
      ? { body: captureParser(schemaOrConfig as ZodTypeAny), query: undefined, params: undefined }
      : {
          body: snapshot.body ? captureParser(snapshot.body) : undefined,
          query: snapshot.query ? captureParser(snapshot.query) : undefined,
          params: snapshot.params ? captureParser(snapshot.params) : undefined,
        };
  const single = snapshot === null;
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      if (single) {
        installParsed(req, 'body', await parsers.body!(req.body));
      } else {
        const config = parsers;
        // FIX-AUTH-107: valida todos os segmentos antes de mutar a
        // requisição — antes params/query já coagidos ficavam no req
        // quando um segmento posterior falhava, e error handler/retry
        // enxergava estado parcialmente validado.
        const parsedParams = config.params ? ((await config.params(req.params)) as any) : undefined;
        const parsedQuery = config.query ? ((await config.query(req.query)) as any) : undefined;
        const parsedBody = config.body ? await config.body(req.body) : undefined;
        const installs: Array<['body' | 'query' | 'params', unknown]> = [];
        if (config.params) installs.push(['params', parsedParams]);
        if (config.query) installs.push(['query', parsedQuery]);
        if (config.body) installs.push(['body', parsedBody]);
        // FIX-AUTH-122: nenhum segmento é instalado se outro não
        // puder ser — sem mutação parcial na falha de instalação.
        for (const [key, parsed] of installs) {
          if (!canInstall(req, key, parsed)) {
            throw new TypeError(
              `validateRequest: segmento "${key}" validado não pôde ser instalado na requisição; validação recusada.`,
            );
          }
        }
        for (const [key, parsed] of installs) {
          installParsed(req, key, parsed);
        }
      }
      next();
    } catch (error: unknown) {
      next(error);
    }
  };
};

function isZodSchema(target: unknown): target is ZodTypeAny {
  // FIX-AUTH-106: presença da chave não basta — `{ parseAsync: 'x' }` forjado
  // era aceito como schema e só explodia por requisição (500).
  // FIX-AUTH-110: duck-typing também não basta — forjado com funções
  // (`parseAsync: async (v) => v`) passava e não validava nada; só
  // instância real de ZodType é schema.
  return target instanceof ZodType;
}
