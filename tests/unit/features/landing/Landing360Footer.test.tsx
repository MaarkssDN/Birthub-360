import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { Landing360Footer } from '@/features/landing/pages/landing360/Landing360Footer';

vi.mock('@/features/landing/components/CinematicFX.js', () => ({
  B360FloatingNodes: () => null,
}));

describe('Landing360Footer', () => {
  it('renderiza o dock A/B uma única vez, com estado pressionado', () => {
    render(
      <MemoryRouter>
        <Landing360Footer
          showStickyBar={false}
          abVariant="A"
          handleGoToLogin={vi.fn()}
          handleSwitchAbVariant={vi.fn()}
          handleOpenModal={vi.fn()}
        />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('group', { name: 'Controle de Experimento A/B' })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Variante A/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Plataforma' })).toBeInTheDocument();
  });
});
