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

/**
 * FIX-AUTH-154 (C08/B-03, Nera 96): só a forma canônica de "sem troca
 * obrigatória" libera a API. Antes, apenas `true`/`'true'`/`1` bloqueavam:
 * a mesma flag registrada/desserializada como `'TRUE'`, `' true '`, `'1'`,
 * `2`, `[]` ou `{}` liberava o caminho normal com a senha temporária —
 * fail-open divergente do contrato declarado no teste ("só falsy real
 * libera") e da semântica fail-closed das FIX-AUTH-57/73 (lockout).
 * Liberam somente `false`, `null`/`undefined` (usuário legado sem a
 * propriedade) e as serializações canônicas de falso `0`/`'0'`/`'false'`
 * (caixa/espaços normalizados); qualquer outro valor é troca obrigatória
 * registrada fora da forma e bloqueia até a troca real limpar a flag.
 */
export function isPasswordChangeRequired(mustChangePassword: unknown): boolean {
  if (
    mustChangePassword === false ||
    mustChangePassword === null ||
    mustChangePassword === undefined ||
    mustChangePassword === 0
  ) {
    return false;
  }
  if (typeof mustChangePassword === 'string') {
    const normalized = mustChangePassword.trim().toLowerCase();
    return normalized !== 'false' && normalized !== '0';
  }
  return true;
}

export function isAllowedWhilePasswordChangeRequired(rawUrl: unknown): boolean {
  // FIX-AUTH-154: URL fora da forma string lançava TypeError no gate
  // (500 em vez da negação) — malformado nunca está na allowlist.
  if (typeof rawUrl !== 'string') return false;
  return ALLOWED_WHILE_PASSWORD_CHANGE_REQUIRED.has(normalizePath(rawUrl));
}
