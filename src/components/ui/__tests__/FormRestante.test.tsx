import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ playbook: 'sintetico' }),
}));
vi.mock('../../../hooks/useFeatureFlags.js', () => ({
  useFeatureFlag: () => true,
}));
vi.mock('../../../features/bug-reports/bugReport.api.js', () => ({
  bugReportApi: { create: vi.fn(async () => undefined) },
}));

import { BugReportButton } from '../BugReportButton.js';
import { Input } from '../Input.js';
import { Pagination } from '../Pagination.js';
import { Select } from '../Select.js';
import { Textarea } from '../Textarea.js';

afterEach(cleanup);

describe('formulários restante — hint, numérico e obrigatório', () => {
  it('hint dos primitivos é renderizada e somada ao aria-describedby (com erro)', () => {
    render(
      <>
        <label htmlFor="cnpj">CNPJ</label>
        <Input id="cnpj" hint="Só números." errorMessage="CNPJ inválido." />
        <label htmlFor="segmento">Segmento</label>
        <Select id="segmento" hint="Escolha o principal.">
          <option value="a">A</option>
        </Select>
        <label htmlFor="obs">Observações</label>
        <Textarea id="obs" hint="Máximo de 500 caracteres." />
      </>,
    );
    const cnpj = screen.getByLabelText('CNPJ');
    expect(cnpj).toHaveAttribute('aria-describedby', 'cnpj-dica cnpj-erro');
    expect(screen.getByText('Só números.')).toHaveAttribute('id', 'cnpj-dica');
    expect(screen.getByLabelText('Segmento')).toHaveAttribute('aria-describedby', 'segmento-dica');
    expect(screen.getByLabelText('Observações')).toHaveAttribute('aria-describedby', 'obs-dica');
  });

  it('salto de página usa teclado numérico, sem autofill, com faixa anunciada', () => {
    render(<Pagination page={2} totalPages={10} onPageChange={() => undefined} />);
    const salto = screen.getByLabelText('Ir para a página');
    expect(salto).toHaveAttribute('inputmode', 'numeric');
    expect(salto).toHaveAttribute('autocomplete', 'off');
    const hintId = salto.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId as string)).toHaveTextContent(
      'Página entre 1 e 10. Pressione Enter para ir.',
    );
  });

  it('BugReport anuncia obrigatório no rótulo e desliga autofill', () => {
    render(<BugReportButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Reportar um problema' }));
    const titulo = screen.getByLabelText(/Título \(obrigatório\)/);
    expect(titulo).toBeRequired();
    expect(titulo).toHaveAttribute('autocomplete', 'off');
    const descricao = screen.getByLabelText(/O que aconteceu\? \(obrigatório\)/);
    expect(descricao).toBeRequired();
    expect(descricao).toHaveAttribute('autocomplete', 'off');
  });
});
