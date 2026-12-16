import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from '../Input.js';
import { Select } from '../Select.js';
import { Textarea } from '../Textarea.js';

afterEach(cleanup);

describe('mensagem de erro ligada ao campo — ui', () => {
  it('Input com errorMessage renderiza a mensagem e liga via aria-describedby', () => {
    render(
      <>
        <label htmlFor="email">E-mail</label>
        <Input id="email" type="email" errorMessage="Informe um e-mail válido." />
      </>,
    );
    const campo = screen.getByLabelText('E-mail');
    const mensagem = screen.getByText('Informe um e-mail válido.');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    expect(campo).toHaveAttribute('aria-describedby', mensagem.id);
    expect(mensagem.id).toBe('email-erro');
  });

  it('Select soma errorMessage ao aria-describedby existente', () => {
    render(
      <>
        <label htmlFor="segmento">Segmento</label>
        <Select id="segmento" aria-describedby="segmento-dica" errorMessage="Escolha um segmento.">
          <option value="">Selecione</option>
        </Select>
        <p id="segmento-dica">Segmento comercial do lead.</p>
      </>,
    );
    const campo = screen.getByLabelText('Segmento');
    expect(campo).toHaveAttribute('aria-describedby', 'segmento-dica segmento-erro');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
  });

  it('Textarea sem errorMessage não renderiza mensagem nem describedby', () => {
    render(<Textarea aria-label="Observações" placeholder="Detalhes…" />);
    const campo = screen.getByLabelText('Observações');
    expect(campo).not.toHaveAttribute('aria-describedby');
    expect(campo).not.toHaveAttribute('aria-invalid');
  });
});
