import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Sigla } from '@/features/landing/components/Sigla';
import { MercadoViewer } from '@/features/landing/components/pillars/viewers/MercadoViewer';
import { OrquestracaoViewer } from '@/features/landing/components/pillars/viewers/OrquestracaoViewer';

describe('Sigla (abbr landing, id4195)', () => {
  it('expõe a expansão no title e em texto sr-only, sem sublinhado', () => {
    const { container } = render(
      <Sigla sigla="LGPD" expansao="Lei Geral de Proteção de Dados" />,
    );
    const abbr = container.querySelector('abbr');
    expect(abbr).not.toBeNull();
    expect(abbr).toHaveAttribute('title', 'Lei Geral de Proteção de Dados');
    expect(abbr).toHaveClass('no-underline');
    expect(abbr?.textContent).toContain('LGPD');
    expect(abbr?.textContent).toContain('(Lei Geral de Proteção de Dados)');
    expect(abbr?.querySelector('.sr-only')?.textContent).toContain(
      'Lei Geral de Proteção de Dados',
    );
  });

  it('MercadoViewer expande ICP e CNAE', () => {
    const { container } = render(<MercadoViewer theme="dark" />);
    const titles = [...container.querySelectorAll('abbr')].map((a) =>
      a.getAttribute('title'),
    );
    expect(titles).toContain('perfil de cliente ideal');
    expect(titles).toContain('Classificação Nacional de Atividades Econômicas');
  });

  it('OrquestracaoViewer expande SLA, SDR e BANT', () => {
    const { container } = render(<OrquestracaoViewer theme="dark" />);
    const titles = [...container.querySelectorAll('abbr')].map((a) =>
      a.getAttribute('title'),
    );
    expect(titles).toContain('acordo de nível de serviço');
    expect(titles).toContain('representante de desenvolvimento de vendas');
    expect(titles).toContain('orçamento, autoridade, necessidade e prazo');
    expect(screen.getByText(/Restante: 25 min/)).toBeInTheDocument();
  });
});
