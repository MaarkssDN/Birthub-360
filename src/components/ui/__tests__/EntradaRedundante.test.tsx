import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import { Input } from '../Input.js';
import { LoginPage } from '../sign-in-page.js';
import { Textarea } from '../Textarea.js';

afterEach(cleanup);

// WCAG 3.3.7/3.3.8: nada de reentrada redundante, colar bloqueado ou teste
// cognitivo em ui/; autenticação precisa aceitar gerenciador de senhas.
describe('entrada redundante/autenticação acessível (WCAG 3.3.7/3.3.8)', () => {
  it('sign-in-page: e-mail/senha com autoComplete p/ gerenciador de senhas', () => {
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText(/Email Address/)).toHaveAttribute('autocomplete', 'email');
    expect(screen.getByLabelText(/^Password$/)).toHaveAttribute('autocomplete', 'current-password');
  });

  it('primitivos não bloqueiam colar (paste não é prevenido)', () => {
    render(
      <>
        <label htmlFor="nome">Nome</label>
        <Input id="nome" />
        <label htmlFor="obs">Observações</label>
        <Textarea id="obs" />
      </>,
    );
    for (const campo of [screen.getByLabelText('Nome'), screen.getByLabelText('Observações')]) {
      const evento = fireEvent.paste(campo, {
        clipboardData: { getData: () => 'texto colado' },
      });
      expect(evento).toBe(true);
    }
  });
});
