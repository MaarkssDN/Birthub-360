import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../mocks/server';
import { CompanyList } from '@/features/companies/components/CompanyList';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function renderList() {
  return render(
    <MemoryRouter>
      <CompanyList />
    </MemoryRouter>,
  );
}

describe('CompanyList — estados canônicos', () => {
  it('erro inicial é alert com retry e não vira "nenhuma empresa"', async () => {
    server.use(
      http.get('/api/companies', () =>
        HttpResponse.json({ success: false, error: 'Banco indisponível' }, { status: 500 }),
      ),
    );
    renderList();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar as empresas');
    expect(screen.queryByText('Nenhuma empresa cadastrada')).toBeNull();
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
  });

  it('loading inicial anuncia role=status com aria-busy', () => {
    server.use(http.get('/api/companies', () => new Promise(() => {})));
    renderList();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });
});
