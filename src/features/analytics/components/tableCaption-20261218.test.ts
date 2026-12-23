import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const analytics = readFileSync('src/features/analytics/components/Analytics.tsx', 'utf8');
const swarm = readFileSync('src/features/intelligence/components/SwarmDashboard.tsx', 'utf8');

describe('caption/scope em tabelas de dashboards', () => {
  it('TableTwin expõe caption com o título do card e th scope=col', () => {
    expect(analytics).toContain('<caption className="sr-only">{caption}</caption>');
    expect(analytics).toContain('caption={title}');
    expect(analytics).toContain('<th key={h} scope="col"');
  });

  it('SwarmDashboard expõe caption de SLO e scope=col em todos os th', () => {
    expect(swarm).toContain('SLO por agente nos últimos');
    expect(swarm.match(/<th scope="col"/g)).toHaveLength(6);
    expect(swarm.match(/<th[\s>](?![^>]*scope=)/g)).toBeNull();
  });
});
