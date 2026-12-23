import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

describe('canais de contato como link (id4207)', () => {
  it('ContactDetail e ContactList linkam e-mail e telefone via helpers', () => {
    for (const file of [
      '../../../features/contacts/components/ContactDetail.tsx',
      '../../../features/contacts/components/ContactList.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain('href={getEmailLink(contact.email)}');
      expect(source).toContain('href={getTelephoneLink(contact.phone)}');
    }
  });

  it('CnpjResultCard linka cada telefone e CompanyDetail linka o e-mail', () => {
    expect(
      read('../../../features/prospecting/components/prospecting-hub/CnpjResultCard.tsx'),
    ).toContain('href={getTelephoneLink(phone)}');
    expect(read('../../../features/companies/components/CompanyDetail.tsx')).toContain(
      'href={getEmailLink(contact.email)}',
    );
  });
  it('mailto crus restantes usam getEmailLink (id4207)', () => {
    for (const file of [
      '../../../features/intelligence/components/AIPendingActions.tsx',
      '../../../features/intelligence/components/AIPendingActionsInbox.tsx',
      '../../../features/market-intelligence/components/VisualOrgChart.tsx',
      '../../../features/prospecting/components/prospecting-hub/DecisionMakerSearch.tsx',
      '../../../features/prospecting/components/prospecting-hub/tools/HunterTool.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain('getEmailLink(');
      expect(source).not.toContain('mailto:${');
    }
  });

  it('CandidateCard, BitrixImportLeadCard e DailyPlanHub linkam canais via helpers', () => {
    const candidate = read(
      '../../../features/prospecting/components/prospecting-hub/CandidateCard.tsx',
    );
    expect(candidate).toContain('href={getEmailLink(contact.email)}');
    expect(candidate).toContain('href={getTelephoneLink(contact.phone)}');
    expect(candidate).not.toContain('mailto:${');
    const bitrix = read(
      '../../../features/integrations/components/bitrixImport/BitrixImportLeadCard.tsx',
    );
    expect(bitrix).toContain('href={getTelephoneLink(lead.phone)}');
    expect(bitrix).toContain('href={getEmailLink(lead.email)}');
    expect(bitrix).not.toContain('mailto:${');
    expect(read('../../../features/commercial-intelligence/components/DailyPlanHub.tsx')).toContain(
      'href={getTelephoneLink(item.phone)}',
    );
  });
});
