import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Badge } from '../Badge.js';
import { Button } from '../Button.js';
import { DropdownMenu } from '../DropdownMenu.js';
import { Skeleton } from '../Skeleton.js';
import { Toggle } from '../Toggle.js';

afterEach(() => {
  cleanup();
});

describe('Button v1 — type padrão (FIX-DESIGN-SYSTEM-20261215)', () => {
  it('usa type="button" por padrão, sem submit acidental em formulário', () => {
    render(React.createElement(Button, { magnetic: false }, 'Salvar'));
    expect(screen.getByRole('button', { name: 'Salvar' })).toHaveAttribute('type', 'button');
  });

  it('respeita type="submit" explícito', () => {
    render(React.createElement(Button, { magnetic: false, type: 'submit' }, 'Enviar'));
    expect(screen.getByRole('button', { name: 'Enviar' })).toHaveAttribute('type', 'submit');
  });

  it('com asChild não injeta type no filho (Slot)', () => {
    render(
      React.createElement(
        Button,
        { asChild: true, magnetic: false },
        React.createElement('a', { href: '#destino' }, 'Ir'),
      ),
    );
    expect(screen.getByRole('link', { name: 'Ir' })).not.toHaveAttribute('type');
  });
});

describe('Badge v1 — semântica', () => {
  it('renderiza como span (phrasing content), não div', () => {
    const { container } = render(React.createElement(Badge, null, 'Novo'));
    const badge = container.firstElementChild;
    expect(badge?.tagName).toBe('SPAN');
    expect(badge).toHaveTextContent('Novo');
  });
});

describe('Skeleton — estado de carregamento', () => {
  it('é decorativo para leitor de tela por padrão (aria-hidden)', () => {
    const { container } = render(React.createElement(Skeleton, { className: 'h-4 w-20' }));
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
  });

  it('permite ao consumidor sobrescrever o aria-hidden', () => {
    const { container } = render(
      React.createElement(Skeleton, { 'aria-hidden': false, role: 'status' }),
    );
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'false');
  });
});

describe('DropdownMenu — teclado e ARIA (APG menu button)', () => {
  const items = [
    { label: 'Editar', onClick: vi.fn() },
    { label: 'Excluir', onClick: vi.fn() },
  ];

  it('gatilho anuncia menu, expande e controla id estável', () => {
    render(React.createElement(DropdownMenu, { triggerLabel: 'Ações', items }));
    const trigger = screen.getByRole('button', { name: 'Ações' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu');
    expect(trigger.getAttribute('aria-controls')).toBe(menu.id);
    expect(menu.id).not.toBe('');
  });

  it('ArrowDown abre com foco no primeiro item; setas navegam; Esc fecha e devolve foco', () => {
    render(React.createElement(DropdownMenu, { triggerLabel: 'Ações', items }));
    const trigger = screen.getByRole('button', { name: 'Ações' });
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const edit = screen.getByRole('menuitem', { name: 'Editar' });
    const remove = screen.getByRole('menuitem', { name: 'Excluir' });
    expect(edit).toHaveFocus();
    fireEvent.keyDown(edit, { key: 'ArrowDown' });
    expect(remove).toHaveFocus();
    fireEvent.keyDown(remove, { key: 'ArrowDown' });
    expect(edit).toHaveFocus();
    fireEvent.keyDown(edit, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('clique fora fecha o menu', () => {
    render(React.createElement(DropdownMenu, { triggerLabel: 'Ações', items }));
    const trigger = screen.getByRole('button', { name: 'Ações' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('Toggle — switch nomeado pelo rótulo visível', () => {
  it('expõe role=switch com nome do label e descrição associada', () => {
    render(
      React.createElement(Toggle, {
        checked: false,
        onChange: () => {},
        label: 'Notificações',
        description: 'Receber avisos por e-mail',
      }),
    );
    const toggle = screen.getByRole('switch', { name: 'Notificações' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveAccessibleDescription('Receber avisos por e-mail');
  });

  it('dois toggles com o mesmo label têm ids distintos', () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(Toggle, { checked: false, onChange: () => {}, label: 'Ativo' }),
        React.createElement(Toggle, { checked: true, onChange: () => {}, label: 'Ativo' }),
      ),
    );
    const [first, second] = screen.getAllByRole('switch', { name: 'Ativo' });
    expect(first.id).not.toBe('');
    expect(first.id).not.toBe(second.id);
  });
});
