// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../../i18n/index.js';
import { FirstStepsChecklist } from '../FirstStepsChecklist.js';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const mockUseAuth = vi.fn();
vi.mock('../../../contexts/AuthContext.js', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderChecklist() {
  return render(
    <MemoryRouter>
      <I18nProvider>
        <FirstStepsChecklist />
      </I18nProvider>
    </MemoryRouter>,
  );
}

describe('FirstStepsChecklist', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockNavigate.mockReset();
    mockUseAuth.mockReturnValue({
      currentUser: { id: 'user-1', role: 'VISUALIZADOR' },
    });
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it('não renderiza quando não há currentUser autenticado', () => {
    mockUseAuth.mockReturnValue({ currentUser: null });
    const { container } = renderChecklist();
    expect(container.firstChild).toBeNull();
  });

  it('renderiza mesmo quando o tour já foi visto (tour não dispensa o checklist)', () => {
    window.localStorage.setItem('@prospector:has_seen_tour', 'true');
    window.localStorage.setItem('@birthhub360:tour:seen:user-1', 'true');
    renderChecklist();
    expect(screen.getByText('Primeiros passos')).toBeInTheDocument();
    // R1 (G4 Silas): a UI declara que o progresso é estado local.
    expect(
      screen.getByText(/Progresso salvo só neste navegador e dispositivo/),
    ).toBeInTheDocument();
  });

  it('migra a dispensa global legada para o usuário e remove a global', () => {
    window.localStorage.setItem('@birthhub360:first-steps:dismissed', 'true');
    const { container, unmount } = renderChecklist();
    expect(container.firstChild).toBeNull();
    expect(
      window.localStorage.getItem('@birthhub360:first-steps:user-1:VISUALIZADOR:dismissed'),
    ).toBe('true');
    expect(window.localStorage.getItem('@birthhub360:first-steps:dismissed')).toBeNull();
    unmount();

    // Próximo usuário no mesmo browser vê o checklist.
    mockUseAuth.mockReturnValue({
      currentUser: { id: 'user-2', role: 'VISUALIZADOR' },
    });
    renderChecklist();
    expect(screen.getByText('Primeiros passos')).toBeInTheDocument();
  });

  it('não renderiza quando dispensado globalmente ou por chave do usuário', () => {
    window.localStorage.setItem('@birthhub360:first-steps:user-1:VISUALIZADOR:dismissed', 'true');
    const { container } = renderChecklist();
    expect(container.firstChild).toBeNull();
  });

  it('renderiza os passos do papel, permite marcar/desmarcar, navegar e dispensar', () => {
    renderChecklist();

    expect(screen.getByText('Primeiros passos')).toBeInTheDocument();
    expect(screen.getByText('0 de 5 concluídos (0%)')).toBeInTheDocument();

    expect(screen.getAllByText('Próximo passo')).toHaveLength(1);
    expect(screen.getByText(/Que bom ver você · Comece pelo próximo passo abaixo/)).toBeInTheDocument();
    expect(screen.getByText('Faltam 5 passo(s)')).toBeInTheDocument();
    const completeButtons = screen.getAllByRole('button', { name: 'Marcar como concluído' });
    expect(completeButtons).toHaveLength(5);

    fireEvent.click(completeButtons[0]);
    expect(screen.getByText('Bom começo')).toBeInTheDocument();
    expect(screen.getByText('1 de 5 concluídos (20%)')).toBeInTheDocument();
    // A11y: barra rotulada pelo título, valor textual e anúncio ao vivo.
    const bar = screen.getByRole('progressbar', { name: 'Primeiros passos' });
    expect(bar).toHaveAttribute('aria-valuetext', '1 de 5 concluídos (20%)');
    expect(screen.getByText('1 de 5 concluídos (20%)')).toHaveAttribute('aria-live', 'polite');

    const completedBtn = screen.getByRole('button', { name: 'Concluído' });
    expect(completedBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(completedBtn);
    expect(screen.getByText('0 de 5 concluídos (0%)')).toBeInTheDocument();
    expect(screen.queryByText(/Tudo pronto/)).not.toBeInTheDocument();

    const remainingButtons = screen.getAllByRole('button', { name: 'Marcar como concluído' });
    for (const btn of remainingButtons.slice(0, 2)) {
      fireEvent.click(btn);
    }
    expect(screen.getByText('Continue assim')).toBeInTheDocument();
    fireEvent.click(remainingButtons[2]);
    expect(screen.getByText('Ótimo ritmo')).toBeInTheDocument();
    expect(screen.getByText('Quase lá')).toBeInTheDocument();
    fireEvent.click(remainingButtons[3]);
    expect(screen.getByText('Você já passou da metade')).toBeInTheDocument();
    expect(screen.getByText('Reta final')).toBeInTheDocument();
    expect(screen.getByText('Falta só 1 passo')).toBeInTheDocument();
    fireEvent.click(remainingButtons[4]);
    expect(screen.getByText('5 de 5 concluídos (100%)')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Tudo pronto.*Parabéns, você chegou ao fim · Obrigado por acompanhar · Bom trabalho · Você conseguiu · Pronto para explorar · Tudo pronto por aqui · Boa jornada · Muito sucesso · Boa conquista · Seguimos juntos · Conte conosco · Até logo/);

    const openButtons = screen.getAllByRole('button', { name: /Abrir/i });
    fireEvent.click(openButtons[0]);
    expect(mockNavigate).toHaveBeenCalledWith('/app/workspace');

    const dismissBtn = screen.getByRole('button', { name: 'Dispensar checklist' });
    fireEvent.click(dismissBtn);
    expect(screen.queryByText('Primeiros passos')).not.toBeInTheDocument();
    expect(
      window.localStorage.getItem('@birthhub360:first-steps:user-1:VISUALIZADOR:dismissed'),
    ).toBe('true');
  });

  it('recupera estado salvo do localStorage, ignora JSON inválido e oculta quando tudo concluído', () => {
    window.localStorage.setItem(
      '@birthhub360:first-steps:anonymous:unknown:completed',
      '{json-invalido',
    );
    mockUseAuth.mockReturnValue({
      currentUser: { id: undefined, role: '' },
    });

    const { unmount } = renderChecklist();
    expect(screen.getByText('0 de 5 concluídos (0%)')).toBeInTheDocument();
    unmount();

    window.localStorage.setItem(
      '@birthhub360:first-steps:user-1:VISUALIZADOR:completed',
      JSON.stringify({ naoEhArray: true }),
    );
    mockUseAuth.mockReturnValue({
      currentUser: { id: 'user-1', role: 'VISUALIZADOR' },
    });
    const { unmount: unmountNonArray } = renderChecklist();
    expect(screen.getByText('0 de 5 concluídos (0%)')).toBeInTheDocument();
    unmountNonArray();

    window.localStorage.setItem(
      '@birthhub360:first-steps:user-1:VISUALIZADOR:completed',
      JSON.stringify(['workspace', 'crm', 'settings', 'dashboard', 'reports']),
    );
    const { container } = renderChecklist();
    expect(container.firstChild).toBeNull();
  });
});
