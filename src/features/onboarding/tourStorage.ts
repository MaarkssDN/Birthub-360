/**
 * tourStorage — estado "já viu o tour" por usuário (Agente 37 Suri).
 *
 * Antes a chave era global no navegador (`@prospector:has_seen_tour`): o
 * segundo usuário no mesmo browser nunca via o tour — e o checklist de
 * primeiros passos tratava essa chave como dispensa, então quem viu/pulou o
 * tour também nunca via o checklist. Agora:
 * - a chave é por usuário: `@birthhub360:tour:seen:<userId>` (mesmo prefixo
 *   do FirstStepsChecklist; sem tenant porque o tour é genérico da
 *   plataforma e `UserSession` não expõe organizationId);
 * - a chave legada é migrada no primeiro login autenticado
 *   (`migrateLegacyTourKey`): quem já viu não revê, o próximo usuário no
 *   mesmo browser vê o tour, e a automação E2E/visual que pré-grava a legada
 *   continua suprimindo o tour para o usuário da sessão de teste;
 * - toda operação tolera localStorage indisponível (storage que lança não
 *   pode derrubar o shell autenticado).
 */

export const LEGACY_TOUR_STORAGE_KEY = '@prospector:has_seen_tour';

export function buildTourStorageKey(userId: string): string {
  return `@birthhub360:tour:seen:${userId}`;
}

function readKey(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeKey(key: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage indisponível: o tour pode reaparecer, mas nada quebra.
  }
}

function removeKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Idem writeKey.
  }
}

/**
 * `true` se este usuário já viu o tour — ou se a chave legada ainda existe
 * não migrada (não exibir antes do efeito de migração do AppLayout rodar).
 */
export function hasSeenTour(userId: string): boolean {
  if (!userId) return false;
  return readKey(buildTourStorageKey(userId)) !== null || readKey(LEGACY_TOUR_STORAGE_KEY) !== null;
}

export function markTourSeen(userId: string): void {
  if (!userId) return;
  writeKey(buildTourStorageKey(userId), 'true');
  removeKey(LEGACY_TOUR_STORAGE_KEY);
}

/**
 * Migração única da chave legada global para a chave do usuário autenticado.
 * Idempotente; sem legada, é no-op. Risco residual aceito: em browser
 * compartilhado, se outro usuário logar primeiro após a atualização, ele
 * herda o "já viu" e o dono original revê o tour uma vez (autocorretivo).
 */
export function migrateLegacyTourKey(userId: string): void {
  if (!userId) return;
  if (readKey(LEGACY_TOUR_STORAGE_KEY) === null) return;
  if (readKey(buildTourStorageKey(userId)) === null) {
    writeKey(buildTourStorageKey(userId), 'true');
  }
  removeKey(LEGACY_TOUR_STORAGE_KEY);
}
