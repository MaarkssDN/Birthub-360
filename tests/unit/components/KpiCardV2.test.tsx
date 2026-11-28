// @vitest-environment jsdom
/**
 * Cobertura do PR #549 para KpiCardV2.tsx — hierarquia de valor, delta com
 * direção/inversão, honestidade de dado vazio ("—") e ícone opcional.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { KpiCardV2 } from '../../../src/components/kpi/v2/KpiCardV2.js';

describe('KpiCardV2', () => {
  it('renderiza label e valor formatado', () => {
    render(<KpiCardV2 label="Receita" value="R$ 1.234" />);
    expect(screen.getByText('Receita')).toBeInTheDocument();
    expect(screen.getByText('R$ 1.234')).toBeInTheDocument();
  });

  it('isEmpty mostra "—" em vez do valor (honestidade de dados)', () => {
    const { container } = render(<KpiCardV2 label="Churn" value="0%" isEmpty />);
    // o elemento de valor usa font-mono — o "—" dele substitui o value
    const valueEl = container.querySelector('p.font-mono');
    expect(valueEl?.textContent).toBe('—');
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('delta positivo mostra seta de alta e percentual', () => {
    const { container } = render(<KpiCardV2 label="Leads" value="10" delta={12.34} deltaLabel="vs. mês" />);
    expect(screen.getByText('12.3%')).toBeInTheDocument();
    expect(screen.getByText('vs. mês')).toBeInTheDocument();
    expect(container.querySelector('svg.lucide-arrow-up-right')).not.toBeNull();
  });

  it('delta negativo mostra seta de baixa', () => {
    const { container } = render(<KpiCardV2 label="Conversão" value="5%" delta={-3.5} />);
    expect(screen.getByText('3.5%')).toBeInTheDocument();
    expect(container.querySelector('svg.lucide-arrow-down-right')).not.toBeNull();
  });

  it('delta zero mostra traço neutro', () => {
    const { container } = render(<KpiCardV2 label="Estável" value="7" delta={0} />);
    expect(container.querySelector('svg.lucide-minus')).not.toBeNull();
  });

  it('invertTrend inverte a cor de direção (queda vira positiva)', () => {
    const { container } = render(
      <KpiCardV2 label="Churn" value="2%" delta={-1.2} invertTrend />,
    );
    // direção < 0 com invertTrend → positive → classe success
    const deltaEl = screen.getByText('1.2%').closest('span');
    expect(deltaEl?.className).toContain('text-success-700');
    expect(container.querySelector('svg.lucide-arrow-down-right')).not.toBeNull();
  });

  it('sem delta mostra deltaLabel ou "—"', () => {
    const { rerender } = render(<KpiCardV2 label="X" value="1" />);
    expect(screen.getByText('—')).toBeInTheDocument();

    rerender(<KpiCardV2 label="X" value="1" deltaLabel="novo" />);
    expect(screen.getByText('novo')).toBeInTheDocument();
  });

  it('renderiza ícone quando fornecido', () => {
    render(<KpiCardV2 label="Com ícone" value="9" icon={<span data-testid="ico">i</span>} />);
    expect(screen.getByTestId('ico')).toBeInTheDocument();
  });

  it('aplica className customizada', () => {
    const { container } = render(<KpiCardV2 label="X" value="1" className="minha-classe" />);
    expect(container.firstChild).toHaveClass('minha-classe');
  });
});
