import { describe, expect, it } from 'vitest';
import {
  calculateLeadScore,
  cleanBantCopyText,
  normalizeBantQualification,
} from '../domain/leadScoreCalculator.js';

// Artefato de cópia (fullwidth/zero-width/BOM) nos valores BANT gravados/importados:
// antes, 'ａｐｒｏｖａｄｏ' caía no default 0 de cada switch e um lead quente
// virava Frio em silêncio.
describe('Lead Score Calculator — artefato de cópia nos valores BANT', () => {
  it('valores BANT em variante fullwidth pontuam igual aos limpos', () => {
    const result = calculateLeadScore({
      budget: 'ａｐｒｏｖａｄｏ',
      authority: 'ｄｅｃｉｓｏｒ＿ｃｌｅｖｅｌ',
      need: 'ｃｒｉｔｉｃａ＿ｕｒｇｅｎｔｅ',
      timing: 'ｉｍｅｄｉａｔｏ＿３０ｄ',
    });

    expect(result.score).toBe(100);
    expect(result.temperature).toBe('Quente');
    expect(result.breakdown).toEqual({
      budgetScore: 25,
      authorityScore: 25,
      needScore: 25,
      timingScore: 25,
    });
  });

  it('zero-width/BOM/hífen suave dentro do valor não derrubam a pontuação', () => {
    const result = calculateLeadScore({
      budget: '﻿em​_plane­jamento',
      authority: 'Influenciador​',
      need: 'Ｍéｄｉｏ',
      timing: 'curto_60d​',
    });

    expect(result.breakdown).toEqual({
      budgetScore: 15,
      authorityScore: 18,
      needScore: 15,
      timingScore: 18,
    });
    expect(result.score).toBe(66);
    expect(result.temperature).toBe('Morno');
  });

  it('valor só-invisível vale ausente (0), sem inventar pontuação', () => {
    const result = calculateLeadScore({
      budget: '​​﻿',
      authority: '­',
      need: '​',
      timing: '﻿',
    });

    expect(result.score).toBe(0);
    expect(result.temperature).toBe('Frio');
  });

  it('cleanBantCopyText dobra fullwidth/NBSP e remove invisíveis, preservando caixa', () => {
    expect(cleanBantCopyText('Ｄｅｃｉｓｏｒ')).toBe('Decisor');
    expect(cleanBantCopyText(' aprovado ')).toBe('aprovado');
    expect(cleanBantCopyText('​​')).toBeUndefined();
    expect(cleanBantCopyText(undefined)).toBeUndefined();
    expect(cleanBantCopyText('valor-nunca-visto')).toBe('valor-nunca-visto');
  });

  it('normalizeBantQualification limpa chave/valor e descarta so-invisivel (FIX-PIPELINES-54)', () => {
    expect(
      normalizeBantQualification({
        ｂｕｄｇｅｔ: 'ａｐｒｏｖａｄｏ',
        authority: '\u200b',
        need: 'critica_urgente',
      }),
    ).toEqual({ budget: 'aprovado', need: 'critica_urgente' });
  });
});
