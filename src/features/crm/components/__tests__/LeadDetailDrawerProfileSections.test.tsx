// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Lead } from '../../../../types/index.js';
import { LeadCompanySection, LeadContactSection } from '../LeadDetailDrawerProfileSections.js';

type Company = NonNullable<Lead['company']>;
type Contact = NonNullable<Lead['contact']>;

const company = (over: Record<string, unknown> = {}): Company => ({ ...over }) as Company;
const contact = (over: Record<string, unknown> = {}): Contact =>
  ({ name: 'Maria Teste', ...over }) as Contact;

describe('LeadCompanySection', () => {
  it('empresa mínima: só o título, sem campos opcionais', () => {
    render(<LeadCompanySection company={company()} />);
    expect(screen.getByRole('heading', { name: /Dados da Empresa/ })).toBeInTheDocument();
    expect(screen.queryByText('CNPJ')).toBeNull();
    expect(screen.queryByText('Website')).toBeNull();
  });

  it('empresa completa: renderiza todos os campos', () => {
    render(
      <LeadCompanySection
        company={company({
          cnpj: '00.000.000/0001-00',
          segment: 'Logística',
          employeeCount: 42,
          website: 'exemplo.test',
          enrichmentStatus: 'Enriquecido',
          enrichmentSource: 'fonte-x',
          capitalSocial: 1500,
          googleRating: 4.5,
          googleReviewsCount: 10,
          technologies: Array.from({ length: 10 }, (_, i) => `Tech${i}`),
        })}
      />,
    );
    expect(screen.getByText('00.000.000/0001-00')).toBeInTheDocument();
    expect(screen.getByText('Logística')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText(/Enriquecido \(fonte-x\)/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?1\.500,00/)).toBeInTheDocument();
    expect(screen.getByText(/★ 4.5/)).toBeInTheDocument();
    expect(screen.getByText(/\(10 avaliações\)/)).toBeInTheDocument();
    expect(screen.getByText('Tech0')).toBeInTheDocument();
    expect(screen.getByText('Tech7')).toBeInTheDocument();
    expect(screen.queryByText('Tech8')).toBeNull();
    const link = screen.getByRole('link', { name: /exemplo\.test/ });
    expect(link).toHaveAttribute('href', 'https://exemplo.test');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('website com protocolo é mantido; status Enriquecendo e outro', () => {
    const { rerender } = render(
      <LeadCompanySection
        company={company({ website: 'http://a.test', enrichmentStatus: 'Enriquecendo' })}
      />,
    );
    expect(screen.getByRole('link')).toHaveAttribute('href', 'http://a.test');
    expect(screen.getByText('Enriquecendo')).toHaveClass('text-amber-500');
    rerender(<LeadCompanySection company={company({ enrichmentStatus: 'Pendente' })} />);
    expect(screen.getByText('Pendente')).toHaveClass('text-ink-2');
  });

  it('omite valores zerados/vazios (funcionários, capital, tecnologias, avaliações)', () => {
    render(
      <LeadCompanySection
        company={company({ employeeCount: 0, capitalSocial: 0, googleRating: 3, technologies: [] })}
      />,
    );
    expect(screen.queryByText('Funcionários')).toBeNull();
    expect(screen.queryByText('Capital Social')).toBeNull();
    expect(screen.queryByText('Tecnologias Identificadas')).toBeNull();
    expect(screen.getByText(/★ 3/)).toBeInTheDocument();
    expect(screen.queryByText(/avaliações/)).toBeNull();
  });
});

describe('LeadContactSection', () => {
  it('só nome: sem papel, e-mail ou telefone', () => {
    render(<LeadContactSection contact={contact()} />);
    expect(screen.getByRole('heading', { name: /Contato Principal/ })).toBeInTheDocument();
    expect(screen.getByText('Maria Teste')).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('contato completo: papel e links mailto/tel', () => {
    render(
      <LeadContactSection
        contact={contact({
          role: 'Diretora',
          email: 'maria@exemplo.test',
          phone: '+5500000000000',
        })}
      />,
    );
    expect(screen.getByText('Diretora')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'maria@exemplo.test' })).toHaveAttribute(
      'href',
      'mailto:maria@exemplo.test',
    );
    expect(screen.getByRole('link', { name: '+5500000000000' })).toHaveAttribute(
      'href',
      'tel:+5500000000000',
    );
  });
});
