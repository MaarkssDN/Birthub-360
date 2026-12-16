// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { organizationModulesApi } from '../../organizationModules.api.js';
import { SetupWizard } from '../SetupWizard.js';

vi.mock('../../../../hooks/useOrganizationModules.js', () => ({
  useOrganizationModules: () => ({
    data: null,
    error: null,
    isLoading: false,
    reload: vi.fn(),
  }),
  setOrganizationModulesCache: vi.fn(),
}));
vi.mock('../../organizationModules.api.js', () => ({
  organizationModulesApi: {
    setAll: vi.fn(),
    completeOnboarding: vi.fn(),
  },
  describeOrganizationModulesError: () => 'erro',
}));

describe('SetupWizard (Agente 37 Suri)', () => {
  afterEach(() => cleanup());

  it('mostra indicador de passo 1 de 2', () => {
    render(<SetupWizard />);
    expect(screen.getByText(/Passo 1 de 2 · Falta só 1 passo · Que bom ver você · Vamos começar/)).toBeInTheDocument();
  });

  it('card selecionável expõe aria-pressed e alterna ao clicar', () => {
    render(<SetupWizard />);
    const card = screen.getByRole('button', { name: 'Prospecção LDR' });
    expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('1 módulo(s) selecionado(s)')).toBeInTheDocument();
    fireEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('2 módulo(s) selecionado(s)')).toBeInTheDocument();
    fireEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('1 módulo(s) selecionado(s)')).toBeInTheDocument();
  });

  it('card obrigatório e em breve não são botões focáveis', () => {
    render(<SetupWizard />);
    expect(screen.queryByRole('button', { name: /CRM Comercial/ })).not.toBeInTheDocument();
    expect(screen.getByText('Módulo Base Obrigatório')).toBeInTheDocument();
    expect(screen.getAllByText('Em Breve').length).toBeGreaterThan(0);
    for (const label of screen.getAllByText('Em Breve')) {
      expect(label.closest('[role="button"]')).toBeNull();
    }
  });

  it('troca de passo move o foco para o título do novo passo', () => {
    render(<SetupWizard />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar/ }));
    expect(screen.getByRole('heading', { name: 'Confirmar configuração' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: /Voltar/ }));
    expect(
      screen.getByRole('heading', { name: 'Bem-vindo(a) ao Birth Hub 360' }),
    ).toHaveFocus();
  });

  it('salvando expõe aria-busy e trava voltar', () => {
    vi.mocked(organizationModulesApi.setAll).mockImplementationOnce(
      () => new Promise(() => {}),
    );
    render(<SetupWizard />);
    fireEvent.click(screen.getByRole('button', { name: /Continuar/ }));
    fireEvent.click(screen.getByRole('button', { name: /Salvar e ir para o Dashboard/ }));
    expect(screen.getByRole('button', { name: /Salvando/ })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(screen.getByRole('button', { name: /Voltar/ })).toBeDisabled();
  });

  it('passo 2 resume nominalmente os módulos selecionados', () => {
    render(<SetupWizard />);
    fireEvent.click(screen.getByRole('button', { name: 'Prospecção LDR' }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar/ }));
    expect(screen.getByText(/Passo 2 de 2 · Último passo · Reta final · Parabéns, você chegou ao fim · Obrigado por acompanhar · Bom trabalho · Você conseguiu · Pronto para explorar · Tudo pronto por aqui · Boa jornada · Muito sucesso · Boa conquista · Seguimos juntos · Conte conosco · Até logo · Volte sempre/)).toBeInTheDocument();
    expect(screen.getByText('Módulos selecionados')).toBeInTheDocument();
    expect(screen.getByText('CRM Comercial')).toBeInTheDocument();
    expect(screen.getByText('Prospecção LDR')).toBeInTheDocument();
  });
});
