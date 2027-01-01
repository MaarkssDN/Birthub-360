import { describe, expect, it } from 'vitest';
import type { SavedViewItem } from '../SavedViewsPanel.js';
import {
  cleanSavedViewName,
  describeSavedView,
  normalizeSavedView,
  normalizeSavedViewFilters,
  normalizeSavedViews,
} from '../savedViewsPanelCopy.js';

function makeView(overrides: Partial<SavedViewItem> = {}): SavedViewItem {
  return {
    id: 'view-1',
    name: 'Meus quentes',
    funnel: 'Lead',
    filters: {},
    createdAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

describe('FIX-PIPELINES-52 — Saved Views do pipeline na variante de cópia', () => {
  it('normaliza id/nome/funil/filtros legados em variante', () => {
    const view = normalizeSavedView(
      makeView({
        id: 'ｖｉｅｗ-１​',
        name: 'Ｍｅｕｓ ｑｕｅｎｔｅｓ',
        funnel: 'Ｎｅｇｏｃｉｏ' as SavedViewItem['funnel'],
        filters: { owner: 'ｕｓｅｒ-１', q: 'Ａｃｍｅ' },
      }),
    );
    expect(view).toMatchObject({
      id: 'view-1',
      name: 'Meus quentes',
      funnel: 'Negocio',
      filters: { owner: 'user-1', q: 'Acme' },
    });
  });

  it('só-invisível vale ausente: nome/filtros vazios e funil cai em Lead', () => {
    const view = normalizeSavedView(
      makeView({
        name: '​﻿',
        funnel: '​' as SavedViewItem['funnel'],
        filters: { owner: '​', q: '﻿' },
      }),
    );
    expect(view.name).toBe('');
    expect(view.funnel).toBe('Lead');
    expect(view.filters).toEqual({});
    expect(cleanSavedViewName('​')).toBe('');
    expect(normalizeSavedViewFilters({ owner: '​', q: 'Ａｃｍｅ' })).toEqual({ q: 'Acme' });
  });

  it('mesma view nas duas grafias entra uma vez só na listagem', () => {
    const views = normalizeSavedViews([
      makeView({ id: 'ｖｉｅｗ-１​' }),
      makeView({ id: 'view-1' }),
      makeView({ id: 'view-2', name: 'Outra' }),
    ]);
    expect(views.map((v) => v.id)).toEqual(['view-1', 'view-2']);
  });

  it('descrição casa dono/funil/busca em qualquer grafia', () => {
    const text = describeSavedView(
      makeView({
        funnel: 'Ｎｅｇｏｃｉｏ' as SavedViewItem['funnel'],
        filters: { owner: 'ｕｓｅｒ-１', q: 'Ａｃｍｅ' },
      }),
      { 'user-1': 'Ana' },
    );
    expect(text).toBe('Negócios · dono: Ana · busca: "Acme"');
    expect(describeSavedView(makeView({ filters: { owner: '​', q: '​' } }), {})).toBe('Leads');
  });
});
