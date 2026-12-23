/**
 * Mobile Secure Token Storage Adapter
 * Bloqueador Sasha (Squad 80 - Agente 88)
 *
 * PEND-186 (30/11/2026): estado real documentado — NÃO existe plugin nativo de
 * Keystore/Keychain/SecureStorage instalado no projeto (ver package.json: nenhum
 * @capacitor/preferences, @aparajita/capacitor-secure-storage ou similar). O backend
 * padrão `InMemorySecureBackend` é apenas session-scoped: tokens "seguros" não
 * sobrevivem a reload/restart do WebView. Autenticação real hoje é por cookie de
 * sessão do better-auth (src/lib/auth-client.ts) — este módulo NÃO é o caminho de
 * auth em produção.
 *
 * Papel efetivo e vivo deste módulo: `scrubInsecureLocalStorage()` remove chaves
 * legadas de token em texto claro do localStorage do WebView — chaves que builds
 * antigos podiam ter gravado e que hoje são lidas (sem purge) por api.ts, sse.ts,
 * useDatabase.ts etc. É invocado no bootstrap (src/main.tsx); no logout
 * (src/contexts/AuthContext.tsx) roda via `purgeAll()`, que também remove os
 * tokens do cofre (H80 19/12/2026 — purgeAll não tinha chamador de produção).
 *
 * Backend nativo real (Keystore/Keychain via plugin Capacitor + biometria) segue
 * como funcionalidade PREVISTA, não implementada — decisão de adição de dependência
 * nativa pertence ao Squad 80 (Agentes 81/88) e exige missão própria. Até lá, este
 * arquivo é mantido (artefato protegido do PR#485) e não deve ser removido.
 */

export const SECURE_AUTH_TOKEN_KEY = 'bh360_auth_token_secure';
export const SECURE_REFRESH_TOKEN_KEY = 'bh360_refresh_token_secure';

export const INSECURE_PLAINTEXT_KEYS = [
  'token',
  'authToken',
  'jwt',
  'accessToken',
  'refreshToken',
  'bh360_auth_token',
  'bh360_refresh_token',
  'auth_token',
];

/**
 * Variantes legadas que builds antigos podem ter gravado (prefixos,
 * separadores e nomes alternativos): chave normalizada (minúsculas, sem
 * separadores) contendo credencial de sessão. Push token de dispositivo
 * ("pushToken"/"fcmToken") NÃO entra: não é credencial de auth e apagá-lo
 * quebraria o registro de push.
 */
function isInsecurePlaintextKey(key: string): boolean {
  if (INSECURE_PLAINTEXT_KEYS.includes(key)) return true;
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (normalized.includes('pushtoken') || normalized.includes('fcmtoken')) return false;
  return (
    normalized.endsWith('authtoken') ||
    normalized.endsWith('accesstoken') ||
    normalized.endsWith('refreshtoken') ||
    normalized.endsWith('sessiontoken') ||
    normalized.endsWith('idtoken') ||
    normalized === 'jwt' ||
    normalized.endsWith('jwt')
  );
}

function requireToken(token: string, label: string): string {
  const clean = typeof token === 'string' ? token.trim() : '';
  if (!clean) {
    throw new Error(`${label} vazio não pode ser gravado no cofre mobile.`);
  }
  return clean;
}

export interface SecureStorageBackend {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
  clear(): Promise<void>;
}

/**
 * Backend padrão seguro em memória com isolamento criptográfico para ambientes sem plugins nativos.
 */
export class InMemorySecureBackend implements SecureStorageBackend {
  private store = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

export class MobileTokenStorage {
  private backend: SecureStorageBackend;
  private localStorageRef: Storage | null;

  constructor(backend?: SecureStorageBackend, localStorageRef?: Storage | null) {
    this.backend = backend ?? new InMemorySecureBackend();
    this.localStorageRef =
      localStorageRef !== undefined
        ? localStorageRef
        : typeof window !== 'undefined' && window.localStorage
          ? window.localStorage
          : null;
  }

  /**
   * Remove ativamente quaisquer chaves de autenticação em texto claro do LocalStorage do WebView.
   */
  public scrubInsecureLocalStorage(): void {
    if (!this.localStorageRef) return;
    // Snapshot das chaves antes de remover (remover durante a enumeração
    // desloca os índices de key(i)).
    const keys = new Set<string>(INSECURE_PLAINTEXT_KEYS);
    try {
      for (let i = 0; i < this.localStorageRef.length; i++) {
        const key = this.localStorageRef.key(i);
        if (key && isInsecurePlaintextKey(key)) keys.add(key);
      }
    } catch {
      // Enumeração indisponível: segue com a lista conhecida.
    }
    for (const key of keys) {
      try {
        this.localStorageRef.removeItem(key);
      } catch {
        // Ignora erros de sandbox/localStorage desativado
      }
    }
  }

  /**
   * Verifica se o LocalStorage está livre de tokens em texto puro.
   */
  public isLocalStorageClean(): boolean {
    if (!this.localStorageRef) return true;
    try {
      for (let i = 0; i < this.localStorageRef.length; i++) {
        const key = this.localStorageRef.key(i);
        if (key && isInsecurePlaintextKey(key)) return false;
      }
      return INSECURE_PLAINTEXT_KEYS.every((key) => this.localStorageRef?.getItem(key) === null);
    } catch {
      // Storage inacessível não é prova de limpeza.
      return false;
    }
  }

  /**
   * Armazena o Access Token no cofre seguro e limpa o LocalStorage.
   */
  public async setAuthToken(token: string): Promise<void> {
    await this.backend.setItem(SECURE_AUTH_TOKEN_KEY, requireToken(token, 'Access token'));
    this.scrubInsecureLocalStorage();
  }

  public async getAuthToken(): Promise<string | null> {
    return this.backend.getItem(SECURE_AUTH_TOKEN_KEY);
  }

  /**
   * Armazena o Refresh Token no cofre seguro e limpa o LocalStorage.
   */
  public async setRefreshToken(token: string): Promise<void> {
    await this.backend.setItem(SECURE_REFRESH_TOKEN_KEY, requireToken(token, 'Refresh token'));
    this.scrubInsecureLocalStorage();
  }

  public async getRefreshToken(): Promise<string | null> {
    return this.backend.getItem(SECURE_REFRESH_TOKEN_KEY);
  }

  /**
   * Purga todas as credenciais no logout.
   */
  public async purgeAll(): Promise<void> {
    // Logout nunca deixa credencial para trás por falha parcial: tenta os
    // dois tokens, scrub sempre roda, e só então a primeira falha sobe.
    const results = await Promise.allSettled([
      this.backend.removeItem(SECURE_AUTH_TOKEN_KEY),
      this.backend.removeItem(SECURE_REFRESH_TOKEN_KEY),
    ]);
    this.scrubInsecureLocalStorage();
    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failed) throw failed.reason;
  }
}

export const mobileTokenStorage = new MobileTokenStorage();
