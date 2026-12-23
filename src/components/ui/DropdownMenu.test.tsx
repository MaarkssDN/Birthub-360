import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DropdownMenu } from './DropdownMenu.js';

const setup = () => {
  const onA = vi.fn();
  render(
    <DropdownMenu
      triggerLabel="Ações"
      items={[
        { label: 'Editar', onClick: onA },
        { label: 'Duplicar', onClick: vi.fn() },
        { label: 'Excluir', onClick: vi.fn() },
      ]}
    />,
  );
  return { trigger: screen.getByRole('button', { name: 'Ações' }), onA };
};

describe('DropdownMenu', () => {
  it('abre com foco no primeiro item e aria-haspopup=menu', () => {
    const { trigger } = setup();
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    fireEvent.click(trigger);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Editar' }));
  });

  it('setas/Home/End navegam com wrap', () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    const first = screen.getByRole('menuitem', { name: 'Editar' });
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Duplicar' }));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Excluir' }));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Home' });
    expect(document.activeElement).toBe(first);
  });

  it('Escape fecha e devolve foco ao trigger', () => {
    const { trigger } = setup();
    fireEvent.click(trigger);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('ArrowUp no trigger abre no último item; clique fora fecha', () => {
    const { trigger } = setup();
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Excluir' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
