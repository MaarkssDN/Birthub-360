import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from '../Input.js';
import { Pagination } from '../Pagination.js';
import { Select } from '../Select.js';
import { Textarea } from '../Textarea.js';

afterEach(cleanup);

// WCAG 1.4.11: limite de controle >= 3:1. --line é decorativo (1,28:1 claro /
// 1,44:1 escuro contra --surface); o token de controle é --border-input
// (3,49:1 claro / 3,16:1 escuro, luminância relativa calculada).
describe('contraste não-textual — borda de controle usa border-input (WCAG 1.4.11)', () => {
  it('primitivos default/cosmic/vancouver/holographic sem border-line decorativa', () => {
    render(
      <>
        <label htmlFor="nome">Nome</label>
        <Input id="nome" />
        <label htmlFor="cosmico">Cósmico</label>
        <Input id="cosmico" variant="cosmic" />
        <label htmlFor="segmento">Segmento</label>
        <Select id="segmento">
          <option value="a">A</option>
        </Select>
        <label htmlFor="obs">Observações</label>
        <Textarea id="obs" variant="holographic" />
      </>,
    );
    for (const nome of ['Nome', 'Cósmico', 'Segmento', 'Observações']) {
      const campo = screen.getByLabelText(nome);
      expect(campo.className).toContain('border-input');
      expect(campo.className).not.toMatch(/(^|\s)border-line(\s|$)/);
    }
  });

  it('Pagination: seletor de tamanho e salto de página com border-input', () => {
    render(
      <Pagination
        page={2}
        totalPages={10}
        onPageChange={() => undefined}
        pageSize={20}
        onPageSizeChange={() => undefined}
      />,
    );
    expect(screen.getByLabelText('Ir para a página').className).toContain('border-input');
    const seletor = document.querySelector('select');
    expect(seletor?.className).toContain('border-input');
  });
});
