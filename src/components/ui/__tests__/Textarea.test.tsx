import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { Textarea } from '../Textarea.js';

afterEach(() => {
  cleanup();
});

describe('Textarea erro/resize (id4307)', () => {
  it('error força aria-invalid e borda danger mesmo com aria-invalid={false} do chamador', () => {
    render(<Textarea aria-label="Notas" error aria-invalid={false} />);
    const textarea = screen.getByLabelText('Notas');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.className).toContain('border-danger');
    expect(textarea.className).toContain('focus-visible:ring-danger');
  });

  it('errorMessage renderiza mensagem ligada via aria-describedby e aria-errormessage, preservando describedby do chamador', () => {
    render(
      <>
        <span id="ajuda">Máximo de 500 caracteres</span>
        <Textarea aria-label="Notas" aria-describedby="ajuda" errorMessage="Campo obrigatório" />
      </>,
    );
    const textarea = screen.getByLabelText('Notas');
    const message = screen.getByText('Campo obrigatório');
    expect(textarea).toHaveAttribute('aria-invalid', 'true');
    expect(textarea.getAttribute('aria-describedby')).toContain('ajuda');
    expect(textarea.getAttribute('aria-describedby')).toContain(message.id);
    expect(textarea).toHaveAttribute('aria-errormessage', message.id);
  });

  it('sem erro não injeta aria-invalid nem mensagem', () => {
    render(<Textarea aria-label="Notas" />);
    const textarea = screen.getByLabelText('Notas');
    expect(textarea).not.toHaveAttribute('aria-invalid');
    expect(textarea).not.toHaveAttribute('aria-errormessage');
  });

  it('resize-y é o padrão e resize-none do chamador vence', () => {
    const { rerender } = render(<Textarea aria-label="Notas" />);
    expect(screen.getByLabelText('Notas').className).toContain('resize-y');
    rerender(<Textarea aria-label="Notas" className="resize-none" />);
    const textarea = screen.getByLabelText('Notas');
    expect(textarea.className).toContain('resize-none');
    expect(textarea.className).not.toContain('resize-y');
  });
});
