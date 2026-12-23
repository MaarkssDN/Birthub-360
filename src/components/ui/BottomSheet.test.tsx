import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BottomSheet } from './BottomSheet.js';

describe('BottomSheet', () => {
  it('expõe botão fechar nomeado com alvo de 44px', () => {
    render(
      <BottomSheet open onOpenChange={() => {}} title="Detalhe">
        conteúdo
      </BottomSheet>,
    );
    const close = screen.getByRole('button', { name: 'Fechar painel' });
    expect(close.className).toContain('h-11');
    expect(close.className).toContain('w-11');
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('clique no botão fechar chama onOpenChange(false) sem gesto', () => {
    const onOpenChange = vi.fn();
    render(
      <BottomSheet open onOpenChange={onOpenChange} title="Detalhe">
        conteúdo
      </BottomSheet>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Fechar painel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
