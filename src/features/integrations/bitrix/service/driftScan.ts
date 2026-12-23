import { randomUUID } from 'node:crypto';
import { requestContext } from '../../../../lib/async-context.js';
import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';
import { callBitrix, getStatusLabels } from './client.js';
import { getDealStages } from './deals.js';
import {
  type CanonicalSyncRecord,
  type DriftComparisonReport,
  detectBitrixLocalDrift,
} from './driftMonitor.js';
import { bitrixSyncFailuresTotal } from './metrics.js';

// ── Scan periódico de drift Bitrix ↔ banco local (handoff 100-para-59, ONDA-034) ────────────────
//
// `detectBitrixLocalDrift` (driftMonitor.ts) compara registros canônicos Bitrix × Lead locais via
// checksum, mas até aqui era código morto: nenhum chamador de produção. Este módulo é o chamador
// — varre o portal Bitrix de cada conexão ativa e o banco local da organização, e persiste um
// resumo por (conexão, entidade) em BitrixSyncLog (mesmo precedente de syncRules.ts, que usa
// `errorMessage` em linhas `success` para notas não-fatais como teto de paginação).
//
// Escopo canônico deliberadamente conservador (v1): compara stage (normalizado para o ID
// STATUS_ID/STAGE_ID do Bitrix), título e valor — `fields` vai vazio dos dois lados, então
// divergência em campos UF_CRM_* ainda NÃO é detectada (limitação registrada no relatório do
// handoff; exigiria reproduzir applyInboundCustomFields nas duas direções). Para Deal, `title`
// fica null dos dois lados de propósito: no import, o "título" local é o nome da EMPRESA
// (company.TITLE || deal.TITLE), não o TITLE do negócio — comparar os dois geraria falso drift
// em todo deal que tem empresa com nome diferente do título do negócio.
//
// Multi-tenancy: mesma disciplina de runBitrixSyncTick — descoberta de organizações sob
// bypass_rls (Organization está na allowlist), todo o resto dentro de requestContext.run com o
// tenantId real. `Lead.bitrixLeadId`/`bitrixDealId` não são escopados por conexão (o modelo não
// tem connectionId), então numa organização com MÚLTILAS conexões Bitrix o mesmo conjunto local
// é comparado contra cada portal — um registro importado do portal A aparece como
// missing-remote no portal B. Limitação conhecida; na prática a maioria das organizações tem
// uma única conexão.

/** Mesmo teto de páginas de findUnimportedBitrixLeadIds/findUnimportedBitrixDealIds (~50/página → ~1000 registros por entidade por conexão). */
const DRIFT_SCAN_MAX_PAGES = 20;
/** Quantos itens de drift entram na mensagem resumida persistida em BitrixSyncLog.errorMessage. */
const DRIFT_LOG_SAMPLE_SIZE = 10;

type DriftEntityType = 'lead' | 'deal';

interface BitrixConnectionRef {
  id: string;
  webhookUrl: string;
}

interface RemotePageResult {
  records: CanonicalSyncRecord[];
  /** Categorias de Deal vistas nas páginas (só usado para resolver STAGE_ID → label/id). */
  categoryIds: Set<string>;
  pagesScanned: number;
  pagesExhausted: boolean;
}

/**
 * Normaliza o stage local (`bitrixStageLabel`) para o ID do Bitrix. O campo local é ambíguo por
 * construção: a importação manual grava o NOME da etapa (labels.get(...) em leads.ts/deals.ts)
 * enquanto o webhook de entrada grava o ID cru (bitrix.webhook.ts). Comparar nome-com-ID direto
 * marcaria drift permanente em registros tocados por webhook — aqui resolvemos nome→ID quando
 * possível; se não resolver, mantém o valor bruto (pode gerar drift, que é o comportamento
 * honesto: a representação local realmente diverge do formato canônico).
 */
function normalizeLocalStageId(
  stored: string | null | undefined,
  validIds: Set<string>,
  nameToId: Map<string, string>,
): string | null {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (validIds.has(trimmed)) return trimmed;
  return nameToId.get(trimmed) ?? trimmed;
}

/** Mapa reverso nome→ID; em caso de nome duplicado (ex.: mesma etapa em pipelines diferentes), a primeira ocorrência vence — colisão é rara e o resultado é no máximo um drift falso pontual. */
function buildNameToId(labels: Map<string, string>): Map<string, string> {
  const nameToId = new Map<string, string>();
  for (const [id, name] of labels) {
    if (!nameToId.has(name)) nameToId.set(name, id);
  }
  return nameToId;
}

// Tipos de página nomeados: anotar `data` explicitamente quebra a inferência circular
// (`start` → argumento da chamada → `data` → `start`) que o tsc acusa como TS7022.
type BitrixLeadListPage = {
  result: Array<{
    ID: string;
    TITLE?: string;
    COMPANY_TITLE?: string;
    NAME?: string;
    LAST_NAME?: string;
    STATUS_ID?: string;
  }>;
  next?: number;
};

type BitrixDealListPage = {
  result: Array<{
    ID: string;
    CATEGORY_ID?: string;
    STAGE_ID?: string;
    OPPORTUNITY?: string;
  }>;
  next?: number;
};

// Inserções concorrentes no portal deslocam as páginas: o mesmo registro pode aparecer em
// duas páginas do mesmo scan. Última ocorrência vence (é a leitura mais recente).
function dedupeRecords(records: CanonicalSyncRecord[]): CanonicalSyncRecord[] {
  return [...new Map(records.map((r) => [r.bitrixRecordId, r])).values()];
}

async function fetchRemoteLeadRecords(webhookUrl: string): Promise<RemotePageResult> {
  const records: CanonicalSyncRecord[] = [];
  let start: number | null = 0;
  let pagesScanned = 0;

  while (start !== null && pagesScanned < DRIFT_SCAN_MAX_PAGES) {
    const data: BitrixLeadListPage = await callBitrix<BitrixLeadListPage>(
      webhookUrl,
      'crm.lead.list',
      {
        select: ['ID', 'TITLE', 'COMPANY_TITLE', 'NAME', 'LAST_NAME', 'STATUS_ID'],
        order: { DATE_CREATE: 'ASC' },
        start,
      },
    );
    pagesScanned++;
    for (const raw of data.result) {
      records.push({
        bitrixRecordId: raw.ID,
        // Stage canônico = ID cru do Bitrix (STATUS_ID) — o lado local é normalizado para o
        // mesmo formato por normalizeLocalStageId. Título usa a mesma precedência que a
        // importação (leads.ts) e o push outbound (outboundSync.ts) usam para derivar o nome
        // da empresa local — assim os três caminhos convergem para o mesmo valor.
        stage: raw.STATUS_ID ?? null,
        title:
          raw.TITLE ||
          raw.COMPANY_TITLE ||
          [raw.NAME, raw.LAST_NAME].filter(Boolean).join(' ').trim() ||
          null,
        value: null,
        fields: {},
      });
    }
    // Cursor que não avança (next <= start) encerraria em loop até o teto relendo a mesma
    // página e duplicando registros — trata como scan incompleto, não como esgotado.
    start = data.next !== undefined && data.next > start ? data.next : null;
    if (data.next !== undefined && start === null) {
      return { records: dedupeRecords(records), categoryIds: new Set(), pagesScanned, pagesExhausted: false };
    }
  }
  return { records: dedupeRecords(records), categoryIds: new Set(), pagesScanned, pagesExhausted: start === null };
}

async function fetchRemoteDealRecords(webhookUrl: string): Promise<RemotePageResult> {
  const records: CanonicalSyncRecord[] = [];
  const categoryIds = new Set<string>();
  let start: number | null = 0;
  let pagesScanned = 0;

  while (start !== null && pagesScanned < DRIFT_SCAN_MAX_PAGES) {
    const data: BitrixDealListPage = await callBitrix<BitrixDealListPage>(
      webhookUrl,
      'crm.deal.list',
      {
        select: ['ID', 'CATEGORY_ID', 'STAGE_ID', 'OPPORTUNITY'],
        order: { DATE_CREATE: 'ASC' },
        start,
      },
    );
    pagesScanned++;
    for (const raw of data.result) {
      if (raw.CATEGORY_ID) categoryIds.add(raw.CATEGORY_ID);
      const opportunity = raw.OPPORTUNITY != null ? Number(raw.OPPORTUNITY) : null;
      records.push({
        bitrixRecordId: raw.ID,
        stage: raw.STAGE_ID ?? null,
        // title propositalmente null — ver comentário de topo do arquivo.
        title: null,
        value: opportunity != null && Number.isFinite(opportunity) ? opportunity : null,
        fields: {},
      });
    }
    start = data.next !== undefined && data.next > start ? data.next : null;
    if (data.next !== undefined && start === null) {
      return { records: dedupeRecords(records), categoryIds, pagesScanned, pagesExhausted: false };
    }
  }

  return { records: dedupeRecords(records), categoryIds, pagesScanned, pagesExhausted: start === null };
}

interface LocalLeadRow {
  id: string;
  bitrixLeadId: string | null;
  bitrixDealId: string | null;
  bitrixStageLabel: string | null;
  title: string | null;
  amount: number | null;
  company: { tradeName: string | null; legalName: string | null } | null;
}

async function fetchLocalLeads(
  organizationId: string,
  entityType: DriftEntityType,
  onlyBitrixIds?: string[],
): Promise<LocalLeadRow[]> {
  const idField = entityType === 'lead' ? 'bitrixLeadId' : 'bitrixDealId';
  return prisma.lead.findMany({
    where: {
      organizationId,
      [idField]: onlyBitrixIds ? { in: onlyBitrixIds } : { not: null },
    },
    select: {
      id: true,
      bitrixLeadId: true,
      bitrixDealId: true,
      bitrixStageLabel: true,
      title: true,
      amount: true,
      company: { select: { tradeName: true, legalName: true } },
    },
  });
}

function toLocalCanonicalRecords(
  rows: LocalLeadRow[],
  entityType: DriftEntityType,
  validStageIds: Set<string>,
  stageNameToId: Map<string, string>,
): CanonicalSyncRecord[] {
  const records: CanonicalSyncRecord[] = [];
  for (const row of rows) {
    const bitrixRecordId =
      entityType === 'lead' ? row.bitrixLeadId : (row.bitrixDealId ?? row.bitrixLeadId);
    if (!bitrixRecordId) continue;
    records.push({
      bitrixRecordId,
      localId: row.id,
      stage: normalizeLocalStageId(row.bitrixStageLabel, validStageIds, stageNameToId),
      // Para lead, o nome canônico é o da empresa (mesma precedência do remote/import/outbound).
      // Para deal, title é null dos dois lados — ver comentário de topo do arquivo.
      title:
        entityType === 'lead'
          ? row.company?.tradeName || row.company?.legalName || row.title || null
          : null,
      value: entityType === 'deal' ? (row.amount ?? null) : null,
      fields: {},
    });
  }
  return records;
}

function buildDriftSummaryMessage(report: DriftComparisonReport): string | null {
  if (report.driftedCount === 0) return null;
  const sample = report.items
    .filter((i) => i.reason !== 'unknown-partial-scan')
    .slice(0, DRIFT_LOG_SAMPLE_SIZE)
    .map((i) => `${i.bitrixRecordId}(${i.reason})`)
    .join(', ');
  const suffix = report.driftedCount > DRIFT_LOG_SAMPLE_SIZE ? ', …' : '';
  return (
    `Drift detectado: ${report.driftedCount} de ${report.totalRemote} registros divergentes ` +
    `(in-sync: ${report.inSyncCount}, local: ${report.totalLocal}). Amostra: ${sample}${suffix}`
  );
}

async function scanEntityForConnection(
  organizationId: string,
  connection: BitrixConnectionRef,
  entityType: DriftEntityType,
  correlationId: string,
): Promise<{ drifted: number; failed: boolean }> {
  try {
    const webhookUrl = connection.webhookUrl;
    let remote: RemotePageResult;
    let stageNameToId = new Map<string, string>();
    const validStageIds = new Set<string>();

    if (entityType === 'lead') {
      const statusLabels = await getStatusLabels(webhookUrl);
      for (const id of statusLabels.keys()) validStageIds.add(id);
      stageNameToId = buildNameToId(statusLabels);
      remote = await fetchRemoteLeadRecords(webhookUrl);
    } else {
      remote = await fetchRemoteDealRecords(webhookUrl);
      // Resolve labels de etapa por categoria vista no scan — getDealStages já valida que a
      // conexão pertence à organização (getConnectionWebhookUrl faz findFirst por tenant).
      await Promise.all(
        [...remote.categoryIds].map(async (categoryId) => {
          const stages = await getDealStages(organizationId, connection.id, categoryId);
          for (const s of stages) {
            validStageIds.add(s.id);
            if (!stageNameToId.has(s.name)) stageNameToId.set(s.name, s.id);
          }
        }),
      );
    }

    for (const r of remote.records) {
      if (r.stage) validStageIds.add(r.stage);
    }

    // Scan remoto incompleto (teto de páginas): comparar contra TODOS os locais marcaria
    // como missing-remote tudo que ficou além do teto — drift falso em massa. Restringe o
    // lado local aos IDs efetivamente escaneados; scan esgotado compara o conjunto inteiro.
    const localRows = await fetchLocalLeads(
      organizationId,
      entityType,
      remote.pagesExhausted ? undefined : remote.records.map((r) => r.bitrixRecordId),
    );
    const localRecords = toLocalCanonicalRecords(
      localRows,
      entityType,
      validStageIds,
      stageNameToId,
    );

    const report = detectBitrixLocalDrift({
      organizationId,
      entityType,
      remoteRecords: remote.records,
      localRecords,
      pagesExhausted: remote.pagesExhausted,
    });

    const driftNote = buildDriftSummaryMessage(report);
    const paginationNote = remote.pagesExhausted
      ? null
      : `Teto de páginas escaneadas atingido (${remote.pagesScanned}) — scan pode estar incompleto.`;
    const errorMessage = [driftNote, paginationNote].filter(Boolean).join(' ') || null;

    await prisma.bitrixSyncLog.create({
      data: {
        organizationId,
        connectionId: connection.id,
        direction: 'inbound',
        entityType,
        status: 'success',
        errorMessage,
        correlationId,
      },
    });

    if (report.driftedCount > 0) {
      logger.warn(
        {
          correlationId,
          organizationId,
          connectionId: connection.id,
          entityType,
          driftedCount: report.driftedCount,
          totalRemote: report.totalRemote,
          totalLocal: report.totalLocal,
        },
        '[bitrix] Scan de drift concluído com divergências',
      );
    }
    return { drifted: report.driftedCount, failed: false };
  } catch (err: any) {
    bitrixSyncFailuresTotal.inc({ tenant: organizationId, entity: entityType });
    const errorMessage = err instanceof Error ? err.message : String(err);
    await prisma.bitrixSyncLog
      .create({
        data: {
          organizationId,
          connectionId: connection.id,
          direction: 'inbound',
          entityType,
          status: 'failed',
          errorMessage: `Falha no scan de drift: ${errorMessage}`,
          correlationId,
        },
      })
      .catch((logErr) =>
        logger.error(
          { err: logErr, organizationId, connectionId: connection.id, entityType },
          '[bitrix] Falha ao gravar BitrixSyncLog do scan de drift',
        ),
      );
    logger.error(
      { err, correlationId, organizationId, connectionId: connection.id, entityType },
      '[bitrix] Falha no scan de drift — seguindo com as demais entidades/conexões',
    );
    return { drifted: 0, failed: true };
  }
}

/**
 * Roda o scan de drift para TODAS as organizações com conexão Bitrix — chamado pelo worker
 * periódico `bitrixDriftScan.worker.ts`. Uma entidade/conexão com erro não derruba as demais
 * (mesmo padrão de runBitrixSyncTick). Retorna contadores para observabilidade/testes.
 */
// Guarda de sobreposição (mesmo padrão do tick de regras): scan é longo (páginas por
// conexão/entidade); disparo manual durante o agendado duplicava chamadas ao portal e
// linhas de BitrixSyncLog. Rodada concorrente é pulada.
let driftScanRunning = false;

export async function runBitrixDriftScan(): Promise<{
  organizationsProcessed: number;
  connectionsScanned: number;
  entityScans: number;
  scansFailed: number;
  driftedRecords: number;
}> {
  if (driftScanRunning) {
    logger.warn('[bitrix] Scan de drift já em execução — rodada concorrente pulada');
    return {
      organizationsProcessed: 0,
      connectionsScanned: 0,
      entityScans: 0,
      scansFailed: 0,
      driftedRecords: 0,
    };
  }
  driftScanRunning = true;
  try {
    return await runBitrixDriftScanInternal();
  } finally {
    driftScanRunning = false;
  }
}

async function runBitrixDriftScanInternal(): Promise<{
  organizationsProcessed: number;
  connectionsScanned: number;
  entityScans: number;
  scansFailed: number;
  driftedRecords: number;
}> {
  const correlationId = randomUUID();
  // Mesma disciplina de runBitrixSyncTick: bypass só para listar organizações (Organization está
  // na allowlist); todo o resto roda dentro do contexto do tenant real.
  const organizations = await requestContext.run({ bypassRls: true }, async () => {
    return await prisma.organization.findMany({ select: { id: true } });
  });

  let organizationsProcessed = 0;
  let connectionsScanned = 0;
  let entityScans = 0;
  let scansFailed = 0;
  let driftedRecords = 0;

  for (const { id: organizationId } of organizations) {
    try {
      await requestContext.run({ tenantId: organizationId }, async () => {
        const connections = (await prisma.bitrixConnection.findMany({
          where: { organizationId },
          select: { id: true, webhookUrl: true },
        })) as BitrixConnectionRef[];
        if (connections.length === 0) return;
        organizationsProcessed++;

        for (const connection of connections) {
          connectionsScanned++;
          for (const entityType of ['lead', 'deal'] as const) {
            entityScans++;
            const result = await scanEntityForConnection(
              organizationId,
              connection,
              entityType,
              correlationId,
            );
            driftedRecords += result.drifted;
            if (result.failed) scansFailed++;
          }
        }
      });
    } catch (err: any) {
      scansFailed++;
      bitrixSyncFailuresTotal.inc({ tenant: organizationId, entity: 'scan' });
      logger.error(
        { err, correlationId, organizationId },
        '[bitrix] Falha ao processar organização no scan de drift — seguindo com as demais',
      );
    }
  }

  logger.info(
    {
      correlationId,
      organizationsProcessed,
      connectionsScanned,
      entityScans,
      scansFailed,
      driftedRecords,
    },
    '[bitrix] Scan de drift Bitrix ↔ banco local concluído',
  );

  return { organizationsProcessed, connectionsScanned, entityScans, scansFailed, driftedRecords };
}
