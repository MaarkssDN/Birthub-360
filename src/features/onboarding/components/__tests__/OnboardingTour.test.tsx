// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildTourStorageKey, LEGACY_TOUR_STORAGE_KEY } from '../../tourStorage.js';
import { OnboardingTour } from '../OnboardingTour.js';

vi.mock('../../../../components/ui/BrandOrb.js', () => ({
  BrandOrb: () => <div>BRAND_ORB</div>,
}));
vi.mock('../../../../contexts/ThemeContext.js', () => ({
  useTheme: () => ({ theme: 'dark' }),
}));
vi.mock('../../../../lib/soundEffects.js', () => ({
  SoundFX: { playClick: vi.fn() },
}));

describe('OnboardingTour (Agente 37 Suri)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    window.localStorage.clear();
  });

  function renderTour(userId = 'user-1') {
    const result = render(<OnboardingTour userId={userId} />);
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    return result;
  }

  it('aparece após o delay para usuário que ainda não viu', () => {
    render(<OnboardingTour userId="user-1" />);
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText(/Bem-vindo/)).toBeInTheDocument();
    // R1 (G4 Silas): a UI declara que "já viu" é estado local.
    expect(
      screen.getByText(/Este tour é lembrado só neste navegador e dispositivo/),
    ).toBeInTheDocument();
    // A11y: diálogo rotulado, passo anunciado e posição no tour.
    expect(screen.getByRole('dialog', { name: 'Tour de boas-vindas' })).toBeInTheDocument();
    expect(screen.getByText('Passo 1 de 4')).toBeInTheDocument();
    expect(screen.getByText(/Que bom ver você · Vamos começar/)).toBeInTheDocument();
    expect(screen.getByText('Faltam 3 passo(s)')).toBeInTheDocument();
  });

  it('não aparece quando este usuário já viu', () => {
    window.localStorage.setItem(buildTourStorageKey('user-1'), 'true');
    renderTour();
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
  });

  it('aparece para outro usuário mesmo se um já viu (chave por usuário)', () => {
    window.localStorage.setItem(buildTourStorageKey('user-a'), 'true');
    renderTour('user-b');
    expect(screen.getByText(/Bem-vindo/)).toBeInTheDocument();
  });

  it('pular grava a chave do usuário e não grava a legada', () => {
    renderTour();
    fireEvent.click(screen.getByRole('button', { name: /Pular Tour/ }));
    expect(window.localStorage.getItem(buildTourStorageKey('user-1'))).toBe('true');
    expect(window.localStorage.getItem(LEGACY_TOUR_STORAGE_KEY)).toBeNull();
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
  });

  it('Esc dispensa o tour como pular', () => {
    renderTour();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(window.localStorage.getItem(buildTourStorageKey('user-1'))).toBe('true');
    expect(screen.queryByText(/Bem-vindo/)).not.toBeInTheDocument();
  });

  it('anterior volta ao passo prévio e some no primeiro', () => {
    renderTour();
    expect(screen.queryByRole('button', { name: /Anterior/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Avançar/ }));
    expect(screen.getByText('Passo 2 de 4')).toBeInTheDocument();
    expect(screen.getByText('Quase lá')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Anterior/ }));
    expect(screen.getByText('Passo 1 de 4')).toBeInTheDocument();
  });

  it('setas navegam entre passos sem fechar no último', () => {
    renderTour();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('Passo 2 de 4')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(screen.getByText('Passo 1 de 4')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(screen.getByText('Passo 4 de 4')).toBeInTheDocument();
    expect(screen.getByText(/Parabéns, você chegou ao fim · Obrigado por acompanhar · Bom trabalho · Você conseguiu · Pronto para explorar · Tudo pronto por aqui · Boa jornada · Muito sucesso · Boa conquista · Seguimos juntos · Conte conosco · Até logo · Volte sempre/)).toBeInTheDocument();
    expect(screen.getByText('Último passo')).toBeInTheDocument();
  });

  it('indicador de passo leva direto ao passo', () => {
    renderTour();
    fireEvent.click(screen.getByRole('button', { name: 'Passo 3 de 4' }));
    expect(screen.getByText('Você já passou da metade')).toBeInTheDocument();
    expect(screen.getByText('Reta final')).toBeInTheDocument();
    expect(screen.getByText('Falta só 1 passo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Passo 3 de 4' })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  it('avançar até o fim e concluir grava a chave do usuário', () => {
    renderTour();
    for (let i = 0; i < 3; i++) {
      fireEvent.click(screen.getByRole('button', { name: /Avançar/ }));
    }
    fireEvent.click(screen.getByRole('button', { name: /Começar/ }));
    expect(window.localStorage.getItem(buildTourStorageKey('user-1'))).toBe('true');
    expect(window.localStorage.getItem(LEGACY_TOUR_STORAGE_KEY)).toBeNull();
  });
});
