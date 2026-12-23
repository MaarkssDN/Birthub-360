import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface AlertRule {
  alert: string;
  expr: string;
  for?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

interface AlertGroup {
  name: string;
  rules: AlertRule[];
}

const ALERT_RULES_PATH = resolve(process.cwd(), 'infrastructure/observability/alert.rules.yml');

describe('infrastructure/observability/alert.rules.yml — cleanup de automações e bitrix-drift', () => {
  const raw = readFileSync(ALERT_RULES_PATH, 'utf8');
  const parsed = parse(raw) as { groups?: AlertGroup[] };

  it('é YAML válido com lista de grupos de alertas e cabeçalho do Alertmanager preservado', () => {
    expect(raw).toContain('Alertmanager');
    expect(Array.isArray(parsed?.groups)).toBe(true);
    expect((parsed.groups ?? []).length).toBeGreaterThanOrEqual(8);
  });

  it('preserva o grupo bitrix-drift do PR #910 com suas regras', () => {
    const bitrixDrift = parsed.groups?.find((g) => g.name.includes('bitrix-drift'));
    expect(bitrixDrift).toBeDefined();
    expect(bitrixDrift?.name).toBe('birthhub-360.bitrix-drift.pendente-instrumentacao');
    const names = (bitrixDrift?.rules ?? []).map((r) => r.alert);
    expect(names).toEqual(
      expect.arrayContaining(['BitrixDriftDetected', 'BitrixDriftScanStale', 'BitrixDriftMetricsAbsent']),
    );
  });

  it('define o grupo birthhub-360.automacoes-cleanup.ativos-hoje com regras de inventário e cardinalidade', () => {
    const cleanup = parsed.groups?.find(
      (g) => g.name === 'birthhub-360.automacoes-cleanup.ativos-hoje',
    );
    expect(cleanup).toBeDefined();
    const names = (cleanup?.rules ?? []).map((r) => r.alert);
    expect(names).toEqual(
      expect.arrayContaining([
        'AutomationCleanupPurgeCandidatesAccumulating',
        'AutomationCleanupPurgeOldestCandidateStale',
        'AutomationCleanupLineageBroken',
        'AutomationCleanupInventoryTruncated',
        'AutomationCleanupInventoryStale',
        'AutomationCleanupInventoryVanished',
        'AutomationCleanupInventoryTenantVanished',
        'AutomationCleanupInventoryAbsent',
        'AutomationCleanupOtelCardinalityOverflow',
      ]),
    );
    for (const rule of cleanup?.rules ?? []) {
      expect(rule.expr.trim().length).toBeGreaterThan(0);
      expect(rule.labels?.severity).toBeTruthy();
      expect(rule.annotations?.summary).toBeTruthy();
    }
  });
});
