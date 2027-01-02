import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { EFFECTS_STORAGE_KEY, getEffectsStore } from './effects';
import { EffectsToggle } from './EffectsToggle';

describe('EffectsToggle', () => {
  beforeEach(() => {
    getEffectsStore().setPreference(true);
    window.localStorage.removeItem(EFFECTS_STORAGE_KEY);
  });

  it('alterna aria-pressed, persiste e reflete data-effects no <html>', () => {
    render(<EffectsToggle />);
    const button = screen.getByRole('button', { name: 'Efeitos visuais' });
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.textContent).toContain('Efeitos: ligado');

    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.textContent).toContain('Efeitos: desligado');
    expect(button.getAttribute('data-effects-effective')).toBe('off');
    expect(window.localStorage.getItem(EFFECTS_STORAGE_KEY)).toBe('off');
    expect(document.documentElement.dataset.effects).toBe('off');

    fireEvent.click(button);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem(EFFECTS_STORAGE_KEY)).toBe('on');
    expect(document.documentElement.dataset.effects).toBe('on');
  });
});
