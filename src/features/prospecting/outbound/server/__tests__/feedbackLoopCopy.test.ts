import { describe, expect, it } from 'vitest';

import {
  summarizeConversionByCompany,
  summarizeConversionBySegment,
  summarizeCopyFeedbackByChannel,
  summarizeLossReasons,
  summarizeWinReasons,
} from '../feedbackLoop';

// FIX-PROSPECCAO-52 — Base A sintética: nenhum dado real.
describe('feedbackLoop — cópia fullwidth/invisível casa a forma limpa', () => {
  it('canal/feedback em variante contam no canal limpo', () => {
    const summary = summarizeCopyFeedbackByChannel([
      { channel: 'whatsapp', feedback: 'used_as_is' },
      { channel: 'ｗｈａｔｓａｐｐ\u200b', feedback: 'ｕｓｅｄ＿ａｓ＿ｉｓ' },
      { channel: 'cold_email', feedback: 'ｅｄｉｔｅｄ' },
      { channel: '\u200b', feedback: 'used_as_is' },
      { channel: 'whatsapp', feedback: '\u200b' },
    ]);

    const whatsapp = summary.find((s) => s.channel === 'whatsapp');
    const coldEmail = summary.find((s) => s.channel === 'cold_email');
    expect(whatsapp?.totalWithFeedback).toBe(2);
    expect(whatsapp?.usedAsIs).toBe(2);
    expect(coldEmail?.totalWithFeedback).toBe(1);
    expect(coldEmail?.edited).toBe(1);
  });

  it('stage/motivo em variante agrupam; motivo só-invisível não conta', () => {
    const loss = summarizeLossReasons([
      { stage: 'perdido', loss_reason: 'preco' },
      { stage: 'ｐｅｒｄｉｄｏ\u200b', loss_reason: 'ｐｒｅｃｏ' },
      { stage: 'perdido', loss_reason: '\u200b\ufeff' },
      { stage: 'ganho', loss_reason: 'preco' },
    ]);
    expect(loss.totalWithReason).toBe(2);
    expect(loss.reasons).toEqual([{ reason: 'preco', count: 2, share: 1 }]);

    const win = summarizeWinReasons([
      { stage: 'ｇａｎｈｏ', win_reason: 'ｉｎｄｉｃａｃａｏ' },
      { stage: 'ganho', win_reason: 'indicacao' },
    ]);
    expect(win.reasons).toEqual([{ reason: 'indicacao', count: 2, share: 1 }]);
  });

  it('segmento/empresa em variante agrupam na mesma conversão', () => {
    const bySegment = summarizeConversionBySegment([
      { stage: 'ganho', segment: 'SaaS' },
      { stage: 'ｐｅｒｄｉｄｏ', segment: 'ＳａａＳ\u200b' },
      { stage: 'perdido', segment: '\u200b' },
    ]);
    expect(bySegment.entries).toEqual([
      { key: 'SaaS', won: 1, lost: 1, total: 2, conversionRate: 0.5, insufficientData: true },
    ]);

    const byCompany = summarizeConversionByCompany([
      { stage: 'ganho', company: 'Empresa Exemplo' },
      { stage: 'perdido', company: 'Ｅｍｐｒｅｓａ\u00a0Ｅｘｅｍｐｌｏ' },
    ]);
    expect(byCompany.entries).toEqual([
      {
        key: 'Empresa Exemplo',
        won: 1,
        lost: 1,
        total: 2,
        conversionRate: 0.5,
        insufficientData: true,
      },
    ]);
  });
});
