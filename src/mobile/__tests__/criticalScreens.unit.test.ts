import { describe, expect, it } from 'vitest';
import {
  CRITICAL_MOBILE_SCREENS,
  missingCriticalRoutes,
  mobileBottomNavModel,
  resolveCriticalScreen,
  visibleCriticalScreens,
} from '../criticalScreens.js';

describe('N81 telas críticas mobile', () => {
  it('registro cobre pipeline, tarefas e inbox nas rotas reais do AppLayout', () => {
    expect(CRITICAL_MOBILE_SCREENS.map((s) => [s.id, s.route])).toEqual([
      ['pipeline', '/app/crm'],
      ['tarefas', '/app/activities'],
      ['inbox', '/app/mesa-tratamento'],
    ]);
  });

  it('resolve rota exata e sub-rota, ignora query/hash e barra final', () => {
    expect(resolveCriticalScreen('/app/crm')?.id).toBe('pipeline');
    expect(resolveCriticalScreen('/app/crm/deal-1?tab=notas')?.id).toBe('pipeline');
    expect(resolveCriticalScreen('/app/activities/')?.id).toBe('tarefas');
    expect(resolveCriticalScreen('/app/mesa-tratamento#fila')?.id).toBe('inbox');
  });

  it('prefixo colado e rota desconhecida não chutam destino', () => {
    expect(resolveCriticalScreen('/app/crm360')).toBeNull();
    expect(resolveCriticalScreen('/app/dashboard')).toBeNull();
    expect(resolveCriticalScreen('')).toBeNull();
    expect(resolveCriticalScreen(undefined)).toBeNull();
    expect(resolveCriticalScreen(42)).toBeNull();
  });

  it('inbox gated: VISUALIZADOR e papel ausente não veem; SDR vê', () => {
    expect(visibleCriticalScreens('VISUALIZADOR').map((s) => s.id)).toEqual([
      'pipeline',
      'tarefas',
    ]);
    expect(visibleCriticalScreens(null).map((s) => s.id)).toEqual(['pipeline', 'tarefas']);
    expect(visibleCriticalScreens('SDR').map((s) => s.id)).toEqual([
      'pipeline',
      'tarefas',
      'inbox',
    ]);
  });

  it('barra inferior: ordem fixa, ativo pela rota, badge com teto 99+', () => {
    const items = mobileBottomNavModel({
      pathname: '/app/activities',
      role: 'CLOSER',
      badges: { tarefas: 3, inbox: 250 },
    });
    expect(items.map((i) => i.id)).toEqual(['pipeline', 'tarefas', 'inbox']);
    expect(items.find((i) => i.active)?.id).toBe('tarefas');
    expect(items.find((i) => i.id === 'inbox')?.badgeLabel).toBe('99+');
    expect(items.find((i) => i.id === 'tarefas')?.ariaLabel).toBe('Tarefas, 3 pendências');
    expect(items.find((i) => i.id === 'pipeline')?.badgeLabel).toBeNull();
  });

  it('badge inválido vira zero, nunca NaN/negativo na tela', () => {
    const items = mobileBottomNavModel({
      role: 'ADMIN',
      badges: { pipeline: Number.NaN, tarefas: -5, inbox: '7' },
    });
    expect(items.every((i) => i.badge === 0 && i.badgeLabel === null)).toBe(true);
  });

  it('singular no aria-label e entrada vazia não quebra', () => {
    const [pipeline] = mobileBottomNavModel({ badges: { pipeline: 1 } });
    expect(pipeline.ariaLabel).toBe('Pipeline, 1 pendência');
    expect(mobileBottomNavModel({}).map((i) => i.id)).toEqual(['pipeline', 'tarefas']);
  });

  it('guarda de paridade denuncia rota crítica removida do AppLayout', () => {
    expect(missingCriticalRoutes(['crm', 'activities', 'mesa-tratamento'])).toEqual([]);
    expect(missingCriticalRoutes(['/app/crm', '/app/activities']).map((s) => s.id)).toEqual([
      'inbox',
    ]);
    expect(missingCriticalRoutes([])).toHaveLength(3);
  });

  it('registro é imutável', () => {
    expect(Object.isFrozen(CRITICAL_MOBILE_SCREENS)).toBe(true);
    expect(CRITICAL_MOBILE_SCREENS.every((s) => Object.isFrozen(s))).toBe(true);
  });
});
