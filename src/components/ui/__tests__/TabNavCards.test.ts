import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TabNavCards, type TabCardItem } from '../TabNavCards.js';

afterEach(() => {
  cleanup();
});

describe('TabNavCards (Design System Primitives)', () => {
  const dummyIcon = ({ className }: { className?: string }) =>
    React.createElement('span', { 'data-testid': 'test-icon', className });

  const items: TabCardItem[] = [
    {
      id: 'tab-1',
      title: 'Visão Geral',
      subtitle: 'Métricas consolidadas',
      icon: dummyIcon,
    },
    {
      id: 'tab-2',
      title: 'Prospecção',
      subtitle: 'Contatos e empresas',
      icon: dummyIcon,
    },
  ];

  it('renderiza itens como botões de seleção sem role=tab órfão (sem tabpanel)', () => {
    const onSelect = vi.fn();
    render(
      React.createElement(TabNavCards, {
        items,
        activeId: 'tab-1',
        onSelect,
      }),
    );

    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Navegação' }).tagName).toBe('FIELDSET');
    const tabs = screen.getAllByRole('button');
    expect(tabs).toHaveLength(2);

    expect(tabs[0]).toHaveAttribute('aria-pressed', 'true');
    expect(tabs[1]).toHaveAttribute('aria-pressed', 'false');

    expect(screen.getByText('Visão Geral')).toBeInTheDocument();
    expect(screen.getByText('Métricas consolidadas')).toBeInTheDocument();
  });

  it('dispara onSelect ao clicar em uma aba inativa', () => {
    const onSelect = vi.fn();
    render(
      React.createElement(TabNavCards, {
        items,
        activeId: 'tab-1',
        onSelect,
      }),
    );

    const tab2 = screen.getByText('Prospecção');
    fireEvent.click(tab2);

    expect(onSelect).toHaveBeenCalledWith('tab-2');
  });

  it('possui classes de foco e semântica de tokens no elemento ativo', () => {
    const onSelect = vi.fn();
    render(
      React.createElement(TabNavCards, {
        items,
        activeId: 'tab-1',
        onSelect,
      }),
    );

    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Navegação' }).tagName).toBe('FIELDSET');
    const tabs = screen.getAllByRole('button');
    const tabs = screen.getAllByRole('tab');
    expect(screen.getByRole('tablist', { name: 'Seções' })).toBeInTheDocument();
    expect(tabs[0]).toHaveAttribute('tabindex', '0');
    expect(tabs[1]).toHaveAttribute('tabindex', '-1');
    expect(tabs[0].className).toContain('border-brand/60');
    expect(tabs[0].className).toContain('focus-visible:ring-focus-ring');
  });
  it('setas/Home/End movem foco e ativam (APG tabs, FIX-DESIGN-SYSTEM-5)', () => {
    const onSelect = vi.fn();
    render(React.createElement(TabNavCards, { items, activeId: 'tab-1', onSelect }));
    const tabs = screen.getAllByRole('tab');
    tabs[0].focus();
    fireEvent.keyDown(tabs[0], { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('tab-2');
    expect(tabs[1]).toHaveFocus();
    fireEvent.keyDown(tabs[1], { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('tab-1');
    fireEvent.keyDown(tabs[0], { key: 'End' });
    expect(onSelect).toHaveBeenCalledWith('tab-2');
    fireEvent.keyDown(tabs[1], { key: 'Home' });
    expect(onSelect).toHaveBeenCalledWith('tab-1');
  });
});
