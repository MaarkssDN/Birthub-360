import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Pagination } from '../Pagination.js';

afterEach(cleanup);

// WCAG 3.2.1/3.2.2: foco/input não muda o contexto sem aviso prévio.
describe('mudança de contexto — Pagination (WCAG 3.2.2)', () => {
  it('sair do campo de salto (blur) não muda a página; Enter muda', () => {
    const onPageChange = vi.fn();
    render(<Pagination page={1} totalPages={10} onPageChange={onPageChange} />);
    const salto = screen.getByLabelText('Ir para a página');
    fireEvent.change(salto, { target: { value: '5' } });
    fireEvent.blur(salto);
    expect(onPageChange).not.toHaveBeenCalled();
    fireEvent.keyDown(salto, { key: 'Enter' });
    expect(onPageChange).toHaveBeenCalledWith(5);
  });

  it('seletor de tamanho avisa que a lista atualiza ao escolher', () => {
    render(
      <Pagination
        page={1}
        totalPages={10}
        onPageChange={() => {}}
        pageSize={20}
        onPageSizeChange={() => {}}
      />,
    );
    const seletor = screen.getByLabelText('Exibir:');
    const hintId = seletor.getAttribute('aria-describedby');
    expect(hintId).toBeTruthy();
    expect(document.getElementById(hintId as string)?.textContent).toContain(
      'A lista atualiza ao escolher.',
    );
  });
});
