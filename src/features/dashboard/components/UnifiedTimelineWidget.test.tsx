import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hook = vi.fn();
vi.mock('../../../hooks/useDatabase.js', () => ({
  useUnifiedTimeline: (...args: unknown[]) => hook(...args),
}));

import { UnifiedTimelineWidget } from './UnifiedTimelineWidget.js';

describe('UnifiedTimelineWidget', () => {
  beforeEach(() => {
    hook.mockReset();
  });

  it('mostra evento real com título e resultado', () => {
    hook.mockReturnValue({
      events: [
        {
          id: '1',
          timestamp: new Date().toISOString(),
          entityType: 'deal',
          title: 'Negócio fechado',
          outcome: 'success',
        },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('Negócio fechado')).toBeTruthy();
    expect(document.body.textContent).toContain('Concluído');
  });

  it('evento falho mostra selo de falha', () => {
    hook.mockReturnValue({
      events: [
        {
          id: '2',
          timestamp: new Date().toISOString(),
          entityType: 'deal',
          title: 'Envio falhou',
          outcome: 'failed',
        },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('Envio falhou')).toBeTruthy();
    expect(document.body.textContent).toContain('Falha / Cancelado');
  });

  it('dois eventos aparecem juntos', () => {
    hook.mockReturnValue({
      events: [
        { id: '1', timestamp: new Date().toISOString(), entityType: 'deal', title: 'Negócio fechado', outcome: 'success' },
        { id: '2', timestamp: new Date().toISOString(), entityType: 'deal', title: 'Envio falhou', outcome: 'failed' },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('Negócio fechado')).toBeTruthy();
    expect(screen.getByText('Envio falhou')).toBeTruthy();
  });

  it('três eventos aparecem juntos', () => {
    hook.mockReturnValue({
      events: [
        { id: '1', timestamp: new Date().toISOString(), entityType: 'deal', title: 'A', outcome: 'success' },
        { id: '2', timestamp: new Date().toISOString(), entityType: 'deal', title: 'B', outcome: 'failed' },
        { id: '3', timestamp: new Date().toISOString(), entityType: 'lead', title: 'C', outcome: 'success' },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('B')).toBeTruthy();
    expect(screen.getByText('C')).toBeTruthy();
  });

  it('quatro eventos aparecem juntos', () => {
    hook.mockReturnValue({
      events: [
        { id: '1', timestamp: new Date().toISOString(), entityType: 'deal', title: 'A', outcome: 'success' },
        { id: '2', timestamp: new Date().toISOString(), entityType: 'deal', title: 'B', outcome: 'failed' },
        { id: '3', timestamp: new Date().toISOString(), entityType: 'lead', title: 'C', outcome: 'success' },
        { id: '4', timestamp: new Date().toISOString(), entityType: 'lead', title: 'D', outcome: 'failed' },
      ],
      loading: false,
      error: null,
      refetch: vi.fn(),
    });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('A')).toBeTruthy();
    expect(screen.getByText('D')).toBeTruthy();
  });

  it('carregando não mostra vazio nem evento', () => {
    hook.mockReturnValue({ events: [], loading: true, error: null, refetch: vi.fn() });
    render(<UnifiedTimelineWidget />);
    expect(screen.queryByText('Nenhum evento localizado')).toBeNull();
  });

  it('vazio mostra estado honesto', () => {
    hook.mockReturnValue({ events: [], loading: false, error: null, refetch: vi.fn() });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('Nenhum evento localizado')).toBeTruthy();
  });

  it('erro mostra a mensagem do hook', () => {
    hook.mockReturnValue({ events: [], loading: false, error: 'Falha X', refetch: vi.fn() });
    render(<UnifiedTimelineWidget />);
    expect(screen.getByText('Falha X')).toBeTruthy();
  });
});
