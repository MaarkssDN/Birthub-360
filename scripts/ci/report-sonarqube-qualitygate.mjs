import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const METRIC_LABELS = {
  new_coverage: 'Cobertura de testes em código novo',
  coverage: 'Cobertura de testes global',
  new_duplicated_lines_density: 'Densidade de duplicação em código novo',
  duplicated_lines_density: 'Densidade de duplicação global',
  new_reliability_rating: 'Confiabilidade em código novo (Bugs)',
  reliability_rating: 'Confiabilidade global (Bugs)',
  new_security_rating: 'Segurança em código novo (Vulnerabilidades)',
  security_rating: 'Segurança global (Vulnerabilidades)',
  new_maintainability_rating: 'Manutenibilidade em código novo (Code Smells)',
  maintainability_rating: 'Manutenibilidade global (Code Smells)',
  new_security_hotspots_reviewed: 'Security Hotspots revisados em código novo',
  security_hotspots_reviewed: 'Security Hotspots revisados global',
  new_violations: 'Novas violações',
  new_blocker_violations: 'Novas violações Bloqueadoras',
  new_critical_violations: 'Novas violações Críticas',
  new_major_violations: 'Novas violações Maiores',
};

const RATING_MAP = {
  1: 'A',
  2: 'B',
  3: 'C',
  4: 'D',
  5: 'E',
};

const COMPARATOR_SYMBOLS = {
  LT: '<',
  GT: '>',
  EQ: '=',
  NE: '!=',
};

/**
 * Parses key=value pairs from .scannerwork/report-task.txt
 */
export function parseReportTask(content) {
  const result = Object.create(null);
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) {
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx !== -1) {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      result[key] = val;
    }
  }
  return result;
}

export function formatValue(metricKey, rawValue) {
  const value =
    typeof rawValue === 'number'
      ? rawValue
      : typeof rawValue === 'string' && rawValue.length <= 32 && /^-?\d+(?:\.\d+)?$/.test(rawValue)
        ? Number(rawValue)
        : NaN;
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return 'N/A';
  if (metricKey.endsWith('_rating')) {
    const letter = RATING_MAP[value];
    return letter ? `${value} (${letter})` : 'N/A';
  }
  if (
    metricKey.includes('coverage') ||
    metricKey.includes('density') ||
    metricKey.includes('reviewed')
  ) {
    return value >= 0 && value <= 100 ? `${value.toFixed(1)}%` : 'N/A';
  }
  return String(value);
}

function formatComparator(comparator) {
  return typeof comparator === 'string' && Object.hasOwn(COMPARATOR_SYMBOLS, comparator)
    ? COMPARATOR_SYMBOLS[comparator]
    : '';
}

function trustedSonarBase(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
    throw new Error('INVALID_SONAR_HOST');
  }
  return url.href.replace(/\/+$/, '');
}

function sonarUrl(base, endpoint, parameters) {
  const url = new URL(`${base}/${endpoint}`);
  url.search = new URLSearchParams(parameters).toString();
  return url;
}

function validOpaqueId(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 128 &&
    !/[^A-Za-z0-9_-]/.test(value)
  );
}

function scannerTaskForReport(report, base, projectKey, prNumber, branch) {
  if (report.projectKey !== projectKey || !validOpaqueId(report.ceTaskId)) return null;
  try {
    if (trustedSonarBase(report.serverUrl) !== base) return null;
    const dashboard = new URL(report.dashboardUrl);
    const hostnameAndPath = `${dashboard.origin}${dashboard.pathname}`;
    if (
      dashboard.username ||
      dashboard.password ||
      hostnameAndPath !== `${base}/dashboard` ||
      dashboard.searchParams.get('id') !== projectKey ||
      (dashboard.searchParams.get('pullRequest') ?? '') !== prNumber ||
      (branch && (dashboard.searchParams.get('branch') ?? '') !== branch)
    ) {
      return null;
    }
    return report.ceTaskId;
  } catch {
    return null;
  }
}

/**
 * Sonar envia o comparador da condição de FALHA (GT 1 reprova acima de 1).
 * A exibição precisa mostrar o limite aceitável, não o operador de reprovação.
 * GT 1 → aceitável ≤ 1; LT 80 → aceitável ≥ 80; GT 3 → aceitável ≤ 3.
 */
export function formatAcceptance(comparator, metricKey, rawThreshold) {
  const threshold = formatValue(metricKey, rawThreshold);
  switch (comparator) {
    case 'GT':
      return `≤ ${threshold}`;
    case 'LT':
      return `≥ ${threshold}`;
    case 'EQ':
      return `= ${threshold}`;
    case 'NE':
      return `≠ ${threshold}`;
    default:
      return `${formatComparator(comparator)} ${threshold}`.trim();
  }
}

export function formatFailureRule(comparator, metricKey, rawThreshold) {
  return `${formatComparator(comparator)} ${formatValue(metricKey, rawThreshold)}`.trim();
}

/**
 * Queries the Sonar API with retry/backoff if task is still running.
 */
async function fetchWithAuth(url, token) {
  const headers = {
    Accept: 'application/json',
  };
  if (token) {
    const basicAuth = Buffer.from(`${token}:`).toString('base64');
    headers.Authorization = `Basic ${basicAuth}`;
  }
  const response = await fetch(url, { headers, redirect: 'error' });
  if (!response.ok) throw new Error('SONAR_HTTP_ERROR');
  return response.json();
}

/**
 * Main quality gate status reporter
 */
export async function reportQualityGate(options = {}) {
  const token = (options.token ?? process.env.SONAR_TOKEN ?? '').trim();
  let serverUrl;
  try {
    serverUrl = trustedSonarBase(
      options.hostUrl ?? process.env.SONAR_HOST_URL ?? 'https://sonarcloud.io',
    );
  } catch {
    return { ok: false, error: 'INVALID_SONAR_HOST' };
  }
  const projectKey = (
    options.projectKey ??
    process.env.SONAR_PROJECT_KEY ??
    'MaarkssDN_Birthub-360'
  ).trim();
  if (!projectKey || projectKey.length > 200 || /[^A-Za-z0-9_.:-]/.test(projectKey)) {
    return { ok: false, error: 'INVALID_SONAR_PROJECT' };
  }
  const prNumber = (options.prNumber ?? process.env.PR_NUMBER ?? '').trim();
  if (prNumber && (prNumber.length > 16 || /[^0-9]/.test(prNumber))) {
    return { ok: false, error: 'INVALID_SONAR_PR' };
  }
  const configuredBranch = (options.branch ?? process.env.GITHUB_BRANCH ?? '').trim();
  const branch =
    !prNumber && configuredBranch !== 'main' && configuredBranch !== 'master'
      ? configuredBranch
      : '';
  const target = prNumber ? { pullRequest: prNumber } : branch ? { branch } : {};
  const dashboardUrl = sonarUrl(serverUrl, 'dashboard', { id: projectKey, ...target }).href;

  const reportTaskPath =
    options.reportTaskPath ?? path.resolve(process.cwd(), '.scannerwork/report-task.txt');

  let ceTaskId = null;
  let analysisId = null;

  try {
    const report = parseReportTask(fs.readFileSync(reportTaskPath, 'utf8'));
    ceTaskId = scannerTaskForReport(report, serverUrl, projectKey, prNumber, branch);
  } catch (err) {
    if (err?.code !== 'ENOENT') console.warn('[AVISO] Falha ao ler report-task.txt.');
  }

  if (!token) {
    console.warn(
      '[AVISO] SONAR_TOKEN não disponível. O detalhamento do Quality Gate requer token de autenticação.',
    );
    return { ok: false, error: 'SONAR_TOKEN_MISSING' };
  }

  if (ceTaskId) {
    try {
      const taskUrl = sonarUrl(serverUrl, 'api/ce/task', { id: ceTaskId });
      const { task } = await fetchWithAuth(taskUrl, token);
      if (
        task?.componentKey === projectKey &&
        validOpaqueId(task.analysisId) &&
        (prNumber ? String(task.pullRequest) === prNumber : !task.pullRequest) &&
        (!branch || task.branch === branch)
      ) {
        analysisId = task.analysisId;
      }
    } catch {
      console.warn('[AVISO] Não foi possível vincular a análise da tarefa do scanner.');
    }
  }

  const qgUrl = sonarUrl(
    serverUrl,
    'api/qualitygates/project_status',
    analysisId ? { analysisId } : { projectKey, ...target },
  );
  let statusData;
  try {
    statusData = await fetchWithAuth(qgUrl, token);
  } catch {
    console.error('[ERRO] Falha ao consultar status do Quality Gate no Sonar.');
    return { ok: false, error: 'SONAR_STATUS_REQUEST_FAILED' };
  }

  const projectStatus = statusData?.projectStatus;
  if (!projectStatus || !['OK', 'WARN', 'ERROR', 'NONE'].includes(projectStatus.status)) {
    console.error('[ERRO] Resposta inesperada do SonarQube (ausência de projectStatus).');
    return { ok: false, error: 'INVALID_RESPONSE' };
  }

  const overallStatus = projectStatus.status; // 'OK', 'WARN', 'ERROR'
  const conditions = Array.isArray(projectStatus.conditions) ? projectStatus.conditions : [];

  console.log('====================================================');
  console.log(' BIRTHUB 360 — DIAGNÓSTICO DO QUALITY GATE SONAR   ');
  console.log('====================================================');
  console.log(`Projeto:        ${projectKey}`);
  console.log(
    `Status Global:  ${overallStatus === 'OK' ? 'APROVADO (PASSED)' : 'REPROVADO (FAILED)'}`,
  );
  if (dashboardUrl) {
    console.log(`Dashboard:      ${dashboardUrl}`);
  }
  console.log('----------------------------------------------------');

  const failedConditions = [];
  const passedConditions = [];

  for (const c of conditions) {
    if (!c || !['OK', 'WARN', 'ERROR', 'NO_VALUE'].includes(c.status)) continue;
    const metricKey =
      typeof c.metricKey === 'string' && Object.hasOwn(METRIC_LABELS, c.metricKey)
        ? c.metricKey
        : 'unknown_metric';
    const isError = c.status === 'ERROR';
    const isWarn = c.status === 'WARN';
    const label = METRIC_LABELS[metricKey] ?? 'Métrica não reconhecida';
    const actual = formatValue(metricKey, c.actualValue);
    const rawThreshold = c.errorThreshold ?? c.warningThreshold;
    const comparator = formatComparator(c.comparator);
    const threshold = formatValue(metricKey, rawThreshold);
    const acceptance = formatAcceptance(c.comparator, metricKey, rawThreshold);
    const failureRule = formatFailureRule(c.comparator, metricKey, rawThreshold);

    const conditionItem = {
      metricKey,
      label,
      status: c.status,
      actual,
      comparator,
      threshold,
      acceptance,
      failureRule,
      isError,
      isWarn,
    };

    if (isError || isWarn) {
      failedConditions.push(conditionItem);
    } else {
      passedConditions.push(conditionItem);
    }
  }

  if (failedConditions.length > 0) {
    console.log('\n❌ CONDIÇÕES REPROVADAS DO QUALITY GATE:');
    for (const c of failedConditions) {
      console.log(
        `  ✖ [${c.status}] ${c.label} (${c.metricKey})\n` +
          `      Atual:     ${c.actual}\n` +
          `      Aceitável: ${c.acceptance}\n` +
          `      Falha quando: ${c.failureRule}`,
      );
      console.log(
        `::error title=SonarQube Quality Gate [${c.metricKey}]::${c.label} está em ${c.actual}. Aceitável: ${c.acceptance}. Condição de falha do Sonar: ${c.failureRule}`,
      );
    }
  }

  if (passedConditions.length > 0) {
    console.log('\n✅ CONDIÇÕES APROVADAS:');
    for (const c of passedConditions) {
      console.log(`  ✔ [OK] ${c.label}: ${c.actual} (aceitável ${c.acceptance})`);
    }
  }

  // Gera GitHub Actions Step Summary se GITHUB_STEP_SUMMARY estiver disponível
  const stepSummaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (stepSummaryPath) {
    try {
      let md = `## 📊 Diagnóstico do SonarQube Quality Gate\n\n`;
      md += `**Status Global:** ${overallStatus === 'OK' ? '✅ **APROVADO**' : '❌ **REPROVADO**'}\n\n`;
      if (dashboardUrl) {
        md += `🔗 [Ver painel completo no SonarCloud](<${dashboardUrl}>)\n\n`;
      }
      md += `| Métrica | Status | Valor Atual | Aceitável | Falha quando |\n`;
      md += `| :--- | :---: | :---: | :---: | :---: |\n`;

      for (const c of [...failedConditions, ...passedConditions]) {
        const icon = c.isError ? '❌ ERROR' : c.isWarn ? '⚠️ WARN' : '✅ OK';
        md += `| **${c.label}**<br>(\`${c.metricKey}\`) | ${icon} | **${c.actual}** | ${c.acceptance} | ${c.failureRule} |\n`;
      }
      md += `\n`;
      fs.appendFileSync(stepSummaryPath, md, 'utf8');
    } catch {
      console.warn('[AVISO] Falha ao escrever GITHUB_STEP_SUMMARY.');
    }
  }

  console.log('====================================================\n');
  return {
    ok: overallStatus === 'OK',
    status: overallStatus,
    failedConditions,
    passedConditions,
  };
}

// CLI runner
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  reportQualityGate()
    .then((_result) => {
      // O objetivo do reporter é dar visibilidade clara às métricas.
      // O step anterior do SonarQube Scan já falha com código 1 quando QG reprova.
      // Aqui saímos com 0 para que o relatório sempre seja exibido no log e no summary.
      process.exit(0);
    })
    .catch((err) => {
      console.error(`[ERRO INESPERADO] ${err.message}`);
      process.exit(0);
    });
}
