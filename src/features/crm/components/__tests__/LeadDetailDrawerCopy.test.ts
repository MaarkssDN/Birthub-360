import { describe, expect, it } from 'vitest';
import {
  cleanLeadDrawerStatus,
  isWonLeadStatus,
  leadDrawerDisplayName,
  leadDrawerTemperature,
  leadDrawerTimelineLabel,
  resolveLeadDrawerOwnerValue,
} from '../leadDetailDrawerCopy.js';

describe('FIX-PIPELINES-53 drawer do lead casa variante de cópia', () => {
  it('status em variante casa o domínio do select; desconhecido/só-invisível não inventa etapa', () => {
    expect(cleanLeadDrawerStatus('Ｎｅｇóｃｉｏｓ Ｇａｎｈｏｓ')).toBe('Negócios Ganhos');
    expect(cleanLeadDrawerStatus('Lead\u200b Recebido')).toBe('Lead Recebido');
    expect(cleanLeadDrawerStatus('\u200b\ufeff')).toBe('');
    expect(cleanLeadDrawerStatus('Etapa Inventada')).toBe('');
    expect(isWonLeadStatus('Ｎｅｇóｃｉｏｓ Ｇａｎｈｏｓ')).toBe(true);
    expect(isWonLeadStatus('Convertido\u200b em Oportunidade')).toBe(true);
    expect(isWonLeadStatus('Lead Recebido')).toBe(false);
  });

  it('nome só-invisível não vence o fallback e temperatura em variante casa o rótulo', () => {
    expect(leadDrawerDisplayName('\u200b', 'Ｍａｒｉａ', 'Lead sem nome')).toBe('Maria');
    expect(leadDrawerDisplayName(null, '\ufeff', 'Lead sem nome')).toBe('Lead sem nome');
    expect(leadDrawerTemperature('Ｑｕｅｎｔｅ')).toBe('Quente');
    expect(leadDrawerTemperature('\u200b')).toBeNull();
  });

  it('dono em variante (id ou nome legado) casa a opção; só-invisível é sem responsável', () => {
    const owners = [
      { id: 'user-1', name: 'Ana' },
      { id: 'user-2', name: 'Bruno' },
    ];
    expect(resolveLeadDrawerOwnerValue(owners, 'ｕｓｅｒ-２')).toBe('user-2');
    expect(resolveLeadDrawerOwnerValue(owners, 'Ａｎａ\u200b')).toBe('user-1');
    expect(resolveLeadDrawerOwnerValue(owners, '\u200b')).toBe('');
    expect(resolveLeadDrawerOwnerValue(owners, null)).toBe('');
  });

  it('tipo de timeline em variante casa o rótulo; só-invisível vira evento genérico', () => {
    expect(leadDrawerTimelineLabel('ｍｏｖｅｍｅｎｔ')).toEqual({
      title: 'Mudança de etapa',
      type: 'status_change',
    });
    expect(leadDrawerTimelineLabel('\u200b')).toEqual({ title: 'Evento', type: undefined });
  });
});
