/**
 * FIX-AUTH-3-20261215 (Nera 96) — registro atômico de falha de login.
 *
 * Antes (src/lib/auth.ts): lia `failedLoginAttempts`, somava 1 em memória e gravava —
 * tentativas paralelas liam o mesmo valor e se sobrescreviam, então um atacante
 * distribuído conseguia muito mais que MAX_FAILED_LOGIN_ATTEMPTS tentativas antes do
 * bloqueio. Agora o incremento é atômico no banco (`increment: 1`) e o bloqueio só é
 * gravado se ainda não houver bloqueio vigente (updateMany condicional), para tentativas
 * concorrentes não empurrarem `lockedUntil` para frente repetidamente.
 */
export interface LoginLockoutStore {
  incrementFailedAttempts(userId: string): Promise<{ failedLoginAttempts: number }>;
  lockIfNotLocked(userId: string, lockedUntil: Date, now: Date): Promise<number>;
}

export async function recordFailedLoginAttempt(
  store: LoginLockoutStore,
  userId: string,
  maxAttempts: number,
  lockoutDurationMs: number,
  now: Date = new Date(),
): Promise<{ attempts: number; locked: boolean }> {
  const { failedLoginAttempts } = await store.incrementFailedAttempts(userId);
  if (failedLoginAttempts < maxAttempts) {
    return { attempts: failedLoginAttempts, locked: false };
  }
  const lockedUntil = new Date(now.getTime() + lockoutDurationMs);
  const updated = await store.lockIfNotLocked(userId, lockedUntil, now);
  return { attempts: failedLoginAttempts, locked: updated > 0 };
}
