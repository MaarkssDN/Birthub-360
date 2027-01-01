/**
 * DEM-20261211-005 — `User.mustChangePassword` aplicado no SERVIDOR.
 *
 * Antes, a flag só era respeitada pelo frontend (ProtectedRoute/ChangePasswordGate): quem chamava
 * a API direto (curl) com a senha temporária operava normalmente sem nunca trocá-la, e o próprio
 * usuário podia limpar a flag via `updateUser` (o campo era `input: true`). Agora:
 *  - `authenticateToken` bloqueia a API enquanto a flag estiver ativa (este módulo decide);
 *  - o campo é `input: false` em src/lib/auth.ts — só é limpo pelo hook de `/change-password`.
 */

export const PASSWORD_CHANGE_REQUIRED_CODE = 'PASSWORD_CHANGE_REQUIRED';

export const PASSWORD_CHANGE_REQUIRED_MESSAGE =
  'Troca de senha obrigatória: defina uma nova senha antes de usar a plataforma.';

// Troca de senha, sign-out e get-session são rotas do Better Auth (/api/auth/*), que não passam
// por authenticateToken — a lista existe para o caso de um mount futuro as colocar atrás dele e
// para deixar o contrato explícito: só estas ações ficam liberadas enquanto a flag está ativa.
const ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED: ReadonlySet<string> = new Set([
  '/api/auth/change-password',
  '/api/auth/sign-out',
  '/api/auth/get-session',
]);

function normalizePath(rawUrl: string): string {
  const withoutQuery = rawUrl.split('?')[0] ?? '';
  const trimmed = withoutQuery.length > 1 ? withoutQuery.replace(/\/+$/, '') : withoutQuery;
  return trimmed.toLowerCase();
}

/** Retorna true (bloqueia acesso) para `true`, `'true'` ou `1`; demais valores liberam o caminho normal. */
export function isPasswordChangeRequired(mustChangePassword: unknown): boolean {
  return mustChangePassword === true || mustChangePassword === 'true' || mustChangePassword === 1;
}

export function isAllowedWhilePasswordChangeRequired(rawUrl: string): boolean {
  return ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED.has(normalizePath(rawUrl));
}
