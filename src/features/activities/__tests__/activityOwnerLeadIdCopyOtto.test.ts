import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';
import { assertRealOwner } from '../domain/ownerGuard.js';

/**
 * FIX-AGENDA-33: cópia de PDF/planilha/página traz owner/leadId com
 * caractere invisível (zero-width/BOM/hífen suave) ou largura total.
 * O `trim()` não remove invisível: `owner: '\u200b\ufeff'` passava no
 * min(1) e no guard (chave vazia fora da lista de placeholders),
 * gravando responsável visualmente em branco que nunca casa em
 * lembretes/iCal; `leadId` fullwidth/invisível virava falso 400
 * "lead não encontrado" para lead existente da própria org.
 */
const base = {
  type: 'Tarefa',
  owner: 'Maria Silva',
  date: '2026-12-19',
  leadId: 'lead-1',
};

describe('activitySchema — owner com artefato de cópia (FIX-AGENDA-33)', () => {
  it('rejeita owner só com invisível/espaços na criação e no PUT', () => {
    for (const owner of ['\u200b\ufeff', '\u200b \u00ad', '   ']) {
      expect(activitySchema.safeParse({ ...base, owner }).success, owner).toBe(false);
      expect(activityUpdateSchema.safeParse({ owner }).success, owner).toBe(false);
    }
  });

  it('remove invisível dentro do nome e apara bordas, preservando o display', () => {
    expect(activitySchema.parse({ ...base, owner: '\ufeffMaria\u200b Silva\u00ad ' }).owner).toBe(
      'Maria Silva',
    );
    expect(activityUpdateSchema.parse({ owner: ' Ana\u200b ' })).toEqual({ owner: 'Ana' });
  });

  it('teto de 120 conta depois de limpar os invisíveis', () => {
    const owner = `${'a'.repeat(120)}\u200b\ufeff`;
    expect(activitySchema.parse({ ...base, owner }).owner).toHaveLength(120);
    expect(activitySchema.safeParse({ ...base, owner: 'a'.repeat(121) }).success).toBe(false);
  });
});

describe('activitySchema — leadId com artefato de cópia (FIX-AGENDA-33)', () => {
  it('dobra fullwidth e remove invisível/bordas do id copiado', () => {
    expect(activitySchema.parse({ ...base, leadId: 'ｌｅａｄ-１' }).leadId).toBe('lead-1');
    expect(activitySchema.parse({ ...base, leadId: '\ufeff lead\u200b-1 ' }).leadId).toBe('lead-1');
    expect(activityUpdateSchema.parse({ leadId: 'ｌｅａｄ-２' })).toEqual({ leadId: 'lead-2' });
  });

  it('rejeita leadId só com invisível na criação e no PUT', () => {
    expect(activitySchema.safeParse({ ...base, leadId: '\u200b\ufeff' }).success).toBe(false);
    expect(activityUpdateSchema.safeParse({ leadId: '\u00ad' }).success).toBe(false);
  });
});

describe('assertRealOwner — responsável em branco (FIX-AGENDA-33)', () => {
  it('rejeita owner só-espaços/só-invisível mesmo fora do schema', () => {
    for (const owner of ['', '   ', '\u200b\ufeff', '\u00ad']) {
      expect(() => assertRealOwner(owner), JSON.stringify(owner)).toThrow(
        /não é um responsável real/,
      );
    }
  });

  it('aceita responsável real com invisível de cópia no meio', () => {
    expect(() => assertRealOwner('Maria\u200b Silva')).not.toThrow();
  });
});
