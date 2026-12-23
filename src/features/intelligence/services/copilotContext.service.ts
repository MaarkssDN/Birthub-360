/**
 * Contexto do copiloto comercial validado no servidor (AUDIT-COPILOTO-20261215).
 * Antes o contexto era só texto interpolado pelo cliente (`[Contexto: MANAGEMENT]`),
 * sem enum nem gate de papel: SDR/CLOSER invocavam missão de gestão livremente.
 */
export const COPILOT_CONTEXTS = ['CRM', 'PROSPECTING', 'MANAGEMENT'] as const;
export type CopilotContext = (typeof COPILOT_CONTEXTS)[number];

const MANAGEMENT_ROLES = new Set(['ADMIN', 'GESTOR']);

/** Resolve o contexto do campo estruturado ou do prefixo legado `[Contexto: X]`. */
export function resolveCopilotContext(
  context: CopilotContext | undefined,
  mission: string,
): CopilotContext | undefined {
  const match = /^\[Contexto:\s*(CRM|PROSPECTING|MANAGEMENT)\]/i.exec(mission.trim());
  const legacyContext = match ? (match[1].toUpperCase() as CopilotContext) : undefined;
  // MANAGEMENT é o contexto mais restritivo: campo estruturado CRM/PROSPECTING
  // não pode rebaixar um prefixo legado MANAGEMENT e furar o gate de papel.
  if (context === 'MANAGEMENT' || legacyContext === 'MANAGEMENT') return 'MANAGEMENT';
  return context ?? legacyContext;
}

export function canUseCopilotContext(
  role: string | undefined,
  context: CopilotContext | undefined,
): boolean {
  if (context !== 'MANAGEMENT') return true;
  return MANAGEMENT_ROLES.has((role ?? '').toUpperCase());
}
