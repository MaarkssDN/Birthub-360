import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenu } from '../DropdownMenu.js';
import { TabNavCards } from '../TabNavCards.js';

const Icon = () => null;

describe('Tabs/Menu a11y', () => {
  it('TabNavCards: roving tabindex e seta ativa próxima aba', () => {
    const onSelect = vi.fn();
    render(
      <TabNavCards
        items={[
          { id: 'a', icon: Icon, title: 'A' },
          { id: 'b', icon: Icon, title: 'B' },
        ]}
        activeId="a"
        onSelect={onSelect}
      />,
    );
    const tabA = screen.getByRole('tab', { name: 'A' });
    const tabB = screen.getByRole('tab', { name: 'B' });
    expect(screen.getByRole('tablist', { name: 'Seções' })).toBeTruthy();
    expect(tabA.tabIndex).toBe(0);
    expect(tabB.tabIndex).toBe(-1);
    tabA.focus();
    fireEvent.keyDown(tabA, { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('b');
    expect(document.activeElement).toBe(tabB);
  });

  it('DropdownMenu: haspopup menu, Esc fecha e devolve foco ao gatilho', () => {
    render(
      <DropdownMenu
        triggerLabel="Ações"
        items={[
          { label: 'Editar', onClick: () => {} },
          { label: 'Excluir', onClick: () => {} },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Ações' });
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(trigger);
    const item = screen.getByRole('menuitem', { name: 'Editar' });
    item.focus();
    fireEvent.keyDown(item, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
