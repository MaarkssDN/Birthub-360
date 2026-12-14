import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ info: { label: 'Sintético', description: '' } }),
}));
vi.mock('../../../lib/api.js', () => ({
  api: { post: vi.fn(() => new Promise(() => {})) },
}));
vi.mock('../../../lib/soundEffects.js', () => ({
  SoundFX: { play: vi.fn() },
}));
vi.mock('../../../lib/db.js', () => ({
  analyticsDB: { overview: vi.fn(() => new Promise(() => {})) },
}));

import { AIEmailGenerator } from '../AIEmailGenerator.js';
import { LiveStatsWidget } from '../LiveStatsWidget.js';
import { VirtualTable } from '../VirtualTable.js';

describe('Spinners', () => {
  it('VirtualTable anuncia carregamento via status persistente + aria-busy', () => {
    const columns = [{ key: 'nome', header: 'Nome', render: (r: { nome: string }) => r.nome }];
    const { rerender, container } = render(
      <VirtualTable data={[{ nome: 'Sintético' }]} columns={columns} getRowKey={(r) => r.nome} />,
    );
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    expect(screen.getByRole('table').hasAttribute('aria-busy')).toBe(false);

    rerender(
      <VirtualTable
        data={[{ nome: 'Sintético' }]}
        columns={columns}
        getRowKey={(r) => r.nome}
        loading
      />,
    );
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('Carregando…');
    expect(screen.getByRole('table').getAttribute('aria-busy')).toBe('true');
    // Linhas skeleton não são anunciadas (anúncio é do status).
    for (const row of container.querySelectorAll('[aria-hidden="true"]')) {
      expect(row.getAttribute('role')).toBe('row');
    }
  });

  it('AIEmailGenerator anuncia a geração e o spinner é decorativo', async () => {
    const { container } = render(<AIEmailGenerator />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');

    fireEvent.click(screen.getByRole('button', { name: /Sintetizar E-mail com IA/ }));
    await waitFor(() => expect(status.textContent).toBe('Sintetizando E-mail Inteligente...'));
    expect(screen.getByRole('status')).toBe(status);
    const spinner = container.querySelector('.animate-spin');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
  });

  it('LiveStatsWidget anuncia a primeira conexão e o spinner é decorativo', () => {
    const { container } = render(<LiveStatsWidget />);
    expect(screen.getByRole('status').textContent).toBe('Conectando…');
    const spinner = container.querySelector('.animate-spin');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
  });
});
