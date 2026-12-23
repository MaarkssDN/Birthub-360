import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { LandingHero } from '@/features/landing/components/hero-n1/LandingHero';
import { HeroEditorialHeadline } from '@/features/landing/components/hero-n1/HeroEditorialHeadline';
import { HeroCommandCenter } from '@/features/landing/components/hero-n1/HeroCommandCenter';
import { useHeroN1Motion } from '@/features/landing/components/hero-n1/HeroMotion';
import { renderHook } from '@testing-library/react';

const baseProps = {
  abVariant: 'A' as const,
  onPrimaryCtaClick: vi.fn(),
  onSecondaryCtaClick: vi.fn(),
  onGoToLogin: vi.fn(),
  onOpenRoiSimulator: vi.fn(),
  onOpenCommandSandbox: vi.fn(),
};

const originalScrollIntoView = Element.prototype.scrollIntoView;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

afterAll(() => {
  Element.prototype.scrollIntoView = originalScrollIntoView;
});

describe('LandingHero (hero-n1)', () => {
  it('renderiza a proposta principal e o centro de comando simulado', () => {
    render(<LandingHero {...baseProps} />);

    expect(
      screen.getByRole('heading', { name: /Veja onde suas vendas travam/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Centro de comando')).toBeInTheDocument();
    expect(screen.getByText('Etapas do funil')).toBeInTheDocument();
    expect(screen.getByText('Próxima ação sugerida')).toBeInTheDocument();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });

  it('dispara os callbacks principais do hero e replay', () => {
    render(<LandingHero {...baseProps} />);

    fireEvent.click(screen.getByRole('button', { name: /Ver demo interativa/i }));
    expect(baseProps.onOpenCommandSandbox).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Reproduzir sequência/i }));
    expect(
      screen.getAllByRole('status').some((el) => /Reproduzindo sequência/i.test(el.textContent ?? '')),
    ).toBe(true);
  });
});

describe('HeroEditorialHeadline', () => {
  function renderHeadline(overrides = {}) {
    return render(
      <HeroEditorialHeadline
        abVariant="A"
        onPrimaryCtaClick={vi.fn()}
        onGoToLogin={vi.fn()}
        onOpenRoiSimulator={vi.fn()}
        {...overrides}
      />,
    );
  }

  it('rola suavemente até #demonstracao e foca o primeiro campo', () => {
    vi.useFakeTimers();
    try {
      const onPrimary = vi.fn();
      renderHeadline({ onPrimaryCtaClick: onPrimary });

      const demoSection = document.createElement('div');
      demoSection.id = 'demonstracao';
      const leadInput = document.createElement('input');
      leadInput.id = 'lead-nome';
      demoSection.appendChild(leadInput);
      document.body.appendChild(demoSection);

      fireEvent.click(screen.getByRole('link', { name: /Solicitar demonstração/i }));

      expect(onPrimary).toHaveBeenCalledTimes(1);
      expect(demoSection.scrollIntoView).toHaveBeenCalledWith({
        behavior: 'smooth',
        block: 'start',
      });

      act(() => {
        vi.advanceTimersByTime(700);
      });
      expect(document.activeElement).toBe(leadInput);

      document.body.removeChild(demoSection);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cai no comportamento padrão quando a âncora não existe', () => {
    renderHeadline();

    const link = screen.getByRole('link', { name: /Solicitar demonstração/i });
    expect(() => fireEvent.click(link)).not.toThrow();
  });
});

describe('HeroCommandCenter', () => {
  it('renderiza stepper acessível e dispara replay/sandbox/simulação', () => {
    const onReplay = vi.fn();
    const onSandbox = vi.fn();
    render(
      <HeroCommandCenter
        statusMessage="status de teste"
        onReplaySequence={onReplay}
        onOpenCommandSandbox={onSandbox}
      />,
    );

    expect(
      screen.getByRole('list', { name: /Etapas do funil comercial/i }),
    ).toBeInTheDocument();
    expect(screen.getByText('Oportunidade #1042')).toBeInTheDocument();
    expect(
      screen.getAllByRole('status').some((el) => el.textContent === 'status de teste'),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: /Aplicar na simulação/i }));
    expect(screen.getByText(/Simulação aplicada/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reproduzir sequência/i }));
    expect(onReplay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Abrir demo interativa/i }));
    expect(onSandbox).toHaveBeenCalledTimes(1);
  });

  it('omite o link do sandbox quando callback não é fornecido', () => {
    render(<HeroCommandCenter statusMessage="ok" onReplaySequence={vi.fn()} />);

    expect(
      screen.queryByRole('button', { name: /Abrir demo interativa/i }),
    ).not.toBeInTheDocument();
  });
});

describe('useHeroN1Motion', () => {
  it('inicia reproduzindo e conclui a sequência após o timeout', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useHeroN1Motion());

      expect(result.current.isPlaying).toBe(true);
      expect(result.current.statusMessage).toMatch(/Demonstração ilustrativa/);

      act(() => {
        vi.advanceTimersByTime(3300);
      });
      expect(result.current.statusMessage).toMatch(/Sequência concluída/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('replaySequence reinicia a sequência e atualiza status', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useHeroN1Motion());

      act(() => {
        result.current.replaySequence();
      });
      expect(result.current.statusMessage).toMatch(/Reproduzindo sequência/);

      act(() => {
        vi.advanceTimersByTime(50);
      });
      expect(result.current.isPlaying).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
