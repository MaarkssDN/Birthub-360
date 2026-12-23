import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const currentLead = readFileSync(
  'src/features/mesa-tratamento/components/CurrentLeadCard.tsx',
  'utf8',
);
const reports = readFileSync('src/features/intelligence/components/ReportsHub.tsx', 'utf8');
const pending = readFileSync(
  'src/features/intelligence/components/AIPendingActions.tsx',
  'utf8',
);

describe('dl nos detalhes CurrentLead/Reports/AIPending (id4164)', () => {
  it('CurrentLeadCard: dados do lead e qualificação são dl com dt/dd pareados', () => {
    expect(currentLead.match(/<dl /g)).toHaveLength(2);
    expect(currentLead.match(/<\/dl>/g)).toHaveLength(2);
    // 6 pares de dados do lead + 6 pares de qualificação
    expect(currentLead.match(/<dt[\s>]/g)).toHaveLength(12);
    expect(currentLead.match(/<dd[\s>]/g)).toHaveLength(12);
    expect(currentLead).not.toContain('<span className="text-ink-2 block text-xs">');
    // telefone/e-mail: link dentro do dd
    expect(currentLead).toContain('href={`tel:${lead.phone}`}');
    expect(currentLead).toContain('href={`mailto:${lead.email}`}');
  });

  it('ReportsHub: dados-base são dl com 11 pares dt/dd', () => {
    expect(reports).toContain(
      '<dl className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">',
    );
    expect(reports.match(/<dt[\s>]/g)).toHaveLength(11);
    expect(reports.match(/<dd[\s>]/g)).toHaveLength(11);
    expect(reports).not.toContain('<span className="text-ink-2 block">');
  });

  it('AIPendingActions: os três ramos do cartão são dl com dt/dd pareados', () => {
    expect(pending.match(/<dl className="space-y-3">/g)).toHaveLength(3);
    expect(pending.match(/<\/dl>/g)).toHaveLength(3);
    // e-mail 3 + WhatsApp 3 + decisão 2 templates de par
    expect(pending.match(/<dt[\s>]/g)).toHaveLength(8);
    expect(pending.match(/<dd[\s>]/g)).toHaveLength(8);
    expect(pending).not.toContain('<p className="text-xs text-ink-2 font-medium">Para</p>');
    expect(pending).not.toContain(
      '<p className="text-xs text-ink-2 font-medium mb-1">Decisão recomendada</p>',
    );
  });
});
