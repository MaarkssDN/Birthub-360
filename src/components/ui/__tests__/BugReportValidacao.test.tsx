import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useActivePlaybook.js', () => ({
  useActivePlaybook: () => ({ playbook: 'sintetico' }),
}));
vi.mock('../../../hooks/useFeatureFlags.js', () => ({
  useFeatureFlag: () => true,
}));
const create = vi.fn(async () => undefined);
vi.mock('../../../features/bug-reports/bugReport.api.js', () => ({
  bugReportApi: { create: (...args: unknown[]) => create(...(args as [])) },
}));

import { BugReportButton } from '../BugReportButton.js';

afterEach(() => {
  cleanup();
  create.mockClear();
});

describe('BugReport — validação anunciada (WCAG 3.3.1)', () => {
  it('whitespace-only não envia em silêncio: erro por campo, foco no primeiro', () => {
    render(<BugReportButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Reportar um problema' }));
    const titulo = screen.getByLabelText(/Título \(obrigatório\)/);
    const descricao = screen.getByLabelText(/O que aconteceu\? \(obrigatório\)/);
    fireEvent.change(titulo, { target: { value: '   ' } });
    fireEvent.change(descricao, { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar relato' }));

    expect(create).not.toHaveBeenCalled();
    expect(screen.getByText('Informe um título para o relato.')).toHaveAttribute('role', 'alert');
    expect(screen.getByText('Descreva o que aconteceu.')).toHaveAttribute('role', 'alert');
    expect(titulo).toHaveAttribute('aria-invalid', 'true');
    expect(titulo).toHaveAttribute('aria-describedby', 'bug-report-title-erro');
    expect(descricao).toHaveAttribute('aria-invalid', 'true');
    expect(document.activeElement).toBe(titulo);

    // Digitar limpa o erro do campo.
    fireEvent.change(titulo, { target: { value: 'Botão não responde' } });
    expect(screen.queryByText('Informe um título para o relato.')).toBeNull();
    expect(titulo).not.toHaveAttribute('aria-invalid');
  });
});
