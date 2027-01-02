import { describe, expect, it } from 'vitest';
import {
  deriveActivationChecklist,
  resumeMessage,
  shouldShowActivationChecklist,
} from '../activationChecklist.js';

const T = (day: number) => `2027-01-${String(day).padStart(2, '0')}T10:00:00.000Z`;

describe('deriveActivationChecklist (N66)', () => {
  it('conta nova: nada feito, conectar é o próximo passo e o resto dependente bloqueia', () => {
    const checklist = deriveActivationChecklist({});
    expect(checklist.completedCount).toBe(0);
    expect(checklist.totalCount).toBe(6);
    expect(checklist.nextItem?.id).toBe('fonte-conectada');
    const byId = Object.fromEntries(checklist.items.map((item) => [item.id, item.status]));
    expect(byId['mapeamento-conferido']).toBe('blocked');
    expect(byId['primeiro-relatorio']).toBe('blocked');
    expect(byId['equipe-convidada']).toBe('pending');
    expect(checklist.isComplete).toBe(false);
  });

  it('marca só com evidência: conectado avança o próximo passo para o de-para', () => {
    const checklist = deriveActivationChecklist({ crmConnectedAt: T(2) });
    expect(checklist.completedCount).toBe(1);
    expect(checklist.nextItem?.id).toBe('mapeamento-conferido');
    expect(checklist.items[0].completedAt).toBe(T(2));
  });

  it('caminho feliz completo: 6 de 6, sem próximo passo', () => {
    const evidence = {
      crmConnectedAt: T(2),
      mappingConfirmedAt: T(2),
      firstReportOpenedAt: T(3),
      autoUpdateActiveAt: T(3),
      autoUpdateKind: 'webhook' as const,
      teamInvitedAt: T(4),
      reportScheduledOrSharedAt: T(4),
    };
    const checklist = deriveActivationChecklist(evidence);
    expect(checklist.isComplete).toBe(true);
    expect(checklist.progressPercent).toBe(100);
    expect(checklist.nextItem).toBeNull();
    expect(shouldShowActivationChecklist(checklist, null, evidence)).toBe(false);
  });

  it('via planilha: atualização automática não é cobrada (total 5)', () => {
    const checklist = deriveActivationChecklist({ spreadsheetImportedAt: T(2) });
    expect(checklist.totalCount).toBe(5);
    expect(
      checklist.items.find((item) => item.id === 'atualizacao-automatica')?.status,
    ).toBe('not-applicable');
  });

  it('conexão que cai reabre o item 1 e faz o checklist reaparecer após dispensa', () => {
    const evidence = {
      crmConnectedAt: T(2),
      mappingConfirmedAt: T(2),
      firstReportOpenedAt: T(3),
      connectionDroppedAt: T(5),
    };
    const checklist = deriveActivationChecklist(evidence);
    expect(checklist.needsReconnect).toBe(true);
    expect(checklist.nextItem?.id).toBe('fonte-conectada');
    expect(checklist.nextItem?.title).toContain('Reconectar');
    // Dispensado antes da queda: reaparece. Dispensado depois: respeita.
    expect(shouldShowActivationChecklist(checklist, T(4), evidence)).toBe(true);
    expect(shouldShowActivationChecklist(checklist, T(6), evidence)).toBe(false);
  });

  it('dispensa esconde checklist incompleto; mensagem de retomada é honesta', () => {
    const evidence = { crmConnectedAt: T(2), mappingConfirmedAt: T(2) };
    const checklist = deriveActivationChecklist(evidence);
    expect(shouldShowActivationChecklist(checklist, T(3), evidence)).toBe(false);
    expect(resumeMessage(checklist)).toContain('2 de 6');
    expect(resumeMessage(checklist)).toContain('minutos');
  });

  it('relatório aberto sem fonte não marca ativação (número sem dado real)', () => {
    const checklist = deriveActivationChecklist({ firstReportOpenedAt: T(2) });
    expect(checklist.items.find((item) => item.id === 'primeiro-relatorio')?.status).toBe(
      'blocked',
    );
    expect(checklist.completedCount).toBe(0);
  });
});
