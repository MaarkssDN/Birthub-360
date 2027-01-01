import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HeroEditorialHeadline } from '@/features/landing/components/hero-n1/HeroEditorialHeadline';

const baseProps = {
  abVariant: 'A' as const,
  onPrimaryCtaClick: vi.fn(),
  onSecondaryCtaClick: vi.fn(),
  onGoToLogin: vi.fn(),
  onOpenRoiSimulator: vi.fn(),
  onOpenCommandSandbox: vi.fn(),
};

function renderHeadline(overrides: Partial<typeof baseProps> = {}) {
  return render(<HeroEditorialHeadline {...baseProps} {...overrides} />);
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('HeroEditorialHeadline', () => {
  it('renderiza proposta principal, assinatura em 3 frases e CTAs separados', () => {
    renderHeadline();

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      /Veja onde suas vendas travam e o que fazer a seguir/i,
    );
    expect(screen.getByText('Dados que conectam.')).toBeInTheDocument();
    expect(screen.getByText('Inteligência que decide.')).toBeInTheDocument();
    expect(screen.getByText('Execução que acontece.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Solicitar demonstração/i })).toHaveAttribute(
      'href',
      '#demonstracao',
    );
    expect(screen.getByRole('button', { name: /Ver demo interativa/i })).toBeInTheDocument();
  });

  it('CTA primário chama callback, rola até #demonstracao e foca o primeiro input', () => {
    vi.useFakeTimers();
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    render(
      <div>
        <div id="demonstracao">
          <input id="lead-nome" />
        </div>
        <HeroEditorialHeadline {...baseProps} />
      </div>,
    );

    fireEvent.click(screen.getByRole('link', { name: /Solicitar demonstração/i }));
    expect(baseProps.onPrimaryCtaClick).toHaveBeenCalledTimes(1);
    expect(scrollSpy).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });

    vi.advanceTimersByTime(700);
    expect(document.getElementById('lead-nome')).toBe(document.activeElement);
    vi.useRealTimers();
  });

  it('CTA secundário abre a demo interativa', () => {
    renderHeadline();
    fireEvent.click(screen.getByRole('button', { name: /Ver demo interativa/i }));
    expect(baseProps.onSecondaryCtaClick).toHaveBeenCalledTimes(1);
    expect(baseProps.onOpenCommandSandbox).toHaveBeenCalledTimes(1);
  });

  it('mantém hierarquia limpa no hero sem links duplicados de simulador, módulos ou entrar', () => {
    renderHeadline();
    expect(screen.queryByRole('button', { name: /Simular pipeline em risco/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Explorar 11 módulos/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Entrar/i })).not.toBeInTheDocument();
  });
});
