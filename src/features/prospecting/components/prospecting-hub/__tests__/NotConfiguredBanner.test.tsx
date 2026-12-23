// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NotConfiguredBanner } from '../tools/NotConfiguredBanner.js';

describe('NotConfiguredBanner', () => {
  it('expõe o aviso como status para tecnologia assistiva', () => {
    render(<NotConfiguredBanner envVar="APOLLO_API_KEY" />);
    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('não está configurada');
    expect(banner.textContent).toContain('APOLLO_API_KEY');
  });

  it('mantém o ícone decorativo fora da árvore de acessibilidade', () => {
    const { container } = render(<NotConfiguredBanner envVar="HUNTER_API_KEY" />);
    const icon = container.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
  });
});
