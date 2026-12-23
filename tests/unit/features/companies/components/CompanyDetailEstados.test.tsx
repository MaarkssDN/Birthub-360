import { describe, it, expect, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';
import { server } from '../../../../mocks/server';
import { ActiveRecordProvider } from '@/contexts/ActiveRecordContext';
import { CompanyDetail } from '@/features/companies/components/CompanyDetail';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function renderDetail() {
  return render(
    <MemoryRouter>
      <ActiveRecordProvider>
        <CompanyDetail companyId="empresa-1" onBack={() => {}} />
      </ActiveRecordProvider>
    </MemoryRouter>,
  );
}

describe('CompanyDetail — estados canônicos', () => {
  it('erro de carga é alert com retry e NÃO vira "empresa não encontrada"', async () => {
    server.use(
      http.get('/api/companies/empresa-1', () =>
        HttpResponse.json({ success: false, error: 'Banco indisponível' }, { status: 500 }),
      ),
    );
    renderDetail();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar a empresa');
    expect(screen.queryByText(/Empresa não encontrada/)).toBeNull();
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Voltar para Empresas/ })).toBeTruthy();
  });

  it('loading inicial anuncia role=status com aria-busy', () => {
    server.use(http.get('/api/companies/empresa-1', () => new Promise(() => {})));
    renderDetail();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });
});
