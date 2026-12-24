import { describe, expect, it } from 'vitest';

import {
  summarizeConversionBySegment,
  summarizeLossReasons,
  summarizeWinReasons,
} from '../feedbackLoop';

// Base A sintética: nenhum dado real.
describe('feedbackLoop — espaços de borda não fragmentam a calibração', () => {
  it('motivo de perda com bordas conta no mesmo grupo', () => {
    const summary = summarizeLossReasons([
      { stage: 'perdido', loss_reason: 'preco' },
      { stage: 'perdido', loss_reason: ' preco ' },
      { stage: 'perdido', loss_reason: 'sem_resposta' },
      { stage: 'perdido', loss_reason: '   ' },
      { stage: 'ganho', loss_reason: 'preco' },
    ]);

    expect(summary.totalWithReason).toBe(3);
    expect(summary.reasons).toEqual([
      { reason: 'preco', count: 2, share: 0.6667 },
      { reason: 'sem_resposta', count: 1, share: 0.3333 },
    ]);
  });

  it('motivo de ganho com bordas conta no mesmo grupo', () => {
    const summary = summarizeWinReasons([
      { stage: 'ganho', win_reason: 'indicacao' },
      { stage: 'ganho', win_reason: ' indicacao' },
    ]);

    expect(summary.reasons).toEqual([{ reason: 'indicacao', count: 2, share: 1 }]);
  });

  it('segmento com bordas agrupa na mesma taxa de conversão', () => {
    const summary = summarizeConversionBySegment([
      { stage: 'ganho', segment: 'SaaS' },
      { stage: 'perdido', segment: ' SaaS ' },
      { stage: 'perdido', segment: '   ' },
      { stage: 'novo', segment: 'SaaS' },
    ]);

    expect(summary.entries).toEqual([
      {
        key: 'SaaS',
        won: 1,
        lost: 1,
        total: 2,
        conversionRate: 0.5,
        insufficientData: true,
      },
    ]);
  });
});
