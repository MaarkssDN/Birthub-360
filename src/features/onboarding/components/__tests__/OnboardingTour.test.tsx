// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnboardingTour } from '../OnboardingTour.js';

vi.mock('../../../../components/ui/BrandOrb.js', () => ({
  BrandOrb: () => <div>BRAND_ORB</div>,
}));
vi.mock('../../../../contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'dark' }),
}));
vi.mock('../../../../lib/soundEffects.js', () => ({
  SoundFX: { playClick: vi.fn() },
}));

// B2-06..08 (37 Suri) reaplicados sobre a main viva: componente sem userId,
// chave legada @prospector:has_seen_tour, mensagens literais.
describe('OnboardingTour B2-06..08 (37 Suri, main viva)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  function renderTour() {
    const result = render(<OnboardingTour />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    return result;
  }

  it('B2-06: foco na mensagem do passo ao avançar e ao voltar', () => {
    renderTour();
    expect(screen.getByText(/Bem-vindo/)).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: /Avançar/ }));
    expect(screen.getByText(/página inicial/)).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: /Anterior/ }));
    expect(screen.getByText(/Bem-vindo/)).toHaveFocus();
  });

  it('B2-07: indicadores com alvo ≥44px e salto declarado sem confirmação', () => {
    const { container } = renderTour();
    const indicator = screen.getByRole('button', { name: 'Passo 3 de 4' });
    expect(indicator.className).toContain('h-11');
    expect(indicator.className).toContain('w-11');
    expect(container.querySelector('[data-jump-policy="allow-declared"]')).not.toBeNull();
    fireEvent.click(indicator);
    expect(screen.getByText(/Dock de Inteligências/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Passo 1 de 4' }));
    expect(screen.getByText(/Bem-vindo/)).toBeInTheDocument();
  });

  it('B2-08: Esc/setas ignorados em input, textarea, select e contentEditable', () => {
    renderTour();
    const fields: HTMLElement[] = [
      document.createElement('input'),
      document.createElement('textarea'),
      document.createElement('select'),
    ];
    const editable = document.createElement('div');
    editable.contentEditable = 'true';
    fields.push(editable);
    for (const field of fields) {
      document.body.appendChild(field);
      fireEvent.keyDown(field, { key: 'Escape' });
      fireEvent.keyDown(field, { key: 'ArrowRight' });
      expect(screen.getByText(/Bem-vindo/)).toBeInTheDocument();
      field.remove();
    }
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText(/página inicial/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText(/Bem-vindo/)).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.localStorage.getItem('@prospector:has_seen_tour')).toBe('true');
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
  });
});
