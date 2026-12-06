import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatAcceptance,
  formatFailureRule,
  formatValue,
  parseReportTask,
  reportQualityGate,
} from '../../../scripts/ci/report-sonarqube-qualitygate.mjs';

describe('relatório do Quality Gate Sonar', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('traduz comparadores de falha para o limite aceitável', () => {
    expect(formatAcceptance('GT', 'new_reliability_rating', '1')).toBe('≤ 1 (A)');
    expect(formatAcceptance('GT', 'new_security_rating', '1')).toBe('≤ 1 (A)');
    expect(formatAcceptance('LT', 'new_coverage', '80')).toBe('≥ 80.0%');
    expect(formatAcceptance('GT', 'new_duplicated_lines_density', '3')).toBe('≤ 3.0%');
    expect(formatAcceptance('LT', 'new_security_hotspots_reviewed', '100')).toBe('≥ 100.0%');
    expect(formatAcceptance('EQ', 'new_violations', '0')).toBe('= 0');
    expect(formatAcceptance('NE', 'new_violations', '2')).toBe('≠ 2');
  });

  it('formata classificação, percentual e a regra bruta de falha', () => {
    expect(formatValue('new_reliability_rating', '4')).toBe('4 (D)');
    expect(formatValue('new_security_rating', '3')).toBe('3 (C)');
    expect(formatValue('new_maintainability_rating', '1')).toBe('1 (A)');
    expect(formatValue('new_coverage', '39.6')).toBe('39.6%');
    expect(formatValue('new_blocker_violations', '2')).toBe('2');
    expect(formatValue('new_coverage', '')).toBe('N/A');
    expect(formatFailureRule('GT', 'new_reliability_rating', '1')).toBe('> 1 (A)');
    expect(formatFailureRule('LT', 'new_coverage', '80')).toBe('< 80.0%');
  });

  it('lê o report-task do scanner', () => {
    const parsed = parseReportTask(`
# comentario
serverUrl=https://sonarcloud.io/
projectKey=MaarkssDN_Birthub-360
ceTaskId=AYx
`);
    expect(parsed.serverUrl).toBe('https://sonarcloud.io/');
    expect(parsed.projectKey).toBe('MaarkssDN_Birthub-360');
    expect(parsed.ceTaskId).toBe('AYx');
  });

  it('recusa detalhar o gate sem token', async () => {
    const result = await reportQualityGate({ token: '  ', reportTaskPath: 'ausente.txt' });
    expect(result).toEqual({ ok: false, error: 'SONAR_TOKEN_MISSING' });
  });

  it('mostra o aceitável e preserva o status real da API', async () => {
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line?: unknown) => {
      logs.push(String(line));
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          projectStatus: {
            status: 'ERROR',
            conditions: [
              {
                status: 'ERROR',
                metricKey: 'new_reliability_rating',
                comparator: 'GT',
                errorThreshold: '1',
                actualValue: '4',
              },
              {
                status: 'ERROR',
                metricKey: 'new_coverage',
                comparator: 'LT',
                errorThreshold: '80',
                actualValue: '39.6',
              },
              {
                status: 'OK',
                metricKey: 'new_duplicated_lines_density',
                comparator: 'GT',
                errorThreshold: '3',
                actualValue: '0.4',
              },
            ],
          },
        }),
      })),
    );

    const result = await reportQualityGate({
      token: 'token-de-teste',
      projectKey: 'MaarkssDN_Birthub-360',
      reportTaskPath: 'ausente.txt',
    });

    expect(result.ok).toBe(false);
    expect(result.status).toBe('ERROR');
    expect(result.failedConditions[0].acceptance).toBe('≤ 1 (A)');
    expect(result.failedConditions[1].acceptance).toBe('≥ 80.0%');
    expect(result.passedConditions[0].acceptance).toBe('≤ 3.0%');
    const joined = logs.join('\n');
    expect(joined).toContain('Aceitável: ≤ 1 (A)');
    expect(joined).toContain('Aceitável: ≥ 80.0%');
    expect(joined).toContain('Falha quando: > 1 (A)');
    expect(joined).not.toContain('exige > 1');
    expect(joined).not.toContain('exige < 80');
  });
  it('keeps queries on the configured origin and retains the selected PR', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonar-report-fixture-'));
    try {
      const reportTaskPath = join(dir, 'report-task.txt');
      writeFileSync(reportTaskPath, [
        'serverUrl=https://other.example.invalid',
        'projectKey=another-project',
        'ceTaskId=synthetic',
      ].join('\n'));
      const fetch = vi.fn(async () => ({
        ok: true,
        json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }),
      }));
      vi.stubGlobal('fetch', fetch);
      const result = await reportQualityGate({
        token: 'synthetic',
        hostUrl: 'https://sonar.example.invalid/sonar',
        projectKey: 'sample',
        prNumber: '42',
        reportTaskPath,
      });
      expect(result.ok).toBe(true);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(
        new URL('https://sonar.example.invalid/sonar/api/qualitygates/project_status?projectKey=sample&pullRequest=42'),
        expect.objectContaining({ redirect: 'error' }),
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.each(['42', '43', undefined])('binds a scanner task to the requested PR (task PR: %s)', async (taskPr) => {
    const dir = mkdtempSync(join(tmpdir(), 'sonar-task-fixture-'));
    try {
      const reportTaskPath = join(dir, 'report-task.txt');
      writeFileSync(reportTaskPath, [
        'serverUrl=https://sonar.example.invalid/',
        'projectKey=sample',
        'dashboardUrl=https://sonar.example.invalid/dashboard?id=sample&pullRequest=42',
        'ceTaskId=task_fixture',
      ].join('\n'));
      const fetch = vi.fn()
        .mockResolvedValueOnce({
          ok: true, json: async () => ({
            task: { componentKey: 'sample', pullRequest: taskPr, analysisId: 'analysis_fixture' },
          }),
        })
        .mockResolvedValueOnce({
          ok: true, json: async () => ({ projectStatus: { status: 'OK', conditions: [] } }),
        });
      vi.stubGlobal('fetch', fetch);
      expect((await reportQualityGate({
        token: 'synthetic', hostUrl: 'https://sonar.example.invalid', projectKey: 'sample',
        prNumber: '42', reportTaskPath,
      })).ok).toBe(true);
      expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
        'https://sonar.example.invalid/api/ce/task?id=task_fixture',
        taskPr === '42'
          ? 'https://sonar.example.invalid/api/qualitygates/project_status?analysisId=analysis_fixture'
          : 'https://sonar.example.invalid/api/qualitygates/project_status?projectKey=sample&pullRequest=42',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps validated details in logs and does not persist API data in the summary', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sonar-summary-fixture-'));
    try {
      const summary = join(dir, 'summary');
      vi.stubEnv('GITHUB_STEP_SUMMARY', summary);
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.stubGlobal('fetch', vi.fn(async () => ({
        ok: true,
        json: async () => ({ projectStatus: {
          status: 'ERROR',
          conditions: [{
            status: 'ERROR', metricKey: 'external-metric-label-fixture', comparator: 'unexpected-operator',
            actualValue: 'not-a-number-fixture', errorThreshold: '5',
          }],
        } }),
      })));
      const result = await reportQualityGate({
        token: 'synthetic', hostUrl: 'https://sonar.example.invalid', projectKey: 'sample',
        prNumber: '42', reportTaskPath: join(dir, 'absent.txt'),
      });
      expect(result).toMatchObject({ ok: false, status: 'ERROR' });
      const md = readFileSync(summary, 'utf8');
      expect(md).toContain('https://sonar.example.invalid/dashboard?id=sample&pullRequest=42');
      expect(md).toContain('no log desta etapa');
      expect(md).not.toMatch(/ERROR|Métrica não reconhecida|N\/A|unknown_metric/);
      const logs = log.mock.calls.map(([text]) => String(text)).join('\n');
      expect(logs).toContain('Métrica não reconhecida');
      expect(logs).toContain('N/A');
      expect(logs).not.toMatch(/external-metric-label-fixture|unexpected-operator|not-a-number-fixture/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

});
