// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PageTitleCard } from '../PageTitleCard.js';

/**
 * Hierarquia de headings do shell (Noa 31, 18/12/2026): toda rota /app/*
 * já renderiza o h1 do AppTopbar (TAB_META[activeTab].label). O título do
 * card de tela é, portanto, h2 por padrão — antes era h1 e duplicava o h1
 * do shell em ~25 telas (uso direto + PageHeader/CommandCenterHeader).
 * Fora do shell, `as="h1"` continua disponível.
 */
describe('PageTitleCard — nível do heading', () => {
  afterEach(cleanup);

  it('padrão é h2 (shell /app já fornece o h1)', () => {
    render(React.createElement(PageTitleCard, { title: 'Empresas' }));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Empresas');
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  });

  it('as="h1" explícito continua h1 (uso fora do shell)', () => {
    render(React.createElement(PageTitleCard, { title: 'Empresas', as: 'h1' }));
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Empresas');
  });
});
