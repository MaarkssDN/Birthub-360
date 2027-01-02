import { describe, expect, it } from 'vitest';
import {
  activationChecklist,
  crmWizardReducer,
  describeWizardError,
  initialCrmWizardState,
  restoreWizardProgress,
  serializeWizardProgress,
  validateCredentialFormat,
  wizardProgress,
  type CrmWizardState,
} from '../../../../src/features/integrations/components/crmWizard/crmWizardState.js';

function atConnect(): CrmWizardState {
  let s = crmWizardReducer(initialCrmWizardState, { type: 'SELECT_PROVIDER', provider: 'bitrix' });
  s = crmWizardReducer(s, { type: 'ANSWER_PERMISSION', hasAdminAccess: true });
  return s;
}

describe('wizard de conexão de CRM (N06)', () => {
  it('caminho feliz: escolher → permissão → validar → confirmar → relatório', () => {
    let s = atConnect();
    expect(s.step).toBe('conectar');
    s = crmWizardReducer(s, { type: 'START_VALIDATION' });
    expect(s.phase).toBe('validating');
    s = crmWizardReducer(s, { type: 'VALIDATION_SUCCEEDED' });
    expect(s.step).toBe('confirmar');
    s = crmWizardReducer(s, { type: 'START_SAVE' });
    s = crmWizardReducer(s, { type: 'SAVE_SUCCEEDED', connectionId: 'conn-1' });
    expect(s.step).toBe('relatorio');
    expect(s.phase).toBe('loading-report');
    s = crmWizardReducer(s, {
      type: 'REPORT_LOADED',
      report: {
        sampleSize: 3,
        totalReported: 3,
        stages: [{ stageId: 'NEW', stageLabel: 'Novo', recordCount: 3, outcome: 'open' }],
        totals: { open: 3, won: 0, lost: 0, winRate: null },
      },
    });
    expect(s.phase).toBe('done');
    expect(activationChecklist(s).every((i) => i.done)).toBe(true);
    expect(wizardProgress(s).percent).toBe(100);
  });

  it('sem permissão não avança e oferece convite (sem beco sem saída)', () => {
    let s = crmWizardReducer(initialCrmWizardState, { type: 'SELECT_PROVIDER', provider: 'hubspot' });
    s = crmWizardReducer(s, { type: 'ANSWER_PERMISSION', hasAdminAccess: false });
    expect(s.step).toBe('permissao');
    expect(s.error?.code).toBe('sem-permissao');
    s = crmWizardReducer(s, { type: 'INVITE_ADMIN' });
    expect(s.phase).toBe('awaiting-admin');
  });

  it('falha de validação fica em conectar com erro acionável', () => {
    let s = crmWizardReducer(atConnect(), { type: 'START_VALIDATION' });
    s = crmWizardReducer(s, { type: 'VALIDATION_FAILED', code: 'credencial-invalida' });
    expect(s.step).toBe('conectar');
    expect(s.validated).toBe(false);
    expect(s.error?.nextStep).toContain('Validar conexão');
  });

  it('não salva sem validar e não volta do relatório para re-salvar', () => {
    const s = atConnect();
    expect(crmWizardReducer(s, { type: 'START_SAVE' })).toBe(s);
    let done = crmWizardReducer(s, { type: 'START_VALIDATION' });
    done = crmWizardReducer(done, { type: 'VALIDATION_SUCCEEDED' });
    done = crmWizardReducer(done, { type: 'START_SAVE' });
    done = crmWizardReducer(done, { type: 'SAVE_SUCCEEDED', connectionId: 'c1' });
    expect(crmWizardReducer(done, { type: 'BACK' })).toBe(done);
  });

  it('trocar de CRM invalida validação anterior', () => {
    let s = crmWizardReducer(atConnect(), { type: 'START_VALIDATION' });
    s = crmWizardReducer(s, { type: 'VALIDATION_SUCCEEDED' });
    s = crmWizardReducer(s, { type: 'SELECT_PROVIDER', provider: 'hubspot' });
    expect(s.validated).toBe(false);
    expect(s.connectionId).toBeNull();
    expect(s.step).toBe('permissao');
  });

  it('CRM outro é estado vazio honesto, sem avançar', () => {
    const s = crmWizardReducer(initialCrmWizardState, { type: 'SELECT_OTHER_CRM', name: 'Pipedrive' });
    expect(s.provider).toBeNull();
    expect(s.otherCrmName).toBe('Pipedrive');
    expect(s.step).toBe('escolher-crm');
  });

  it('retomada nunca persiste credencial e confirmar sem conexão volta a conectar', () => {
    let s = crmWizardReducer(atConnect(), { type: 'START_VALIDATION' });
    s = crmWizardReducer(s, { type: 'VALIDATION_SUCCEEDED' });
    const json = serializeWizardProgress(s);
    expect(json).not.toContain('credential');
    expect(restoreWizardProgress(json).step).toBe('conectar');
    expect(restoreWizardProgress('lixo')).toEqual(initialCrmWizardState);
    expect(restoreWizardProgress(null)).toEqual(initialCrmWizardState);
  });

  it('formato: webhook Bitrix exige https+/rest/, espaços são aparados e avisados', () => {
    expect(validateCredentialFormat('bitrix', '  https://empresa.bitrix24.com.br/rest/1/abc/  ')).toEqual({
      ok: true,
      value: 'https://empresa.bitrix24.com.br/rest/1/abc/',
      trimmedSpaces: true,
    });
    expect(validateCredentialFormat('bitrix', 'minha-senha').ok).toBe(false);
    expect(validateCredentialFormat('hubspot', 'curta').ok).toBe(false);
    expect(validateCredentialFormat('hubspot', 'chave com espaco no meio').ok).toBe(false);
    expect(validateCredentialFormat('hubspot', 'pat-na1-exemplo-nao-use').ok).toBe(true);
  });

  it('todo erro tem título, causa e próximo passo em pt-BR', () => {
    for (const code of ['credencial-invalida', 'sem-permissao', 'crm-vazio', 'rede', 'desconhecido'] as const) {
      const e = describeWizardError(code, 'Bitrix24');
      expect(e.title.length).toBeGreaterThan(5);
      expect(e.whatHappened.length).toBeGreaterThan(10);
      expect(e.nextStep.length).toBeGreaterThan(10);
    }
  });
});
