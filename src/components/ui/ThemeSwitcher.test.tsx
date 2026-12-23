import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { QuickThemeToggle, ThemeSwitcher } from './ThemeSwitcher.js';

describe('ThemeSwitcher — aria-pressed/nome (id4016)', () => {
  it('opções têm nome acessível mesmo com label oculto no mobile e aria-pressed no selecionado', () => {
    render(<ThemeSwitcher currentStyle="futuristic" onStyleChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Estilo do tema' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clássico' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Futurista' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Neon' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('clicar em outra opção chama onStyleChange; na atual não chama', () => {
    const onStyleChange = vi.fn();
    render(<ThemeSwitcher currentStyle="classic" onStyleChange={onStyleChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Neon' }));
    expect(onStyleChange).toHaveBeenCalledWith('neon');
    fireEvent.click(screen.getByRole('button', { name: 'Clássico' }));
    expect(onStyleChange).toHaveBeenCalledTimes(1);
  });

  it('QuickThemeToggle icon-only tem nome com atual e próximo, sem depender de title', () => {
    const onStyleChange = vi.fn();
    render(<QuickThemeToggle currentStyle="classic" onStyleChange={onStyleChange} />);
    const btn = screen.getByRole('button', {
      name: 'Mudar estilo do tema (atual: Clássico, próximo: Futurista)',
    });
    fireEvent.click(btn);
    expect(onStyleChange).toHaveBeenCalledWith('futuristic');
  });
});
