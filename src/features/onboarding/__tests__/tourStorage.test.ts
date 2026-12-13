// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildTourStorageKey,
  hasSeenTour,
  LEGACY_TOUR_STORAGE_KEY,
  markTourSeen,
  migrateLegacyTourKey,
} from '../tourStorage.js';

describe('tourStorage (Agente 37 Suri)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it('monta a chave por usuário', () => {
    expect(buildTourStorageKey('user-1')).toBe('@birthhub360:tour:seen:user-1');
  });

  it('isola usuários: marcar um não marca o outro', () => {
    markTourSeen('user-a');
    expect(hasSeenTour('user-a')).toBe(true);
    expect(hasSeenTour('user-b')).toBe(false);
  });

  it('migra a chave legada para o usuário e remove a global', () => {
    window.localStorage.setItem(LEGACY_TOUR_STORAGE_KEY, 'true');
    migrateLegacyTourKey('user-1');
    expect(window.localStorage.getItem(buildTourStorageKey('user-1'))).toBe('true');
    expect(window.localStorage.getItem(LEGACY_TOUR_STORAGE_KEY)).toBeNull();
    // Próximo usuário no mesmo browser vê o tour.
    expect(hasSeenTour('user-2')).toBe(false);
  });

  it('migração é idempotente e sem legada é no-op', () => {
    migrateLegacyTourKey('user-1');
    expect(window.localStorage.getItem(buildTourStorageKey('user-1'))).toBeNull();

    window.localStorage.setItem(LEGACY_TOUR_STORAGE_KEY, 'true');
    migrateLegacyTourKey('user-1');
    migrateLegacyTourKey('user-1');
    expect(hasSeenTour('user-1')).toBe(true);
    expect(window.localStorage.getItem(LEGACY_TOUR_STORAGE_KEY)).toBeNull();
  });

  it('legada ainda não migrada conta como já visto (não exibir antes da migração)', () => {
    window.localStorage.setItem(LEGACY_TOUR_STORAGE_KEY, '1');
    expect(hasSeenTour('user-1')).toBe(true);
  });

  it('markTourSeen remove a legada se ela ainda existir', () => {
    window.localStorage.setItem(LEGACY_TOUR_STORAGE_KEY, 'true');
    markTourSeen('user-1');
    expect(window.localStorage.getItem(LEGACY_TOUR_STORAGE_KEY)).toBeNull();
    expect(hasSeenTour('user-1')).toBe(true);
  });

  it('userId vazio não grava nem lê como visto', () => {
    markTourSeen('');
    migrateLegacyTourKey('');
    expect(hasSeenTour('')).toBe(false);
    expect(window.localStorage.length).toBe(0);
  });

  it('storage que lança exceção não propaga erro', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage indisponível');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage indisponível');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('storage indisponível');
    });
    expect(hasSeenTour('user-1')).toBe(false);
    expect(() => markTourSeen('user-1')).not.toThrow();
    expect(() => migrateLegacyTourKey('user-1')).not.toThrow();
  });
});
