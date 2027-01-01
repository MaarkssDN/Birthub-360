import { describe, expect, it } from 'vitest';
import {
  bookingSuccessDateLabel,
  normalizeBookingLinkSnapshot,
  normalizeBookingLinksSnapshot,
  normalizeBookingSlugInput,
  normalizeBookingSuccessSnapshot,
  normalizePublicBookingSnapshot,
  pickBookingSlot,
} from '../calendar.util.js';

describe('FIX-AGENDA-55 snapshot cliente de booking com artefato de cópia', () => {
  it('slug colado em largura total dobra para a forma limpa em vez de ser apagado', () => {
    expect(normalizeBookingSlugInput('Ｄｅｍｏ-Ｃｏｍｅｒｃｉａｌ\u200b')).toBe('demo-comercial');
    expect(normalizeBookingSlugInput('  Reunião Frota! ')).toBe('reunio-frota');
    expect(normalizeBookingSlugInput('\u200b\ufeff')).toBe('');
  });

  it('link legado em variante normaliza e a mesma identidade nas duas grafias entra uma vez só', () => {
    const links = normalizeBookingLinksSnapshot([
      {
        id: 'ｌｉｎｋ-１\u200b',
        slug: 'Ｄｅｍｏ\ufeff',
        title: 'Ｄｅｍｏｎｓｔｒａçãｏ',
        description: '\u200b',
        durationMin: '３０' as unknown as number,
        active: 'ｔｒｕｅ' as unknown as boolean,
        createdAt: '２０２６-１２-２０',
      },
      {
        id: 'link-1',
        slug: 'demo',
        title: 'Duplicado',
        description: null,
        durationMin: 30,
        active: true,
        createdAt: '2026-12-20',
      },
      {
        id: 'link-2',
        slug: 'outro',
        title: '\u200b',
        description: 'Texto livre １２３',
        durationMin: 45,
        active: 'false' as unknown as boolean,
        createdAt: '2026-12-20',
      },
    ]);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({
      id: 'link-1',
      slug: 'demo',
      title: 'Demonstração',
      description: null,
      durationMin: 30,
      active: true,
      createdAt: '2026-12-20',
    });
    expect(links[1]).toMatchObject({ title: 'Link sem título', active: false });
    expect(normalizeBookingLinkSnapshot(links[0]).slug).toBe('demo');
  });

  it('página pública: host/título/slots em variante casam, slot só-invisível sai e seleção não reseta', () => {
    const data = normalizePublicBookingSnapshot({
      id: 'ｌｉｎｋ-１',
      slug: 'ｄｅｍｏ',
      title: 'Ｒｅｕｎｉãｏ\u200b',
      description: '\ufeff',
      durationMin: '４５' as unknown as number,
      host: { name: 'Ｍａｒｉａ\u200b', role: '\u200b', organization: 'Ｅｍｐｒｅｓａ' },
      availableSlots: ['１０:００\u200b', '10:00', '\u200b', '11:30', '25:00', 'lixo'],
    });
    expect(data).toMatchObject({
      id: 'link-1',
      slug: 'demo',
      title: 'Reunião',
      description: null,
      durationMin: 45,
      host: { name: 'Maria', role: 'Consultor', organization: 'Empresa' },
      availableSlots: ['10:00', '11:30'],
    });
    expect(pickBookingSlot(data.availableSlots, '１１:３０\u200b')).toBe('11:30');
    expect(pickBookingSlot(data.availableSlots, '09:00')).toBe('10:00');
    expect(pickBookingSlot([], '10:00')).toBe('');
  });

  it('sucesso em variante não vira Invalid Date nem link fantasma', () => {
    const success = normalizeBookingSuccessSnapshot({
      host: 'Ｍａｒｉａ\u200b',
      title: '\u200b',
      date: '２０２６-１２-２２\u200b',
      time: '１０:００',
      meetUrl: '\u200b',
      emailSent: 'ｔｒｕｅ' as unknown as boolean,
    });
    expect(success).toEqual({
      host: 'Maria',
      title: 'Reunião',
      date: '2026-12-22',
      time: '10:00',
      meetUrl: null,
      emailSent: true,
    });
    expect(bookingSuccessDateLabel(success.date)).toContain('22');
    expect(bookingSuccessDateLabel('２０２６-１２-２２')).toContain('22');
    expect(bookingSuccessDateLabel('\u200b')).toBe('Data a confirmar');
    expect(bookingSuccessDateLabel('2026-02-30')).toBe('Data a confirmar');
  });
});
