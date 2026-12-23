// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, useI18n } from '../index.js';

function Probe() {
  const { locale, setLocale, t } = useI18n();
  return (
    <div>
      <span>{locale}</span>
      <span>{t('common.open')}</span>
      <button type="button" onClick={() => setLocale('en-US')}>
        trocar
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('I18nProvider com storage bloqueado', () => {
  it('getItem lançando não derruba o provider e cai para pt-BR', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage bloqueado');
    });
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText('pt-BR')).toBeInTheDocument();
    expect(screen.getByText('Abrir')).toBeInTheDocument();
  });

  it('setItem lançando não derruba render nem troca de locale', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota/storage bloqueado');
    });
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByText('trocar'));
    expect(screen.getByText('en-US')).toBeInTheDocument();
    expect(screen.getByText('Open')).toBeInTheDocument();
  });
});
