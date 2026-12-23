/**
 * Schema mínimo da config persistida de conexão CRM externa.
 *
 * A config é JSON cifrado em repouso e antes era só `JSON.parse` com cast:
 * forma inválida (array/string/null, credencial ausente ou de tipo errado)
 * chegava ao provider, que chamava a API sem credencial utilizável e o 401
 * resultante virava "credenciais inválidas" (400) — defeito de configuração
 * mascarado como recusa de credencial. Aqui a forma é conferida antes da
 * chamada: inválida => `null` (caller responde `invalid_config` → 422),
 * sem ecoar valor algum da config (segredo/tenant nunca saem daqui).
 */

import type { CrmConnectionConfig } from './CrmProvider.js';

/** Campos conhecidos da config; se presentes, precisam ser string. */
const STRING_FIELDS = [
  'accessToken',
  'refreshToken',
  'expiresAt',
  'apiKey',
  'domain',
  'boardId',
  'pipelineId',
] as const;

/**
 * Credencial exigida por provider, conforme o que cada um realmente usa:
 * HubSpot só lê `accessToken`; Pipedrive aceita `apiKey` ou `accessToken`;
 * RD Station e Monday aceitam `accessToken` ou `apiKey` (nessa ordem).
 * Provider desconhecido não tem schema: retorna `null`.
 */
const REQUIRED_CREDENTIAL: Record<string, readonly (keyof CrmConnectionConfig)[]> = {
  hubspot: ['accessToken'],
  pipedrive: ['apiKey', 'accessToken'],
  rdstation: ['accessToken', 'apiKey'],
  monday: ['apiKey', 'accessToken'],
};

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Valida a forma da config já parseada para o provider dado.
 * Retorna a config tipada ou `null` se a forma for inválida.
 * Campos desconhecidos são ignorados (compatibilidade futura);
 * campo conhecido com tipo errado invalida a config inteira.
 */
export function parseCrmConnectionConfig(
  providerKey: string,
  raw: unknown,
): CrmConnectionConfig | null {
  const required = REQUIRED_CREDENTIAL[providerKey];
  if (!required) return null;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;

  const record = raw as Record<string, unknown>;
  const config: CrmConnectionConfig = {};
  for (const field of STRING_FIELDS) {
    const value = record[field];
    if (value === undefined) continue;
    if (typeof value !== 'string') return null;
    config[field] = value;
  }

  if (!required.some((field) => isNonEmptyString(config[field]))) return null;
  return config;
}
