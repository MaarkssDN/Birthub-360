import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_OBSERVATIONS_MAX,
  ACTIVITY_OWNER_MAX,
  validateActivityForm,
} from '../domain/activityFormDate.js';

/**
 * FIX-AGENDA-14: o submit de nova atividade não validava owner/observações/
 * data contra o `activitySchema` do servidor e nem tratava a rejeição do
 * POST (try/finally sem catch) — falha de criação era silenciosa.
 */
const VALID = {
  leadId: 'lead-1',
  owner: 'Maria',
  observations: 'Ligar amanhã',
  date: '2026-12-18',
};

describe('validateActivityForm', () => {
  it('aceita formulário válido e tetos exatos', () => {
    expect(validateActivityForm(VALID)).toBeNull();
    expect(
      validateActivityForm({
        ...VALID,
        owner: 'a'.repeat(ACTIVITY_OWNER_MAX),
        observations: 'b'.repeat(ACTIVITY_OBSERVATIONS_MAX),
      }),
    ).toBeNull();
  });

  it('rejeita sem lead e owner vazio/só-espaços/acima do teto', () => {
    expect(validateActivityForm({ ...VALID, leadId: '' })).toMatch(/negócio/);
    expect(validateActivityForm({ ...VALID, owner: '' })).toMatch(/responsável/);
    expect(validateActivityForm({ ...VALID, owner: '   ' })).toMatch(/responsável/);
    expect(validateActivityForm({ ...VALID, owner: 'a'.repeat(ACTIVITY_OWNER_MAX + 1) })).toMatch(
      /120/,
    );
  });

  it('rejeita observações acima de 5000 caracteres', () => {
    expect(
      validateActivityForm({ ...VALID, observations: 'b'.repeat(ACTIVITY_OBSERVATIONS_MAX + 1) }),
    ).toMatch(/5000/);
  });

  it('rejeita data vazia, malformada ou inexistente', () => {
    expect(validateActivityForm({ ...VALID, date: '' })).toMatch(/data/);
    expect(validateActivityForm({ ...VALID, date: '18/12/2026' })).toMatch(/data/);
    expect(validateActivityForm({ ...VALID, date: '2026-02-30' })).toMatch(/data/);
    expect(validateActivityForm({ ...VALID, date: '2026-13-01' })).toMatch(/data/);
  });
});
