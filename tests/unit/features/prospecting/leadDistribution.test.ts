import { describe, expect, it } from 'vitest';
import { buildLeadDistribution } from '../../../../src/features/prospecting/outbound/server/routes/campaigns.routes.js';

describe('buildLeadDistribution', () => {
  it('agrupa por vendedor com total real e stage default', () => {
    const groups = buildLeadDistribution(
      [
        { id: 's1', company: 'acme' },
        { id: 's2', company: 'acme' },
        { id: 's3', company: null },
      ],
      [
        { assigned_to: 's1', total_leads: '250', id: 'l1', stage: null },
        { assigned_to: 's1', total_leads: '250', id: 'l2', stage: 'novo' },
        { assigned_to: 'gestor', total_leads: 9, id: 'lx', stage: 'novo' },
      ],
    );
    expect(groups.acme.totalLeads).toBe(250);
    expect(groups.acme.sellers[0].leads).toHaveLength(2);
    expect(groups.acme.sellers[0].leads[0].stage).toBe('prospecto');
    expect(groups.acme.sellers[1]).toMatchObject({ leads: [], totalLeads: 0 });
    expect(groups.birthhub360.sellers).toHaveLength(1);
  });
});
