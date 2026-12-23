import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Select } from '../Select.js';

describe('Select erro/chevron (id4287)', () => {
  it('chevron próprio: appearance-none, pr-10 e fundo SVG sem wrapper', () => {
    render(
      <Select aria-label="Estado">
        <option value="sp">São Paulo</option>
      </Select>,
    );
    const select = screen.getByLabelText('Estado');
    expect(select.className).toContain('appearance-none');
    expect(select.className).toContain('pr-10');
    expect(select.style.backgroundImage).toContain('data:image/svg+xml');
    expect(select).not.toHaveAttribute('aria-invalid');
  });

  it('error força aria-invalid mesmo se o chamador passar false', () => {
    render(
      <Select aria-label="Estado" error aria-invalid={false}>
        <option value="sp">São Paulo</option>
      </Select>,
    );
    const select = screen.getByLabelText('Estado');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select.className).toContain('border-danger');
  });

  it('errorMessage renderiza e liga describedby/errormessage preservando o do chamador', () => {
    render(
      <>
        <p id="ajuda">Escolha um estado</p>
        <Select aria-label="Estado" aria-describedby="ajuda" errorMessage="Campo obrigatório">
          <option value="">Selecione</option>
        </Select>
      </>,
    );
    const select = screen.getByLabelText('Estado');
    const message = screen.getByText('Campo obrigatório');
    expect(select).toHaveAttribute('aria-invalid', 'true');
    expect(select.getAttribute('aria-describedby')).toBe(`ajuda ${message.id}`);
    expect(select).toHaveAttribute('aria-errormessage', message.id);
  });

  it('multiple (listbox) não ganha chevron nem appearance-none', () => {
    render(
      <Select aria-label="Estados" multiple>
        <option value="sp">São Paulo</option>
      </Select>,
    );
    const select = screen.getByLabelText('Estados');
    expect(select.className).not.toContain('appearance-none');
    expect(select.style.backgroundImage).toBe('');
  });
});
