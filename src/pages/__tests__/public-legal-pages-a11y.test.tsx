import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DsrShell } from '../../features/lgpd/pages/dsrShared.js';
import PrivacyPolicy from '../PrivacyPolicy.js';
import TermsOfUse from '../TermsOfUse.js';

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

describe.each([
  ['Política de Privacidade', PrivacyPolicy],
  ['Termos de Uso', TermsOfUse],
])('página pública %s (consistência de jornada/a11y)', (titulo, Page) => {
  it('expõe SkipLink e landmark main focável contendo o h1', () => {
    render(React.createElement(Page));

    const skip = screen.getByRole('link', { name: 'Pular para o conteúdo principal' });
    expect(skip).toHaveAttribute('href', '#main-content');

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(within(main).getByRole('heading', { level: 1, name: titulo })).toBeInTheDocument();
  });

  it('SkipLink move o foco de teclado para o conteúdo principal', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(React.createElement(Page));

    fireEvent.click(screen.getByRole('link', { name: 'Pular para o conteúdo principal' }));

    expect(document.activeElement).toBe(screen.getByRole('main'));
    expect(window.location.hash).toBe('#main-content');
  });
});

describe('DsrShell — páginas públicas DSR/LGPD (verificar/acompanhamento)', () => {
  it('expõe SkipLink e landmark main focável contendo o h1', () => {
    Element.prototype.scrollIntoView = vi.fn();
    render(
      React.createElement(
        DsrShell,
        { title: 'Acompanhamento da sua solicitação' },
        React.createElement('p', null, 'Conteúdo'),
      ),
    );

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(
      within(main).getByRole('heading', { level: 1, name: 'Acompanhamento da sua solicitação' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('link', { name: 'Pular para o conteúdo principal' }));
    expect(document.activeElement).toBe(main);
  });
});

vi.mock('../../lib/api.js', () => ({
  api: { get: vi.fn(() => new Promise(() => {})), post: vi.fn() },
}));

describe('PublicBookingPage — página pública de agendamento', () => {
  it('estado de carregamento expõe SkipLink e landmark main focável', async () => {
    const { MemoryRouter, Route, Routes } = await import('react-router-dom');
    const { PublicBookingPage } = await import(
      '../../features/calendar/components/PublicBookingPage.js'
    );
    Element.prototype.scrollIntoView = vi.fn();
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/agendar/teste'] },
        React.createElement(
          Routes,
          null,
          React.createElement(Route, { path: '/agendar/:slug', element: React.createElement(PublicBookingPage) }),
        ),
      ),
    );
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    fireEvent.click(screen.getByRole('link', { name: 'Pular para o conteúdo principal' }));
    expect(document.activeElement).toBe(main);
  });
});

vi.mock('../../lib/auth-client.js', () => ({
  authClient: { changePassword: vi.fn(), signOut: vi.fn() },
}));

describe('ChangePasswordGate — tela cheia de troca de senha', () => {
  it('expõe SkipLink e landmark main focável contendo o h1', async () => {
    const { ChangePasswordGate } = await import(
      '../../features/auth/components/ChangePasswordGate.js'
    );
    Element.prototype.scrollIntoView = vi.fn();
    render(React.createElement(ChangePasswordGate));
    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');
    expect(within(main).getByRole('heading', { level: 1 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Pular para o conteúdo principal' }));
    expect(document.activeElement).toBe(main);
  });
});

vi.mock('../../contexts/BrandContext.js', () => ({
  useBrand: () => ({ brandInfo: { slogan: 'Operação comercial conectada' } }),
}));
vi.mock('../../contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }),
}));

describe('ResetPasswordScreen — página pública de redefinição', () => {
  it('expõe h1, SkipLink e landmark main focável', async () => {
    const { MemoryRouter } = await import('react-router-dom');
    const { ResetPasswordScreen } = await import(
      '../../features/auth/components/ResetPasswordScreen.js'
    );
    Element.prototype.scrollIntoView = vi.fn();
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/reset-password'] },
        React.createElement(ResetPasswordScreen),
      ),
    );
    const main = screen.getByRole('main');
    expect(
      within(main).getByRole('heading', { level: 1, name: 'Redefinir senha' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Pular para o conteúdo principal' }));
    expect(document.activeElement).toBe(main);
  });
});

describe('GoogleLoginModal — diálogo de login', () => {
  it('expõe role dialog modal rotulado, recebe foco e fecha com Escape', async () => {
    const { GoogleLoginModal } = await import(
      '../../features/auth/components/GoogleLoginModal.js'
    );
    const onClose = vi.fn();
    render(
      React.createElement(GoogleLoginModal, { isOpen: true, onClose, selectedBrand: null }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Fazer login' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(dialog);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('PublicBookingPage — autocomplete do formulário público', () => {
  it('campos pessoais declaram autoComplete para preenchimento assistido', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const source = readFileSync(
      join(process.cwd(), 'src/features/calendar/components/PublicBookingPage.tsx'),
      'utf8',
    );
    for (const token of ['name', 'email', 'tel', 'organization']) {
      expect(source).toContain(`autoComplete="${token}"`);
    }
  });
});

describe('Telas de senha — autocomplete para gerenciadores', () => {
  it('reset e gate declaram current-password/new-password', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const reset = readFileSync(
      join(process.cwd(), 'src/features/auth/components/ResetPasswordScreen.tsx'),
      'utf8',
    );
    const gate = readFileSync(
      join(process.cwd(), 'src/features/auth/components/ChangePasswordGate.tsx'),
      'utf8',
    );
    expect(reset.match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(gate).toContain('autoComplete="current-password"');
    expect(gate.match(/autoComplete="new-password"/g)).toHaveLength(2);
  });
});
