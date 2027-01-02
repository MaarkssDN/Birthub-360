/**
 * Toque no push → rota de detalhe (84 Pia, Squad 80 — integração
 * sender/resolver sobre o payload do 68 Paco, PR draft #1573).
 *
 * O sender agora emite `data` SÓ com `{ kind, recordId, tenantId }`
 * (`toPushData` no plano de despacho). Este módulo é o lado do toque:
 *
 * - Data estruturado (qualquer uma das 3 chaves presente): valida pelo
 *   validador estrito do Paco. Tenant divergente bloqueia e tenant ausente invalida,
 *   ambos fail-closed com mensagem genérica, sem revelar recordId/kind/rota —
 *   mais estrito que o `resolvePushPayload` de #1572 (aceita tenant
 *   ausente); divergência registrada p/ G4 do 09 Silas consolidar.
 * - Data legado (só `deepLink`, push antigo já entregue): mapeia só as
 *   formas provadas (`crm?lead=` → lead, `crm?funnel=Negocio&lead=` → deal,
 *   `activities?activity=` → task) via `parseLegacyPushDeepLink`, com o
 *   tenant vindo da sessão, nunca da URL. Prefixo parecido (crm360),
 *   contacts/companies ou query com tenant/token/PII = inválido, sem
 *   chutar prefixo.
 * - Data misto (estruturado + deepLink/entity/entityId/notificationId/
 *   badge/phone/...): inválido. Não se escolhe "qual vale" — campo extra
 *   é exatamente o vazamento que o payload novo elimina.
 * - Data vazio (push genérico sem destino seguro, ex.: conversa cujo id
 *   seria phoneE164): inválido genérico com fallback `/app`; a tela abre
 *   o hub, nunca uma rota inventada nem com PII.
 *
 * Sem navegação aqui: devolve a resolução (rota ou bloqueio) para quem
 * monta o listener de toque decidir — mesmo contrato de #1572.
 */

import {
  parseLegacyPushDeepLink,
  validatePushDeepLinkPayload,
  type PushPayloadValidation,
} from './pushDeepLinkPayload.js';

const STRUCTURED_KEYS: ReadonlySet<string> = new Set(['kind', 'recordId', 'tenantId']);

/**
 * Resolve o `data` de um push tocado contra o tenant da sessão.
 * Entrada não confiável: não lança e não ecoa valores em erro/bloqueio.
 */
export function resolvePushTapData(
  data: unknown,
  sessionTenantId: string | null | undefined,
): PushPayloadValidation {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return validatePushDeepLinkPayload(data, sessionTenantId);
  }
  const record = data as Record<string, unknown>;
  const keys = Object.keys(record);

  const hasStructured = keys.some((key) => STRUCTURED_KEYS.has(key));
  if (hasStructured) {
    // Estruturado exige EXATAMENTE as 3 chaves: o validador do Paco rejeita
    // campo extra e tenant ausente/divergente (fail-closed genérico).
    return validatePushDeepLinkPayload(record, sessionTenantId);
  }

  if (keys.length === 1 && keys[0] === 'deepLink' && typeof record.deepLink === 'string') {
    return parseLegacyPushDeepLink(record.deepLink, sessionTenantId);
  }

  // Vazio, só legado parcial (entity/entityId) ou qualquer outra forma:
  // sem destino provado — inválido genérico, sem inventar rota.
  return validatePushDeepLinkPayload({}, sessionTenantId);
}
