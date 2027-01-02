// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildOnboardingStorageKey } from '@/features/onboarding/ui/Checklist';
import { OnboardingChecklistV2 } from '../OnboardingChecklistV2.js';

const STEPS = [
  { id: 'crm', label: 'Configurar CRM' },
  { id: 'team', label: 'Convidar equipe' },
  { id: 'reports', label: 'Ver relatórios' },
];

describe('OnboardingChecklistV2 — progresso íntegro (Suri 37, item A1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('IDs antigos no localStorage não passam de 100% nem inflam o contador', () => {
    const key = buildOnboardingStorageKey('tenant-1', 'user-1');
    window.localStorage.setItem(
      key,
      JSON.stringify(['crm', 'team', 'reports', 'passo-removido', 'outro-antigo']),
    );

    render(<OnboardingChecklistV2 tenantId="tenant-1" userId="user-1" steps={STEPS} />);

    expect(screen.getByText('3/3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
  });

  it('conta só os passos atuais concluídos', () => {
    const key = buildOnboardingStorageKey('tenant-1', 'user-1');
    window.localStorage.setItem(key, JSON.stringify(['crm', 'passo-removido']));

    render(<OnboardingChecklistV2 tenantId="tenant-1" userId="user-1" steps={STEPS} />);

    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '33');
  });
});
