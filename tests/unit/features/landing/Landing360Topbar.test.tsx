import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Landing360Topbar } from '@/features/landing/pages/landing360/Landing360Topbar';

function renderTopbar(theme: 'dark' | 'light' = 'dark') {
  return render(
    <Landing360Topbar
      viewMode="public"
      theme={theme}
      toggleTheme={vi.fn()}
      mobileNavOpen={false}
      setMobileNavOpen={vi.fn()}
      handleGoToLogin={vi.fn()}
      handleSwitchView={vi.fn()}
      handleOpenRoiSimulator={vi.fn()}
    />,
  );
}

describe('Landing360Topbar', () => {
  it('rotula a seção de confiança sem prometer casos/métricas inexistentes', () => {
    renderTopbar();
    expect(screen.getByRole('link', { name: 'Confiança & Segurança' })).toHaveAttribute(
      'href',
      '#provas-sociais',
    );
    expect(screen.queryByRole('link', { name: /Casos & Métricas/i })).not.toBeInTheDocument();
  });

  it('comunica o estado do tema com aria-pressed', () => {
    renderTopbar('dark');
    expect(screen.getByRole('button', { name: 'Ativar modo claro' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
