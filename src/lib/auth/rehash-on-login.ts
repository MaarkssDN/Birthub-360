import { hashPasswordArgon2id, isArgon2idHash } from './password-hash.js';

/**
 * DEM-20261211-012 (a) — rehash-on-login scrypt → Argon2id.
 *
 * Contas criadas antes da troca do KDF (ou por team.service/scripts, que usavam o `hashPassword`
 * scrypt default do Better Auth) continuam com hash legado `<salt_hex>:<key_hex>` em
 * `Account.password`. `verifyPasswordHash` aceita esse formato de forma transparente, então essas
 * contas nunca migravam sozinhas. Aqui, depois de um login por e-mail/senha BEM-SUCEDIDO (único
 * momento em que temos a senha em claro e já sabemos que ela confere), o hash legado é trocado
 * por Argon2id.
 *
 * Regras:
 *  - só a conta `credential` do usuário; hash já Argon2id não é tocado;
 *  - compare-and-swap (`where: { id, password: <hash antigo> }`): se a senha mudou entre a
 *    leitura e a escrita (reset/troca concorrente), nada é sobrescrito;
 *  - nunca lança: falha no rehash não pode derrubar um login que já deu certo — só registra
 *    aviso (sem senha nem hash no log).
 */

export type RehashOutcome =
  | 'rehashed'
  | 'already-argon2id'
  | 'no-credential-account'
  | 'invalid-input'
  | 'concurrent-change'
  | 'error';

export interface RehashDeps {
  findCredentialAccount(userId: string): Promise<{ id: string; password: string | null } | null>;
  /** Atualiza só se o hash persistido ainda for `expectedHash`. Retorna quantas linhas mudaram. */
  replacePasswordHash(input: {
    accountId: string;
    expectedHash: string;
    newHash: string;
  }): Promise<number>;
  hash?: (password: string) => Promise<string>;
  onError?: (error: unknown) => void;
}

export async function rehashLegacyPasswordOnLogin(
  input: { userId: string | null | undefined; password: unknown },
  deps: RehashDeps,
): Promise<RehashOutcome> {
  const { userId, password } = input;
  if (!userId || typeof password !== 'string' || password.length === 0) {
    return 'invalid-input';
  }

  try {
    const account = await deps.findCredentialAccount(userId);
    if (!account?.password) return 'no-credential-account';
    if (isArgon2idHash(account.password)) return 'already-argon2id';

    const newHash = await (deps.hash ?? hashPasswordArgon2id)(password);
    const changed = await deps.replacePasswordHash({
      accountId: account.id,
      expectedHash: account.password,
      newHash,
    });
    return changed > 0 ? 'rehashed' : 'concurrent-change';
  } catch (error) {
    deps.onError?.(error);
    return 'error';
  }
}
