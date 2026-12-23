import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, screen, cleanup } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../../mocks/server';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ currentUser: { id: 'u1', role: 'ADMIN' } }),
}));
vi.mock('@/hooks/useActivePlaybook', () => ({
  useActivePlaybook: () => ({ playbook: null, info: null }),
}));

import { ActiveRecordProvider } from '@/contexts/ActiveRecordContext';
import { LeadDetailDrawer } from '@/features/crm/components/LeadDetailDrawer';

afterEach(() => {
  cleanup();
  server.resetHandlers();
});

function renderDrawer() {
  return render(
    <ActiveRecordProvider>
      <LeadDetailDrawer leadId="lead-1" onClose={() => {}} onChanged={() => {}} />
    </ActiveRecordProvider>,
  );
}

describe('LeadDetailDrawer — estados canônicos', () => {
  it('erro de rede é alert com retry (drawer aberto, sem fechar)', async () => {
    server.use(
      http.get('/api/leads/lead-1', () =>
        HttpResponse.json({ success: false, error: 'Banco indisponível' }, { status: 500 }),
      ),
      http.get('/api/team/assignable', () =>
        HttpResponse.json({ success: true, data: { owners: [] } }),
      ),
    );
    renderDrawer();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Não foi possível carregar o lead');
    expect(screen.getByRole('button', { name: /Tentar novamente/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Fechar' })).toBeTruthy();
  });

  it('loading inicial anuncia role=status com aria-busy', () => {
    server.use(
      http.get('/api/leads/lead-1', () => new Promise(() => {})),
      http.get('/api/team/assignable', () =>
        HttpResponse.json({ success: true, data: { owners: [] } }),
      ),
    );
    renderDrawer();
    expect(screen.getByRole('status')).toHaveAttribute('aria-busy', 'true');
  });
});
