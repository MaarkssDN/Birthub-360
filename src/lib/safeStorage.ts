/**
 * Acesso seguro ao localStorage para preferências de apresentação (H30, 17/12/2026).
 * Storage bloqueado (janela privada, cookies desativados, quota) lança exceção;
 * preferência de UI nunca pode derrubar a superfície — leitura cai para null e
 * escrita vira no-op, estado em memória segue valendo.
 * Unificar com readShellStorage/writeShellStorage da pilha app-shell (Noa 31)
 * quando ela integrar.
 */
export function safeStorageGet(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeStorageSet(key: string, value: string): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(key, value);
  } catch {
    // sem persistência: preferência vale só para esta sessão
  }
}
