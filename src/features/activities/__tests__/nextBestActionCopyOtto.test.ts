import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();

vi.mock('../../../lib/ai/gateway.js', () => ({
  getAiModel: vi.fn(() => ({ invoke: invokeMock })),
  cleanAndParseJson: (content: string) => JSON.parse(content),
  logAiUsage: vi.fn(async () => undefined),
}));

import { NextBestActionService } from '../services/next-best-action.service.js';

function aiReturns(payload: unknown) {
  invokeMock.mockResolvedValue({
    content: JSON.stringify(payload),
    response_metadata: { model: 'mock', tokenUsage: undefined },
  });
}

describe('FIX-AGENDA-51 next-best-action copia/IA', () => {
  beforeEach(() => invokeMock.mockReset());

  it('saida da IA fullwidth/invisivel casa dominio e texto livre preserva grafia', async () => {
    aiReturns({
      recommendedAction: 'Ｌｉｇａｒ​ para confirmar',
      actionType: 'ｍｅｅｔｉｎｇ​',
      priority: 'Ａｌｔａ​',
      suggestedDueDateDays: '３',
      suggestedMessageTemplate: 'Olá​ Ｎｏｍｅ, tudo bem?',
      keyRiskDetected: '​',
      summaryBulletPoints: ['​', 'Ｐｅｄｉｕ desconto​'],
    });

    const result = await new NextBestActionService().determineNextAction({
      leadOrClientName: 'Ｇａｍａ​ Ｌｏｇ',
      stage: 'Ｎｅｇｏｃｉａçãｏ​',
      rawNote: 'Cliente pediu desconto.​',
    });

    expect(result.actionType).toBe('meeting');
    expect(result.priority).toBe('Alta');
    expect(result.suggestedDueDateDays).toBe(3);
    expect(result.recommendedAction).toBe('Ligar para confirmar');
    expect(result.suggestedMessageTemplate).toBe('Olá Ｎｏｍｅ, tudo bem?');
    expect(result.keyRiskDetected).toBeUndefined();
    expect(result.summaryBulletPoints).toEqual(['Ｐｅｄｉｕ desconto']);

    const prompt = invokeMock.mock.calls[0][0][1].content as string;
    expect(prompt).toContain('Gama Log');
    expect(prompt).toContain('Negociação');
    expect(prompt).not.toContain('​');
  });

  it('saida da IA fora do dominio/quebrada cai no fallback visivel, nao sucesso quebrado', async () => {
    aiReturns({
      recommendedAction: '​',
      actionType: 'ｄｅｌｅｔｅ_ｅｖｅｒｙｔｈｉｎｇ',
      priority: 'Ｕｒｇｅｎｔíｓｓｉｍａ',
      suggestedDueDateDays: -5,
      summaryBulletPoints: 'nao-e-lista',
    });

    const result = await new NextBestActionService().determineNextAction({
      leadOrClientName: 'Gama Log',
      stage: 'Negociação',
      rawNote: 'Cliente sumiu há 3 dias.',
    });

    expect(result.actionType).toBe('task');
    expect(result.priority).toBe('Média');
    expect(result.suggestedDueDateDays).toBe(2);
    expect(result.recommendedAction).toContain('follow-up');
    expect(result.summaryBulletPoints).toEqual(['Cliente sumiu há 3 dias.']);
  });

  it('nota so-invisivel nao chama IA nem vira bullet fantasma', async () => {
    const result = await new NextBestActionService().determineNextAction({
      leadOrClientName: '​',
      stage: '﻿',
      rawNote: '​﻿',
    });

    expect(invokeMock).not.toHaveBeenCalled();
    expect(result.actionType).toBe('task');
    expect(result.summaryBulletPoints).toEqual([]);
  });
});
