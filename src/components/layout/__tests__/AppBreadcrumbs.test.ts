import { cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { AppBreadcrumbs, resolveAutoBreadcrumbs } from '../AppBreadcrumbs.js';

afterEach(() => {
  cleanup();
});

describe('AppBreadcrumbs Component (App Shell)', () => {
  it('renderiza breadcrumbs automáticos a partir do caminho da rota', () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/app/crm'] },
        React.createElement(AppBreadcrumbs, null),
      ),
    );

    expect(screen.getByRole('navigation', { name: /navegação estrutural/i })).toBeInTheDocument();
    expect(screen.getByText('Início')).toBeInTheDocument();
    expect(screen.getByText('Pipeline CRM')).toBeInTheDocument();
  });

  it('renderiza caminho aninhado com sub-rotas corretamente', () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/app/market-intelligence/hub'] },
        React.createElement(AppBreadcrumbs, null),
      ),
    );

    expect(screen.getByText('Início')).toBeInTheDocument();
    expect(screen.getByText('Inteligência de Mercado')).toBeInTheDocument();
    expect(screen.getByText('Hub de Inteligência')).toBeInTheDocument();
  });

  it('marca o último item como aria-current="page"', async () => {
    render(
      React.createElement(
        MemoryRouter,
        { initialEntries: ['/app/prospect'] },
        React.createElement(AppBreadcrumbs, null),
      ),
    );

    const currentPage = screen.getByText('Prospecção');
    await expect(currentPage).toHaveAttribute('aria-current', 'page');
  });
});

describe('AppBreadcrumbs id cru/alvo (id4355)', () => {
  it('não expõe uuid cru nem linka intermediário sem rota', () => {
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    render(React.createElement(MemoryRouter, { initialEntries: [`/app/market-intelligence/accounts/${uuid}`] }, React.createElement(AppBreadcrumbs, null)));
    expect(screen.queryByText(new RegExp(uuid, 'i'))).not.toBeInTheDocument();
    expect(screen.getByText('Conta')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Contas').closest('a')).toBeNull();
  });
  it('link da trilha tem alvo mínimo de 44px e title', () => {
    render(React.createElement(MemoryRouter, { initialEntries: ['/app/market-intelligence/hub'] }, React.createElement(AppBreadcrumbs, null)));
    const link = screen.getByText('Inteligência de Mercado').closest('a');
    expect(link?.className).toContain('min-h-[44px]');
    expect(link).toHaveAttribute('title', 'Inteligência de Mercado');
describe('resolveAutoBreadcrumbs — sem link para rota inexistente nem id cru', () => {
  it('Conta 360: trilha própria, sem /accounts e sem o id', () => {
    const items = resolveAutoBreadcrumbs(
      '/app/market-intelligence/accounts/123e4567-e89b-12d3-a456-426614174000',
    );
    expect(items).toEqual([
      { label: 'Início', href: '/app' },
      { label: 'Inteligência de Mercado', href: '/app/market-intelligence' },
      { label: 'Conta 360', current: true },
    ]);

  it('prefixo intermediário real continua linkável', () => {
    const items = resolveAutoBreadcrumbs('/app/intelligence/elite-agent');
    expect(items[1]).toMatchObject({ href: '/app/intelligence' });
    expect(items[2].current).toBe(true);

  it('segmento intermediário desconhecido não vira link e id vira Detalhe', () => {
    const items = resolveAutoBreadcrumbs('/app/modulo-inexistente/42');
    expect(items[1].href).toBeUndefined();
    expect(items[2]).toEqual({ label: 'Detalhe', current: true });
  });
});
