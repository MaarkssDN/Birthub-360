import { describe, expect, it } from 'vitest';

import {
  channelFromActivityTypeId,
  deriveTacticalGuidance,
} from '../../../../../src/features/integrations/bitrix/service/dailyPlanGuidance.js';

describe('orientação tática do plano diário', () => {
  const title = 'Confirmar pedido';
  const contact = 'Contato de teste';
  const company = 'Equipe sintética';

  it.each([
    ['CALL', 'ligação de qualificação', 'redução de custos'],
    ['WHATSAPP', 'WhatsApp', 'confirmação de horário'],
    ['MEETING', 'Entrar no Meet', 'próximos passos'],
    ['EMAIL', 'formalização', 'link direto'],
  ] as const)('fornece ação e contexto adequados para %s', (channel, action, hook) => {
    const guidance = deriveTacticalGuidance(channel, title, contact, company);
    expect(guidance.recommendedAction).toContain(action);
    expect(guidance.recommendedAction).toContain(`${contact} (${company})`);
    expect(guidance.suggestedHook).toContain(hook);
    expect(guidance.scriptOrPrompt).toBeTruthy();
  });

  it.each(['CALL', 'WHATSAPP', 'EMAIL'] as const)(
    'usa a empresa, sem nome de contato indevido em %s',
    (channel) => {
      const guidance = deriveTacticalGuidance(channel, title, undefined, company);
      expect(guidance.recommendedAction).toContain(company);
      expect(guidance.scriptOrPrompt).not.toContain('undefined');
    },
  );

  it('preserva o título e não inventa um contato para a tarefa genérica', () => {
    expect(deriveTacticalGuidance('TASK', title).recommendedAction).toContain(
      `Executar a tarefa "${title}" e documentar`,
    );
    expect(deriveTacticalGuidance('TASK', title, contact).recommendedAction).toContain(
      `Executar a tarefa "${title}" para ${contact}`,
    );
    expect(deriveTacticalGuidance('MEETING', title).recommendedAction).toContain('com decisor');
  });
});

describe('mapeamento de tipos do Bitrix para o plano diário', () => {
  it.each([
    [1, 'MEETING'],
    ['3', 'TASK'],
    [4, 'EMAIL'],
    ['2', 'CALL'],
    [5, 'CALL'],
    [6, 'CALL'],
    [undefined, 'CALL'],
  ] as const)('mapeia %s para %s sem heurística por assunto', (type, channel) => {
    expect(channelFromActivityTypeId(type)).toBe(channel);
  });
});
