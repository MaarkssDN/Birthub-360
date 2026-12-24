import { describe, expect, it } from 'vitest';
import { activitySchema } from '../../../lib/zod.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';

const base = {
  type: 'Tarefa',
  owner: 'Ana',
  date: '2026-12-18',
  leadId: 'lead-1',
};

describe('activitySchema — leadId com bordas (FIX-AGENDA-20)', () => {
  it('criação apara leadId com espaços de borda', () => {
    // Sem trim, a checagem de tenant procurava '  lead-1  ' e respondia 400
    // "lead não encontrado" para lead existente da própria organização.
    expect(activitySchema.parse({ ...base, leadId: '  lead-1  ' }).leadId).toBe('lead-1');
  });

  it('criação rejeita leadId só com espaços', () => {
    expect(activitySchema.safeParse({ ...base, leadId: '   ' }).success).toBe(false);
  });

  it('PUT apara leadId e rejeita só-espaços', () => {
    expect(activityUpdateSchema.parse({ leadId: '  lead-2  ' })).toEqual({ leadId: 'lead-2' });
    expect(activityUpdateSchema.safeParse({ leadId: '   ' }).success).toBe(false);
  });
});
