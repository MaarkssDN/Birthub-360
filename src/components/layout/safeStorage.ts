/**
 * Acesso resiliente ao Web Storage para o estado do shell (painel recolhido,
 * rolagem por rota, dock de assistentes, tour).
 *
 * `window.localStorage`/`sessionStorage` podem LANÇAR — não só retornar null:
 * Safari em navegação privada, cookies/storage bloqueados por política do
 * navegador ou do WebView, e quota excedida no `setItem`. Como esses acessos
 * acontecem em inicializadores de `useState` e em handlers de scroll/clique
 * do layout, uma exceção aqui derruba o shell inteiro (tela branca) por causa
 * de uma preferência cosmética. Estado de navegação é descartável: em caso de
 * falha, o shell segue com o padrão em memória.
 */
export type ShellStorageKind = 'local' | 'session';

function storage(kind: ShellStorageKind): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return kind === 'local' ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}

export function readShellStorage(kind: ShellStorageKind, key: string): string | null {
  try {
    return storage(kind)?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

export function writeShellStorage(kind: ShellStorageKind, key: string, value: string): void {
  try {
    storage(kind)?.setItem(key, value);
  } catch {
    // Preferência de shell não persistida — nunca bloquear a navegação por isso.
  }
}
