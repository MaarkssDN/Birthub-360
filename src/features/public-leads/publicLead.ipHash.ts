import { createHmac } from 'node:crypto';
import { cleanCopyText } from './publicLead.schema.js';

/**
 * Hash HMAC-SHA256 do IP do titular, com sal vindo de env (PUBLIC_LEAD_IP_HASH_SECRET).
 * Nunca devolve o IP em claro. Sem IP ou sem segredo, não há hash (nada é persistido).
 * Artefato de cópia (fullwidth/zero-width) casa a forma limpa: mesmo IP/segredo,
 * mesmo hash; só-invisível vale como ausente.
 */
export function hashClientIp(ip: string | undefined, secret: string | undefined): string | null {
  const trimmedIp = ip ? cleanCopyText(ip) : '';
  const trimmedSecret = secret ? cleanCopyText(secret) : '';
  if (!trimmedIp || !trimmedSecret) return null;
  return createHmac('sha256', trimmedSecret).update(trimmedIp).digest('hex');
}
