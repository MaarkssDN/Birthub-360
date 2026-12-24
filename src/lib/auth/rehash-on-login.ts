import { hashPasswordArgon2id, needsPasswordRehash } from './password-hash.js';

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
  // FIX-AUTH-82: entrada/deps fora da forma quebravam o contrato "nunca
  // lança" justamente após o login aceito — input null lançava no
  // destructure, userId não-string (array/objeto com toString de contexto
  // parcial) coagia na consulta, e deps null lançava de novo no onError do
  // catch. Entrada malformada é 'invalid-input' sem consultar; deps sem as
  // funções é 'error' sem lançar. Id/senha válidos seguem como antes.
  if (!input || typeof input !== 'object') return 'invalid-input';
  const { userId, password } = input;
  if (
    typeof userId !== 'string' ||
    userId.trim().length === 0 ||
    typeof password !== 'string' ||
    password.length === 0
  ) {
    return 'invalid-input';
  }
  if (
    !deps ||
    typeof deps !== 'object' ||
    typeof deps.findCredentialAccount !== 'function' ||
    typeof deps.replacePasswordHash !== 'function' ||
    (deps.hash !== undefined && typeof deps.hash !== 'function')
  ) {
    return 'error';
  }

  try {
    const account = await deps.findCredentialAccount(userId);
    if (!account?.password) return 'no-credential-account';
    // FIX-AUTH-82: conta fora da forma (id em branco/não-string, password
    // não-string de adapter desserializado) não pode virar CAS — gravar
    // sobre registro malformado ou coagir expectedHash esconde corrupção.
    // É 'error' com aviso, credencial intacta, login mantido.
    if (
      typeof account.id !== 'string' ||
      account.id.trim().length === 0 ||
      typeof account.password !== 'string'
    ) {
      throw new Error('rehash-on-login: conta de credencial malformada.');
    }
    // FIX-AUTH-63: Argon2id fraco/malformado também migra (ver needsPasswordRehash).
    if (!needsPasswordRehash(account.password)) return 'already-argon2id';

    const newHash = await (deps.hash ?? hashPasswordArgon2id)(password);
    // FIX-AUTH-72: nunca gravar hash novo inválido/fraco por cima da
    // credencial vigente. A função de hash é injetável (deps.hash) e uma
    // falha silenciosa dela (retorno vazio, formato legado, Argon2id abaixo
    // dos parâmetros vigentes — FIX-AUTH-63 — ou não-string) era gravada
    // via CAS e devolvia 'rehashed': a conta ficava com verificador vazio/
    // fraco e o login seguinte quebrava ou rebaixava o KDF. Hash novo só
    // entra se ele mesmo não precisar de rehash; senão é 'error' e a
    // credencial antiga, que acabou de conferir, fica intacta.
    if (typeof newHash !== 'string' || needsPasswordRehash(newHash)) {
      throw new Error('rehash-on-login: hash novo inválido ou abaixo dos parâmetros vigentes.');
    }
    const changed = await deps.replacePasswordHash({
      accountId: account.id,
      expectedHash: account.password,
      newHash,
    });
    // FIX-AUTH-82: contagem malformada ('1' coagia para 'rehashed', NaN
    // virava 'concurrent-change') não prova escrita nenhuma — é 'error'.
    if (!Number.isInteger(changed) || changed < 0) {
      throw new Error('rehash-on-login: contagem de linhas atualizadas malformada.');
    }
    return changed > 0 ? 'rehashed' : 'concurrent-change';
  } catch (error) {
    // FIX-AUTH-72: o aviso também não pode derrubar o login — um onError
    // que lança (logger quebrado) propagava para fora e quebrava o
    // contrato "nunca lança" deste módulo justamente no caminho de erro.
    try {
      deps.onError?.(error);
    } catch {
      // Sem canal de aviso restante: o login já deu certo e segue.
    }
    return 'error';
  }
}
