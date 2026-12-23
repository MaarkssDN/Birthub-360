import { env } from '../../../../config/env.js';
import { prisma } from '../../../../lib/prisma.js';
import { normalizeWebhookUrl } from './client.js';

/** Forma estrita ou null (fail-closed): credencial malformada nunca é devolvida p/ uso. */
function strictWebhookUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    return normalizeWebhookUrl(raw);
  } catch {
    return null;
  }
}

export interface BitrixSettings {
  webhookUrl: string | null;
  enabled: boolean;
  /**
   * PEND-170: true quando a organização tem MAIS DE UMA conexão Bitrix24. Nesse caso
   * `webhookUrl` vem `null` (fail-closed) — devolver a URL de qualquer portal arriscaria
   * sincronizar tasks/eventos no portal errado. Consumidores de escrita devem recusar ou
   * avisar, nunca assumir um portal.
   */
  ambiguousConnections?: boolean;
  /**
   * true só quando há webhookUrl inequívoca para chamar. `enabled` significa "há
   * configuração" (inclusive ambígua); consumidores de escrita devem exigir `usable`,
   * nunca só `enabled` — enabled=true + webhookUrl=null não é chamável.
   */
  usable: boolean;
}

/**
 * DEBT-0006: o webhook global via env só pode ser usado por organizações
 * explicitamente listadas em BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST. Antes o fallback
 * valia para qualquer tenant sem BitrixConnection — uma org podia acabar
 * sincronizando contra o portal Bitrix de outra (ou do operador). Allowlist vazia
 * ou ausente = fallback desligado (fail-closed).
 */
export function resolveGlobalBitrixWebhookUrl(organizationId: string): string | null {
  const url = env.BITRIX24_WEBHOOK_URL;
  if (!url) return null;
  const allowlist = (env.BITRIX24_WEBHOOK_URL_ORG_ALLOWLIST ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return allowlist.includes(organizationId) ? strictWebhookUrl(url) : null;
}

export async function getBitrixSettings(organizationId: string): Promise<BitrixSettings> {
  // PEND-170 (fail-closed): antes pegava a conexão mais recente (`createdAt desc`) — numa org
  // multi-portal, consumidores como universalTasksAndNotesTool gravavam tasks no portal
  // errado. Agora: 0 conexões → fallback de env (allowlist); 1 → ela; >1 → webhookUrl null
  // + `ambiguousConnections`, sem escolher portal nenhum.
  const connections = await prisma.bitrixConnection.findMany({
    where: { organizationId },
    select: { webhookUrl: true },
    take: 2,
  });

  const ambiguousConnections = connections.length > 1;
  const configuredUrl = ambiguousConnections
    ? null
    : (connections[0]?.webhookUrl ?? resolveGlobalBitrixWebhookUrl(organizationId));
  // Conexão única com credencial legada malformada: enabled (há configuração) mas
  // webhookUrl null/usable false — nunca entregar credencial fora da forma estrita.
  const webhookUrl = strictWebhookUrl(configuredUrl);

  return {
    webhookUrl,
    enabled: Boolean(configuredUrl) || ambiguousConnections,
    ambiguousConnections,
    usable: Boolean(webhookUrl),
  };
}
