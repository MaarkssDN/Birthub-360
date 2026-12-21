/**
 * FIX-AUTH-2-20261215 (Nera 96) — gate server-side da troca de senha obrigatória.
 *
 * Antes, `mustChangePassword` só era imposto pela tela (ProtectedRoute/ChangePasswordGate)
 * e a flag podia ser limpa pelo próprio usuário via updateUser: quem recebia uma senha
 * temporária usava a API direto, sem trocar nada. Agora a flag é input:false, só o servidor
 * limpa após troca/reset comprovados, e `authenticateToken` usa este predicado para recusar
 * qualquer rota autenticada enquanto a troca estiver pendente (a troca em si roda em
 * /api/auth/change-password, que não passa por authenticateToken).
 */
export function isPasswordChangeRequired(
  user: { mustChangePassword?: boolean | null } | null | undefined,
): boolean {
  return user?.mustChangePassword === true;
}

export const MUST_CHANGE_PASSWORD_ERROR = {
  success: false,
  error: 'Troca de senha obrigatória. Defina uma nova senha para continuar.',
  code: 'MUST_CHANGE_PASSWORD',
} as const;
