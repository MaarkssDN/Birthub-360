// @vitest-environment jsdom

/**
 * N47 / B-07 — cartão visual: evidência e check só no estado `done`;
 * sucesso sem prova renderiza aviso, nunca confirmação positiva.
 */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VoiceCommandConfirmationCard } from '../VoiceCommandConfirmationCard.js';

describe('VoiceCommandConfirmationCard (N47)', () => {
  it('done exibe evidência na tela com role status', () => {
    const { container } = render(
      <VoiceCommandConfirmationCard
        result={{
          status: 'executed',
          execution: {
            success: true,
            confirmed: true,
            evidence: { field: 'leadId', ref: 'lead-42' },
          },
        }}
      />,
    );
    expect(screen.getByRole('status')).toBeTruthy();
    expect(screen.getByText(/Feito — execução comprovada/)).toBeTruthy();
    expect(screen.getByText(/Lead: lead-42/)).toBeTruthy();
    expect(container.querySelector('[data-state="done"]')).toBeTruthy();
    expect(container.querySelector('[data-done="true"]')).toBeTruthy();
    expect(container.querySelector('[data-evidence="true"]')).toBeTruthy();
  });

  it('sucesso sem evidência renderiza aviso (alert), sem evidência nem done', () => {
    const { container } = render(
      <VoiceCommandConfirmationCard
        result={{ status: 'executed', execution: { success: true, confirmed: true } }}
      />,
    );
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(screen.getByText(/Execução não comprovada/)).toBeTruthy();
    expect(container.querySelector('[data-state="unverified"]')).toBeTruthy();
    expect(container.querySelector('[data-done="true"]')).toBeNull();
    expect(container.querySelector('[data-evidence="true"]')).toBeNull();
  });

  it('simulação é rotulada na tela e nunca done', () => {
    const { container } = render(
      <VoiceCommandConfirmationCard
        result={{
          status: 'failed',
          execution: { success: false, confirmed: false, simulated: true },
        }}
      />,
    );
    expect(screen.getByText(/Simulação — nada foi executado/)).toBeTruthy();
    expect(container.querySelector('[data-done="true"]')).toBeNull();
  });

  it('pendente de confirmação não afirma execução', () => {
    render(
      <VoiceCommandConfirmationCard
        result={{ status: 'needs_confirmation', confirmationId: 'conf-1' }}
      />,
    );
    expect(screen.getByText(/Confirme para executar/)).toBeTruthy();
    expect(screen.getByText(/Nada foi executado ainda/)).toBeTruthy();
  });
});
