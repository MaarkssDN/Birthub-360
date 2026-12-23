import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';

/**
 * FIX-AGENDA-47: linha legada/importada com artefato de cópia
 * (fullwidth/invisível) no feed iCal — `type`/nome/`id`/`owner` crus
 * saíam incasáveis no SUMMARY/UID/X-WR-CALNAME e nome só-invisível
 * (truthy) vencia o fallback para razão social/contato/título.
 */
function makeUseCases(activities: unknown[]) {
  const repo = { findRange: vi.fn().mockResolvedValue(activities) };
  return new ActivityUseCases(repo as never);
}

const base = {
  owner: 'Maria',
  status: 'Pendente',
  date: new Date('2026-12-20T03:00:00Z'),
  time: '10:00',
};

describe('iCal com artefato de cópia (SUMMARY/UID/DESCRIPTION/CALNAME)', () => {
  it('tipo/nome/id em variante casam a forma limpa; só-invisível cai no fallback', async () => {
    const useCases = makeUseCases([
      {
        ...base,
        id: 'ａｃｔ-１\u200b',
        type: 'Ｒｅｕｎｉãｏ',
        observations: '\u200b\ufeff',
        lead: {
          company: { tradeName: '\u200b\ufeff', legalName: 'Ａｃｍｅ\u200b Ｌｔｄａ' },
          contact: { name: 'Ignorado' },
          title: 'Ignorado',
        },
      },
    ]);
    const ics = await useCases.generateIcalFeed('org-1', 'Ｍａｒｉａ\u200b');
    expect(ics).toContain('X-WR-CALNAME:Agenda Birth Hub 360 - Maria');
    expect(ics).toContain('UID:act-1@birthhub360.com.br');
    expect(ics).toContain('SUMMARY:[Reunião] Acme Ltda');
    expect(ics).toContain('DESCRIPTION:\r\n');
    expect(ics).not.toContain('\u200b');
    expect(ics).not.toContain('\ufeff');
  });

  it('contato só-invisível cai para o título; tipo só-invisível não vira colchete fantasma; observação é texto livre', async () => {
    const useCases = makeUseCases([
      {
        ...base,
        id: 'act-2',
        type: '\u200b\ufeff',
        observations: 'Ｒｅｔｏｒｎａｒ\u200b amanhã',
        lead: {
          company: { tradeName: '', legalName: '' },
          contact: { name: '\u200b' },
          title: 'Ｆｒｏｔａ\ufeff Ｓｕｌ',
        },
      },
    ]);
    const ics = await useCases.generateIcalFeed('org-1', 'Maria');
    expect(ics).toContain('SUMMARY:Frota Sul');
    // Texto livre: grafia fullwidth preservada, só o invisível sai.
    expect(ics).toContain('DESCRIPTION:Ｒｅｔｏｒｎａｒ amanhã');
  });
});
