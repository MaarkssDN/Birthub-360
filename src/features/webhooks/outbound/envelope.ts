/**
 * Validação do envelope antes de enfileirar/assinar (Lia 29, 4ª frente).
 *
 * Barreira final contra o erro mais caro do domínio: payload de um tenant
 * entregue no endpoint de outro (organizationId do envelope divergente do
 * tenant dono do endpoint), evento fora da assinatura do endpoint e corpo
 * acima do teto (payload gigante estoura receptor e fila). Falha fechado com
 * motivo nomeado, sem ecoar dado do payload na mensagem.
 */

export interface OutboundEnvelope {
  id?: unknown;
  type?: unknown;
  timestamp?: unknown;
  organizationId?: unknown;
  data?: unknown;
}

export interface OutboundEnvelopeResult {
  ok: boolean;
  reason?: string;
  bodyBytes?: number;
}

const DEFAULT_MAX_BODY_BYTES = 256 * 1024;

export function validateOutboundEnvelope(input: {
  envelope: OutboundEnvelope;
  expectedOrganizationId: string;
  subscribedEvents: readonly string[];
  maxBodyBytes?: number;
}): OutboundEnvelopeResult {
  const { envelope } = input;
  if (!envelope || typeof envelope !== 'object') return { ok: false, reason: 'envelope missing' };
  if (
    typeof input.expectedOrganizationId !== 'string' ||
    input.expectedOrganizationId.trim() === ''
  ) {
    return { ok: false, reason: 'expected organizationId missing' };
  }
  if (typeof envelope.id !== 'string' || envelope.id.trim() === '') {
    return { ok: false, reason: 'envelope id missing' };
  }
  if (typeof envelope.type !== 'string' || envelope.type.trim() === '') {
    return { ok: false, reason: 'envelope type missing' };
  }
  if (envelope.organizationId !== input.expectedOrganizationId) {
    return { ok: false, reason: 'envelope organizationId does not match endpoint tenant' };
  }
  const subscribed = input.subscribedEvents ?? [];
  if (!subscribed.includes('*') && !subscribed.includes(envelope.type)) {
    return { ok: false, reason: 'event type not subscribed by endpoint' };
  }
  if (typeof envelope.timestamp !== 'string' || Number.isNaN(Date.parse(envelope.timestamp))) {
    return { ok: false, reason: 'envelope timestamp invalid' };
  }
  let bodyBytes: number;
  try {
    bodyBytes = Buffer.byteLength(JSON.stringify(envelope), 'utf8');
  } catch {
    return { ok: false, reason: 'envelope is not JSON-serializable' };
  }
  const maxBodyBytes =
    typeof input.maxBodyBytes === 'number' &&
    Number.isFinite(input.maxBodyBytes) &&
    input.maxBodyBytes > 0
      ? Math.floor(input.maxBodyBytes)
      : DEFAULT_MAX_BODY_BYTES;
  if (bodyBytes > maxBodyBytes) {
    return { ok: false, reason: `envelope exceeds ${maxBodyBytes} bytes`, bodyBytes };
  }
  return { ok: true, bodyBytes };
}
