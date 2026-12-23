import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const proposta = read('../../crm360/components/PropostaForm.tsx');
const objection = read('./ObjectionItemForm.tsx');
const qualification = read('./QualificationItemForm.tsx');

describe('form erro aria (Proposta/Objection/Qualification)', () => {
  it('PropostaForm associa title e lineItems name ao erro', () => {
    expect(proposta).toContain("aria-describedby={errors.title ? 'doc-title-error' : undefined}");
    expect(proposta).toContain('id="doc-title-error" role="alert"');
    expect(proposta).toContain('line-item-${index}-name-error');
    expect(proposta).toContain('aria-invalid={!!errors.lineItems?.[index]?.name}');
  });
  it('ObjectionItemForm associa os 6 campos', () => {
    for (const id of ['oi-title','oi-segment','oi-persona','oi-objection','oi-script','oi-diff']) {
      expect(objection).toContain(`'${id}-error'`);
      expect(objection).toContain(`id="${id}-error" role="alert"`);
    }
    expect(objection.match(/aria-invalid/g)).toHaveLength(6);
  });
  it('QualificationItemForm associa os 4 campos', () => {
    for (const id of ['qi-segment','qi-persona','qi-question','qi-answer']) {
      expect(qualification).toContain(`'${id}-error'`);
      expect(qualification).toContain(`id="${id}-error" role="alert"`);
    }
    expect(qualification.match(/aria-invalid/g)).toHaveLength(4);
  });
});
