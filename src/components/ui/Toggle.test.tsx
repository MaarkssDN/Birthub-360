import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Toggle } from './Toggle.js';

describe('Toggle — Enter não duplica, nome/describedby (id4016)', () => {
  it('Enter/Space usam ativação nativa do button (sem handler keydown próprio)', () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} label="Notificações" />);
    const sw = screen.getByRole('switch', { name: 'Notificações' });
    // keydown Enter não alterna por conta própria: quem alterna é o click
    // nativo que o navegador dispara no Enter/Space de um <button>.
    fireEvent.keyDown(sw, { key: 'Enter' });
    fireEvent.keyDown(sw, { key: ' ' });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('description ligada via aria-describedby e ids únicos entre instâncias', () => {
    render(
      <>
        <Toggle checked onChange={() => {}} label="E-mail" description="Receber resumo diário" />
        <Toggle checked={false} onChange={() => {}} label="E-mail" description="Receber resumo diário" />
      </>,
    );
    const [a, b] = screen.getAllByRole('switch', { name: 'E-mail' });
    expect(a.id).not.toBe('');
    expect(a.id).not.toBe(b.id);
    const descId = a.getAttribute('aria-describedby');
    expect(descId).toBeTruthy();
    expect(document.getElementById(descId as string)?.textContent).toBe('Receber resumo diário');
    expect(b.getAttribute('aria-describedby')).not.toBe(descId);
  });

  it('sem label/aria-label tem nome acessível de fallback e clique no texto alterna', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Toggle checked={false} onChange={onChange} />);
    expect(screen.getByRole('switch', { name: 'Alternar opção' })).toBeTruthy();
    rerender(<Toggle checked={false} onChange={onChange} label="Modo escuro" />);
    fireEvent.click(screen.getByText('Modo escuro'));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});
