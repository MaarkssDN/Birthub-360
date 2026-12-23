import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Landing360CommandCenter } from '@/features/landing/pages/landing360/Landing360CommandCenter';

describe('sidebar do Command Center (id4336)', () => {
  it('é nav nomeada, não aside/complementary dentro do main', () => {
    render(<Landing360CommandCenter handleOpenModal={vi.fn()} />);
    const nav = screen.getByRole('navigation', { name: 'Módulos da Plataforma' });
    expect(nav.tagName).toBe('NAV');
    expect(screen.queryByRole('complementary')).toBeNull();
  });

  it('marca o módulo ativo com aria-current=page, único', () => {
    render(<Landing360CommandCenter handleOpenModal={vi.fn()} />);
    const current = screen.getByRole('button', { name: /Command Center/ });
    expect(current.getAttribute('aria-current')).toBe('page');
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });
});
