import { describe, expect, it, vi } from 'vitest';
import { ActivityUseCases } from '../application/ActivityUseCases.js';
import { assertRealOwner, normalizeOwnerKey } from '../domain/ownerGuard.js';

/**
 * FIX-AGENDA-32: cópia de PDF/planilha/página traz owner com caractere
 * invisível (zero-width/BOM) ou largura total (fullwidth/NBSP). A chave
 * de lembretes/iCal e o guard de placeholder só normalizavam
 * caixa/acento/espaçamento: o dono real não casava consigo mesmo
 * (lembretes/feed vazios) e "ｖｅｎｄｅｄｏｒ １" passava no guard.
 */
describe('normalizeOwnerKey — artefato de cópia invisível/fullwidth', () => {
  it('dobra fullwidth/NBSP e remove zero-width/BOM/hífen suave', () => {
    expect(normalizeOwnerKey('Ｍａｒｉａ\u00a0Ｓｉｌｖａ')).toBe('maria silva');
    expect(normalizeOwnerKey('\ufeffMaria\u200b Silva\u00ad')).toBe('maria silva');
    expect(normalizeOwnerKey('maria@empresa.com')).toBe('maria@empresa.com');
  });

  it('pontuação segue distinguindo donos (caixas de e-mail distintas)', () => {
    expect(normalizeOwnerKey('maria.silva@empresa.com')).not.toBe(
      normalizeOwnerKey('maria-silva@empresa.com'),
    );
  });
});

describe('assertRealOwner — placeholder com artefato/separador', () => {
  it('rejeita placeholder fullwidth, invisível e com separador/pontuação', () => {
    for (const owner of [
      'ｖｅｎｄｅｄｏｒ １',
      'vendedor\u200b padrão',
      'vendedor-padrão',
      'Vendedor 1.',
      '(vendedor)',
      'Enxame-de-IA-do-Hub',
    ]) {
      expect(() => assertRealOwner(owner), owner).toThrow(/não é um responsável real/);
    }
  });

  it('aceita responsável real com hífen/pontuação no nome', () => {
    for (const owner of ['Maria-Clara Silva', 'João P. Santos', 'Ana (SDR)']) {
      expect(() => assertRealOwner(owner), owner).not.toThrow();
    }
  });
});

describe('lembretes/iCal — owner copiado casa com o dono autenticado', () => {
  it('atividade com owner fullwidth/invisível entra no lembrete e no feed', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-16T15:00:00.000Z')); // 12:00 em São Paulo
    try {
      const activity = {
        id: 'act-1',
        owner: '\ufeffＭａｒｉａ\u200b\u00a0Ｓｉｌｖａ',
        status: 'Pendente',
        type: 'Ligação',
        date: new Date('2026-12-16T03:00:00Z'),
        time: '14:00',
        observations: '',
      };
      const useCases = new ActivityUseCases({
        findRange: vi.fn().mockResolvedValue([activity]),
      } as never);

      const reminders = await useCases.findDueReminders('org-1', 'Maria Silva', 24);
      expect(reminders.map((r) => r.activity.id)).toEqual(['act-1']);

      const ics = await useCases.generateIcalFeed('org-1', 'Maria Silva');
      expect(ics).toContain('UID:act-1@birthhub360.com.br');
    } finally {
      vi.useRealTimers();
    }
  });
});
