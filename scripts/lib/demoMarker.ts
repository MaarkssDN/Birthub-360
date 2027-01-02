// Identificação visível e isolamento de dados de demonstração (B-06, Agente 14 — Bia).
//
// §25: dado fictício deve ser explicitamente identificado e isolado; nenhuma
// tela pode mostrar nome/título de demonstração como se fosse operação real.
// O marcador vai no próprio campo exibido (nome da organização, tradeName,
// nome do contato/usuário, título do lead), não só num campo interno que a
// tela não mostra — legalName marcado com tradeName limpo continuava
// apresentando a empresa demo como real nas listas.
//
// E-mails de demonstração usam o domínio reservado `.invalid` (RFC 2606):
// nunca entrega, nunca colide com domínio real e é reconhecível à primeira
// vista. Domínios `.internal` ou subdomínios do produto parecem reais.

export const DEMO_SYNTHETIC_MARKER = '[DEMO-SYNTHETIC]';

/** Prefixa o marcador uma única vez (idempotente). */
export function demoLabel(name: string): string {
  const trimmed = name.trim();
  return trimmed.startsWith(DEMO_SYNTHETIC_MARKER)
    ? trimmed
    : `${DEMO_SYNTHETIC_MARKER} ${trimmed}`;
}

export function isDemoLabelled(name: string | null | undefined): boolean {
  return typeof name === 'string' && name.trim().startsWith(DEMO_SYNTHETIC_MARKER);
}

/** E-mail fictício por construção: domínio reservado, nunca entregável. */
export function demoEmail(localPart: string): string {
  const local = localPart
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!local) {
    throw new Error('[B-06] demoEmail exige uma parte local não vazia.');
  }
  return `${local}@exemplo.invalid`;
}

export interface DemoOrgIsolationInput {
  organizationId: string;
  /** Usuários da organização além da conta de demonstração. */
  otherUserCount: number;
  /** Empresas da organização sem o marcador de demonstração. */
  nonDemoCompanyCount: number;
}

/**
 * Trava anti-mistura para seeds que populam uma organização já existente
 * (ex.: seed-video-demo): se a organização também abriga gente ou empresa
 * sem marcador demo, ela não é um tenant de demonstração isolado e o seed
 * recusa — fail-closed. A única liberação é confirmar explicitamente o ID
 * exato da organização em SEED_VIDEO_DEMO_CONFIRM_ORG_ID (valor genérico
 * como "1"/"true" ou o ID de outra organização não vale), para o operador
 * assumir a mistura de propósito, nunca por acidente.
 */
export function assertDemoOrgIsolated(
  input: DemoOrgIsolationInput,
  env: Record<string, string | undefined> = process.env,
): void {
  const mixed = input.otherUserCount > 0 || input.nonDemoCompanyCount > 0;
  if (!mixed) return;
  if (env.SEED_VIDEO_DEMO_CONFIRM_ORG_ID === input.organizationId) return;
  throw new Error(
    `[B-06] Organização ${input.organizationId} não é um tenant demo isolado: ` +
      `${input.otherUserCount} outro(s) usuário(s) e ` +
      `${input.nonDemoCompanyCount} empresa(s) sem marcador ${DEMO_SYNTHETIC_MARKER}. ` +
      'Seed de demonstração recusado para não misturar dado fictício com dado real. ' +
      'Se a mistura for intencional, defina ' +
      `SEED_VIDEO_DEMO_CONFIRM_ORG_ID=${input.organizationId}.`,
  );
}
