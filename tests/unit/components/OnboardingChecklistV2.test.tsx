// @vitest-environment jsdom
/**
 * Cobertura do PR #549 para OnboardingChecklistV2.tsx — persistência em
 * localStorage por tenant+user, toggle de etapas, barra de progresso e
 * renderização de estado marcado.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { OnboardingChecklistV2 } from '../../../src/components/onboarding/v2/OnboardingChecklistV2.js';
import { buildOnboardingStorageKey } from '../../../src/features/onboarding/ui/Checklist.js';

const STEPS = [
  { id: 's1', label: 'Conectar CRM' },
  { id: 's2', label: 'Convidar time' },
  { id: 's3', label: 'Primeiro lead' },
] as const;

const KEY = buildOnboardingStorageKey('tenant-a', 'user-1');

function renderChecklist(props: Partial<Parameters<typeof OnboardingChecklistV2>[0]> = {}) {
  return render(
    <OnboardingChecklistV2
      tenantId="tenant-a"
      userId="user-1"
      steps={STEPS}
      {...props}
    />,
  );
}

beforeEach(() => {
  localStorage.clear();
});

describe('OnboardingChecklistV2', () => {
  it('renderiza título, contador e todas as etapas', () => {
    renderChecklist();
    expect(screen.getByText('Primeiros passos')).toBeInTheDocument();
    expect(screen.getByText('0/3')).toBeInTheDocument();
    expect(screen.getByText('Conectar CRM')).toBeInTheDocument();
    expect(screen.getByText('Convidar time')).toBeInTheDocument();
    expect(screen.getByText('Primeiro lead')).toBeInTheDocument();
  });

  it('marca/desmarca etapa e persiste no localStorage', async () => {
    const user = userEvent.setup();
    renderChecklist();
    const checkbox = screen.getByTestId('v2-onboarding-step-s1');

    await user.click(checkbox);
    expect(checkbox).toBeChecked();
    expect(screen.getByText('1/3')).toBeInTheDocument();

    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    expect(stored).toEqual(['s1']);

    await user.click(checkbox);
    expect(checkbox).not.toBeChecked();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '[]')).toEqual([]);
  });

  it('carrega estado previamente salvo do localStorage', () => {
    localStorage.setItem(KEY, JSON.stringify(['s1', 's3']));
    renderChecklist();
    expect(screen.getByTestId('v2-onboarding-step-s1')).toBeChecked();
    expect(screen.getByTestId('v2-onboarding-step-s2')).not.toBeChecked();
    expect(screen.getByTestId('v2-onboarding-step-s3')).toBeChecked();
    expect(screen.getByText('2/3')).toBeInTheDocument();
  });

  it('barra de progresso reflete percentagem concluída', async () => {
    const user = userEvent.setup();
    renderChecklist();
    const bar = screen.getByRole('progressbar', { name: 'Progresso da ativação' });
    expect(bar).toHaveAttribute('aria-valuenow', '0');

    await user.click(screen.getByTestId('v2-onboarding-step-s1'));
    await waitFor(() => expect(bar).toHaveAttribute('aria-valuenow', '33'));
  });

  it('localStorage corrompido não quebra o checklist', () => {
    localStorage.setItem(KEY, 'não-é-json{{{');
    renderChecklist();
    expect(screen.getByText('0/3')).toBeInTheDocument();
  });

  it('título customizado e steps vazios', () => {
    const { rerender } = renderChecklist({ title: 'Setup do tenant' });
    expect(screen.getByText('Setup do tenant')).toBeInTheDocument();

    rerender(<OnboardingChecklistV2 tenantId="t" userId="u" steps={[]} title="Vazio" />);
    expect(screen.getByText('0/0')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
  });
});
