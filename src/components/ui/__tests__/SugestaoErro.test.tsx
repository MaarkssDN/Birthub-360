import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Pagination } from '../Pagination.js';

afterEach(cleanup);

// WCAG 3.3.1/3.3.3: erro identificado em texto com sugestão de correção,
// nunca correção silenciosa (clamp/reset) sem a pessoa saber.
describe('sugestão de erro — salto de página (WCAG 3.3.1/3.3.3)', () => {
  it('página fora da faixa: alerta com a faixa, aria-invalid, sem navegar', () => {
    const onPageChange = vi.fn();
    render(<Pagination page={1} totalPages={10} onPageChange={onPageChange} />);
    const salto = screen.getByLabelText('Ir para a página');
    fireEvent.change(salto, { target: { value: '99' } });
    fireEvent.keyDown(salto, { key: 'Enter' });
    expect(onPageChange).not.toHaveBeenCalled();
    const alerta = screen.getByRole('alert');
    expect(alerta.textContent).toContain('Informe um número entre 1 e 10.');
    expect(salto.getAttribute('aria-invalid')).toBe('true');
    expect(salto.getAttribute('aria-describedby')).toContain(alerta.id);
    // Valor digitado preservado p/ corrigir, não resetado em silêncio.
    expect((salto as HTMLInputElement).value).toBe('99');
  });

  it('corrigir o valor limpa o erro e o Enter válido navega', () => {
    const onPageChange = vi.fn();
    render(<Pagination page={1} totalPages={10} onPageChange={onPageChange} />);
    const salto = screen.getByLabelText('Ir para a página');
    fireEvent.change(salto, { target: { value: '0' } });
    fireEvent.keyDown(salto, { key: 'Enter' });
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.change(salto, { target: { value: '3' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.keyDown(salto, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
});
