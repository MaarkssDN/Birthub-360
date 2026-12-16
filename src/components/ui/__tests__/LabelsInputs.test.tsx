import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from '../Input.js';
import { Select } from '../Select.js';
import { Textarea } from '../Textarea.js';

afterEach(cleanup);

describe('nome acessível e erro — campos ui', () => {
  it('Select com label associado e erro expõe aria-invalid + describedby', () => {
    render(
      <>
        <label htmlFor="segmento">Segmento</label>
        <Select id="segmento" error aria-describedby="segmento-erro">
          <option value="">Selecione</option>
        </Select>
        <p id="segmento-erro">Escolha um segmento.</p>
      </>,
    );
    const campo = screen.getByLabelText('Segmento');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAttribute('aria-describedby', 'segmento-erro');
  });

  it('Textarea com aria-label e erro expõe aria-invalid', () => {
    render(<Textarea aria-label="Observações" error placeholder="Detalhes…" />);
    expect(screen.getByLabelText('Observações')).toHaveAttribute('aria-invalid', 'true');
  });

  it('Input sem erro não marca aria-invalid', () => {
    render(<Input aria-label="Nome da empresa" placeholder="Ex.: Atlas" />);
    expect(screen.getByLabelText('Nome da empresa')).not.toHaveAttribute('aria-invalid');
  });
});
