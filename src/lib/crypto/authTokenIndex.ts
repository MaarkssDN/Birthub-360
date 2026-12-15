import { createHash, createHmac } from 'node:crypto';
import { env } from '../../config/env.js';
import { logger } from '../logger.js';

// Item 34b (Pietro 11 schema / Nera 96 auth / Vera 12 migrations) — índice cego dos tokens de
// autenticação do Better Auth. `session.token` é a chave de busca de toda requisição
// autenticada, então não pode ser simplesmente cifrado/hashado no campo: a busca passa a ser
// por `session.tokenHash` (HMAC-SHA256 determinístico, formato "h1:<base64url>") e a coluna
// `token` guarda o envelope cifrado `enc:v1:` (secretFields.ts) para preservar listSessions/
// revokeSession/rotação de chave — desenho completo em ITEM34B-PIETRO-DESENHO.md.
//
// Chave PRÓPRIA (AUTH_TOKEN_INDEX_KEY), separada de PII_BLIND_INDEX_KEY,
// CREDENTIALS_ENCRYPTION_KEY e BETTER_AUTH_SECRET: vazamento/rotação de uma não arrasta as
// outras. Custódia administrativa de Marcelo, responsável técnico Safira (decisão 2026-12-12);
// geração/instalação/rotação da chave definitiva de produção só com autorização específica.
// Separação de domínio por prefixo no HMAC: session e verification usam a mesma chave sem
// colidir entre si.
const ALGORITHM = 'sha256';
const SESSION_DOMAIN = 'session-token:v1:';
const VERIFICATION_DOMAIN = 'verification-identifier:v1:';

function resolveKey(raw: string | undefined, varName: string): Buffer | null {
  const candidate = raw?.trim();
  if (!candidate) return null;
  const key = Buffer.from(candidate, 'base64');
  // Base64 estrito de exatamente 32 bytes: Buffer.from tolera lixo, então confere o round-trip.
  if (key.length !== 32 || key.toString('base64') !== candidate) {
    throw new Error(
      `${varName} inválida — esperado base64 estrito de 32 bytes. Gere uma com \`openssl rand -base64 32\`.`,
    );
  }
  return key;
}

let cachedKey: Buffer | null = null;
let cachedPreviousKey: Buffer | null = null;
let previousResolved = false;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;
  const key = resolveKey(env.AUTH_TOKEN_INDEX_KEY, 'AUTH_TOKEN_INDEX_KEY');
  if (!key) {
    if (env.NODE_ENV === 'production') {
      // Fail-closed, mesma regra das demais chaves — o boot de produção já aborta antes
      // (config/env.ts); isto é a segunda trava, na primeira leitura.
      throw new Error(
        'AUTH_TOKEN_INDEX_KEY ausente em produção — obrigatória para o índice cego de sessões (item 34b). Gere uma com `openssl rand -base64 32` sob custódia autorizada.',
      );
    }
    logger.warn(
      '[authTokenIndex] AUTH_TOKEN_INDEX_KEY não configurada — usando chave fixa de desenvolvimento local. NUNCA use isso em produção (a trava de boot impede).',
    );
    cachedKey = createHash('sha256').update('insecure-dev-only-auth-token-index-key').digest();
    return cachedKey;
  }
  cachedKey = key;
  return key;
}

function getPreviousKey(): Buffer | null {
  if (!previousResolved) {
    previousResolved = true;
    cachedPreviousKey = resolveKey(
      env.AUTH_TOKEN_INDEX_KEY_PREVIOUS,
      'AUTH_TOKEN_INDEX_KEY_PREVIOUS',
    );
  }
  return cachedPreviousKey;
}

/** Exposto só para os testes poderem forçar a reavaliação da chave entre casos. */
export function _resetAuthTokenIndexKeyCacheForTests(): void {
  cachedKey = null;
  cachedPreviousKey = null;
  previousResolved = false;
}

function hmacWith(key: Buffer, domain: string, value: string): string {
  return `h1:${createHmac(ALGORITHM, key)
    .update(domain + value)
    .digest('base64url')}`;
}

/** Hash gravado em `session.tokenHash` (sempre com a chave atual). */
export function sessionTokenHash(token: string): string {
  return hmacWith(getKey(), SESSION_DOMAIN, token);
}

/**
 * Hashes aceitos na LEITURA: atual + anterior (grace period de rotação). Escrita sempre com
 * a atual (`sessionTokenHash`); re-hash em lote a partir do token decifrado encerra a janela.
 */
export function sessionTokenHashCandidates(token: string): string[] {
  const hashes = [sessionTokenHash(token)];
  const previous = getPreviousKey();
  if (previous) {
    const prevHash = hmacWith(previous, SESSION_DOMAIN, token);
    if (prevHash !== hashes[0]) hashes.push(prevHash);
  }
  return hashes;
}

/**
 * `verification.storeIdentifier` do Better Auth (auth.ts): identifier gravado como HMAC,
 * nunca em claro (o segredo do reset mora no identifier, não no value). O fallback de
 * leitura transformado→puro é nativo do Better Auth 1.7.14 também com hash customizado
 * (confirmado no dist: findVerificationValue/consumeVerificationValue tentam o identifier
 * puro quando storageOption !== 'plain') — janela legada ≤1h por expiração.
 */
export async function verificationIdentifierHash(identifier: string): Promise<string> {
  return hmacWith(getKey(), VERIFICATION_DOMAIN, identifier);
}
