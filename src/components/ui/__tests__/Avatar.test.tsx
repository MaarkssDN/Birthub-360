import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, avatarInitials } from '../Avatar.js';

afterEach(() => {
  cleanup();
});

describe('Avatar (primitivo ui — id4197)', () => {
  it('decorativo por padrão: fora da árvore acessível, iniciais aria-hidden', () => {
    const { container } = render(<Avatar name="Maria Silva" />);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    const root = container.firstElementChild;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(root?.textContent).toBe('MS');
    expect(root?.querySelector('span')).toHaveAttribute('aria-hidden', 'true');
  });

  it('isolado (decorative={false}): role img nomeado pelo name, sem repetir letras', () => {
    render(<Avatar name="Maria Silva" decorative={false} />);
    const avatar = screen.getByRole('img', { name: 'Maria Silva' });
    expect(avatar).toBeInTheDocument();
    expect(avatar.textContent).toBe('MS');
  });

  it('foto decorativa com alt vazio; erro de carga volta às iniciais', () => {
    const { container } = render(
      <Avatar name="Maria Silva" src="https://example.invalid/foto.png" />,
    );
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    fireEvent.error(img as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    expect(container.firstElementChild?.textContent).toBe('MS');
  });

  it('iniciais normalizadas: espaços múltiplos, nome único e nome vazio', () => {
    expect(avatarInitials('  Maria   Clara  Silva ')).toBe('MS');
    expect(avatarInitials('Maria')).toBe('M');
    expect(avatarInitials('')).toBe('?');
    expect(avatarInitials(undefined)).toBe('?');
    const { container } = render(<Avatar name="" decorative={false} />);
    expect(screen.getByRole('img', { name: 'Avatar' })).toBeInTheDocument();
    expect(container.firstElementChild?.textContent).toBe('?');
  });

  it('props do chamador não sobrescrevem a semântica', () => {
    const { container } = render(
      // @ts-expect-error role/aria-label do chamador devem ser ignorados em favor do contrato
      <Avatar name="Maria Silva" role="button" aria-label="outro nome" />,
    );
    const root = container.firstElementChild;
    expect(root).not.toHaveAttribute('role');
    expect(root).not.toHaveAttribute('aria-label');
    expect(root).toHaveAttribute('aria-hidden', 'true');
  });
});
