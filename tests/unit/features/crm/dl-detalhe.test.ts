import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const lead = readFileSync(
  'src/features/crm/components/LeadDetailDrawerProfileSections.tsx',
  'utf8',
);
const company = readFileSync('src/features/companies/components/CompanyDetail.tsx', 'utf8');

describe('dl nos detalhes LeadDetail/CompanyDetail (id4164)', () => {
  it('LeadDetail: grade da empresa e contato são dl com dt/dd pareados', () => {
    expect(lead.match(/<dl /g)).toHaveLength(2);
    expect(lead.match(/<\/dl>/g)).toHaveLength(2);
    // 8 pares da empresa + e-mail/telefone do contato
    expect(lead.match(/<dt[\s>]/g)).toHaveLength(10);
    expect(lead.match(/<dd[\s>]/g)).toHaveLength(10);
    expect(lead).not.toContain('<span className="text-[10px] text-ink-2 font-medium block">');
    expect(lead).toContain('<dt className="sr-only">E-mail</dt>');
    expect(lead).toContain('<dt className="sr-only">Telefone</dt>');
  });

  it('CompanyDetail: Dados Cadastrais é dl com 5 pares dt/dd', () => {
    expect(company).toContain('<dl className="space-y-3 text-xs">');
    expect(company.match(/<dt[\s>]/g)).toHaveLength(5);
    expect(company.match(/<dd[\s>]/g)).toHaveLength(5);
    expect(company).not.toContain('<span className="text-ink-2">');
    expect(company).not.toContain('<p className="font-bold text-ink mt-0.5">');
  });
});
