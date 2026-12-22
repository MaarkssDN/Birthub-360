import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Landing360LoginDossier } from '@/features/landing/pages/landing360/Landing360LoginDossier';

describe('Landing360LoginDossier', () => {
  it('não simula telemetria nem certificações não comprovadas', () => {
    const { container } = render(<Landing360LoginDossier />);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/ONLINE/i);
    expect(text).not.toMatch(/zero alucinação/i);
    expect(text).not.toMatch(/SOC-2|ISO 27001/i);
    expect(text).toMatch(/ACESSO RESTRITO/);
  });

  it('mantém hierarquia de títulos h1 → h2 sem salto', () => {
    render(<Landing360LoginDossier />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(3);
    expect(screen.queryByRole('heading', { level: 4 })).not.toBeInTheDocument();
  });
});
