import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { Share2 } from 'lucide-react';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ExecutiveHeader } from '../ExecutiveHeader.js';

vi.mock('../../../hooks/useModuleAccess.js', () => ({
  useModuleAccess: () => ({ grantedModules: ['social-selling'] }),
}));

afterEach(() => {
  cleanup();
});

function renderAt(path: string) {
  render(
    React.createElement(
      MemoryRouter,
      { initialEntries: [path] },
      React.createElement(ExecutiveHeader, {
        title: 'Social Selling',
        subtitle: 'Hub executivo',
        icon: Share2,
        isFullscreen: false,
        onToggleFullscreen: () => {},
      }),
    ),
  );
}

describe('ExecutiveHeader hub switcher (aria-current)', () => {
  it('marca a pill do hub ativo com aria-current="page"', () => {
    renderAt('/social-selling');
    expect(screen.getByRole('button', { name: /social selling/i })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('não marca aria-current quando a rota não é a do hub', () => {
    renderAt('/outra-rota');
    expect(screen.getByRole('button', { name: /social selling/i })).not.toHaveAttribute(
      'aria-current',
    );
  });
});
