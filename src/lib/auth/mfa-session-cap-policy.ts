/**
 * ITEM-11-20261219 (Nera 96) — MFA ADMIN/GESTOR + teto absoluto de sessão:
 * PREPARAÇÃO atrás de flag desligada, decisão de Marcelo de 19/12/2026
 * 11:31 BRT ("preparar e testar antes de ativar"). ATIVAÇÃO NÃO AUTORIZADA
 * nesta frente: MFA_ENABLED e SESSION_ABSOLUTE_CAP_ENABLED nascem `false`,
 * nenhum fluxo de login/sessão importa este módulo ainda e, com as flags
 * desligadas, o comportamento é exatamente o vigente (sem MFA, renovação
 * deslizante de 7 dias a cada 24h sem teto — ver auth-policy.ts,
 * FIX-AUTH-15).
 *
 * O que esta preparação fixa para a ativação futura ser só ligar a flag
 * (após decisão posterior de Marcelo + G4/NYX):
 * - Papéis obrigados a MFA: ADMIN e GESTOR (decisão literal do item 11);
 *   CLOSER/SDR/VISUALIZADOR fora.
 * - Teto absoluto proposto: 30 dias desde a criação da sessão, independente
 *   da renovação deslizante. VALOR É PROPOSTA NÃO ATIVADA — a duração final
 *   é decisão de produto pendente; mudar aqui é decisão revisável.
 * - Semântica de expiração: sessão criada há >= teto está expirada por
 *   teto, mesmo que `expiresAt` deslizante ainda esteja no futuro.
 *
 * Fora desta preparação (depende da ativação): plugin twoFactor do Better
 * Auth, enrollment/TOTP, códigos de recuperação, migração de banco, UI e
 * enforcement no hook de sessão. Nada disso foi executado.
 */
import type { Role } from './authorization.js';

/** Flag de preparação: MFA desligado para todos até decisão de ativação. */
export const MFA_ENABLED = false;

/** Flag de preparação: teto absoluto desligado até decisão de ativação. */
export const SESSION_ABSOLUTE_CAP_ENABLED = false;

/** Papéis que a decisão do item 11 obriga a MFA quando ativado. */
export const MFA_REQUIRED_ROLES: readonly Role[] = ['ADMIN', 'GESTOR'];

/**
 * Teto absoluto proposto (30 dias). Proposta não ativada: a duração final
 * é decisão de produto pendente de Marcelo.
 */
export const SESSION_ABSOLUTE_CAP_SECONDS = 60 * 60 * 24 * 30;

export interface MfaSessionCapConfig {
  mfaEnabled: boolean;
  sessionAbsoluteCapEnabled: boolean;
  sessionAbsoluteCapSeconds: number;
}

/** Config vigente: tudo desligado (preparação, sem ativação). */
export const MFA_SESSION_CAP_CONFIG: MfaSessionCapConfig = {
  mfaEnabled: MFA_ENABLED,
  sessionAbsoluteCapEnabled: SESSION_ABSOLUTE_CAP_ENABLED,
  sessionAbsoluteCapSeconds: SESSION_ABSOLUTE_CAP_SECONDS,
};

/**
 * MFA é exigido deste papel? Com a flag desligada, nunca — comportamento
 * vigente preservado para ADMIN/GESTOR inclusive.
 */
export function isMfaRequired(
  role: Role,
  config: MfaSessionCapConfig = MFA_SESSION_CAP_CONFIG,
): boolean {
  if (!config.mfaEnabled) return false;
  return MFA_REQUIRED_ROLES.includes(role);
}

/**
 * A sessão estourou o teto absoluto? Com a flag desligada, nunca.
 * Fronteira: idade >= teto expira (criada exatamente há o teto já expirou).
 * Datas inválidas/futuras não expiram por teto (fail para o fluxo vigente,
 * que já trata expiração deslizante) — preparação não cria novo bloqueio
 * por dado estranho.
 */
export function isSessionPastAbsoluteCap(
  sessionCreatedAt: Date,
  now: Date,
  config: MfaSessionCapConfig = MFA_SESSION_CAP_CONFIG,
): boolean {
  if (!config.sessionAbsoluteCapEnabled) return false;
  const ageMs = now.getTime() - sessionCreatedAt.getTime();
  if (!Number.isFinite(ageMs) || ageMs < 0) return false;
  return ageMs >= config.sessionAbsoluteCapSeconds * 1000;
}
