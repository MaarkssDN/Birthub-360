import { prisma } from '../../../lib/prisma.js';
import type { CadenceRunListFilter, CadenceRunRepository } from '../application/cadenceService.js';
import type {
  CadenceChannel,
  CadenceRunState,
  CadenceRunStatus,
  CadenceSkipReason,
  CadenceStopReason,
  CadenceTouchAttempt,
  CadenceTouchResult,
} from '../domain/cadence.js';
import { normalizeOptOutChannel, normalizeOptOutIdentifier } from '../domain/optOut.js';

/**
 * Adaptador Prisma real de `CadenceRunRepository` (tabelas `CadenceRun`/`CadenceTouchAttempt`, ver
 * `prisma/schema.prisma` §"Cadência multicanal" e migration da Onda 9/PR #132). Mesmo padrão de
 * `PrismaOptOutRepository.ts`: enum Postgres PascalCase mapeado para o domínio lowercase/kebab
 * aqui, nunca propagado cru pro resto do código.
 *
 * Antes deste arquivo, a única implementação real da porta era `InMemoryCadenceRunRepository`
 * (só para teste) — sem isto, nem o scheduler de cadência nem `GET /api/cadence/runs`
 * (`cadence.routes.ts`) tinham como ler/gravar um run de verdade.
 *
 * `save()` é upsert: cria o `CadenceRun` na primeira chamada (`startCadenceRun`) e atualiza nas
 * seguintes. `CadenceRunState.attempts` é sempre o histórico completo do run (o domínio só
 * acrescenta, nunca remove/reordena — ver `recordTouchAttempt` em `domain/cadence.ts`), então
 * gravar de novo o array inteiro a cada `save()` gravaria duplicata; em vez disso, contamos quantas
 * tentativas já existem no banco para este run e persistimos só a cauda nova. A leitura + upsert +
 * inserção da cauda roda numa única transação para não deixar o `CadenceRun` e seu
 * `CadenceTouchAttempt` mais recente inconsistentes entre si sob concorrência.
 */

const STATUS_TO_DB: Record<
  CadenceRunStatus,
  'Active' | 'Paused' | 'Stopped' | 'Completed' | 'Failed'
> = {
  active: 'Active',
  paused: 'Paused',
  stopped: 'Stopped',
  completed: 'Completed',
  failed: 'Failed',
};

const STATUS_FROM_DB: Record<
  'Active' | 'Paused' | 'Stopped' | 'Completed' | 'Failed',
  CadenceRunStatus
> = {
  Active: 'active',
  Paused: 'paused',
  Stopped: 'stopped',
  Completed: 'completed',
  Failed: 'failed',
};

const STOP_REASON_TO_DB: Record<
  CadenceStopReason,
  'OptOut' | 'LeadReply' | 'Completed' | 'ManualStop' | 'PolicyGuardrail'
> = {
  'opt-out': 'OptOut',
  'lead-reply': 'LeadReply',
  completed: 'Completed',
  'manual-stop': 'ManualStop',
  'policy-guardrail': 'PolicyGuardrail',
};

const STOP_REASON_FROM_DB: Record<
  'OptOut' | 'LeadReply' | 'Completed' | 'ManualStop' | 'PolicyGuardrail',
  CadenceStopReason
> = {
  OptOut: 'opt-out',
  LeadReply: 'lead-reply',
  Completed: 'completed',
  ManualStop: 'manual-stop',
  PolicyGuardrail: 'policy-guardrail',
};

const CHANNEL_TO_DB: Record<CadenceChannel, 'Email' | 'WhatsApp' | 'Voice'> = {
  email: 'Email',
  whatsapp: 'WhatsApp',
  voice: 'Voice',
};

const CHANNEL_FROM_DB: Record<'Email' | 'WhatsApp' | 'Voice', CadenceChannel> = {
  Email: 'email',
  WhatsApp: 'whatsapp',
  Voice: 'voice',
};

const TOUCH_RESULT_TO_DB: Record<CadenceTouchResult, 'Sent' | 'Failed' | 'Skipped' | 'Pending'> = {
  sent: 'Sent',
  failed: 'Failed',
  skipped: 'Skipped',
  pending: 'Pending',
};

const TOUCH_RESULT_FROM_DB: Record<'Sent' | 'Failed' | 'Skipped' | 'Pending', CadenceTouchResult> =
  {
    Sent: 'sent',
    Failed: 'failed',
    Skipped: 'skipped',
    Pending: 'pending',
  };

/**
 * FIX-CADENCIAS-56 — artefato de cópia (fullwidth/zero-width) na fronteira do
 * adaptador real: o InMemory já casava tenant/status em variante
 * (FIX-CADENCIAS-47), mas aqui ids e enums iam crus — run gravado em
 * variante não era achado pela forma limpa (worker/rotas), filtro de status
 * em variante virava `undefined` no `in` e status/canal/resultado em
 * variante iam `undefined` pro Prisma. Id/enum máquina casam a forma limpa
 * dos dois lados; só-invisível é ausente (não consulta nem grava tenant
 * fantasma) e enum desconhecido na escrita falha explícito, sem gravar
 * nada. R626-2 intacto: o opt-out segue decidido antes do dispatch, sobre
 * os ids limpos devolvidos daqui.
 */
function cleanMachineKey(value: string | null | undefined): string | null {
  return normalizeOptOutIdentifier(value)?.toLowerCase().replace(/[-_]/g, '') ?? null;
}

const STATUS_FROM_CLEAN: Record<string, CadenceRunStatus> = {
  active: 'active',
  paused: 'paused',
  stopped: 'stopped',
  completed: 'completed',
  failed: 'failed',
};

const STOP_REASON_FROM_CLEAN: Record<string, CadenceStopReason> = {
  optout: 'opt-out',
  leadreply: 'lead-reply',
  completed: 'completed',
  manualstop: 'manual-stop',
  policyguardrail: 'policy-guardrail',
};

const TOUCH_RESULT_FROM_CLEAN: Record<string, CadenceTouchResult> = {
  sent: 'sent',
  failed: 'failed',
  skipped: 'skipped',
  pending: 'pending',
};

function cleanStatus(value: string | null | undefined): CadenceRunStatus | null {
  const key = cleanMachineKey(value);
  return key ? (STATUS_FROM_CLEAN[key] ?? null) : null;
}

function cleanStopReason(value: string | null | undefined): CadenceStopReason | null {
  const key = cleanMachineKey(value);
  return key ? (STOP_REASON_FROM_CLEAN[key] ?? null) : null;
}

function cleanTouchResult(value: string | null | undefined): CadenceTouchResult | null {
  const key = cleanMachineKey(value);
  return key ? (TOUCH_RESULT_FROM_CLEAN[key] ?? null) : null;
}

function requiredId(field: string, value: string | null | undefined): string {
  const cleaned = normalizeOptOutIdentifier(value);
  if (!cleaned) throw new Error(`CadenceRun inválido: ${field} ausente ou só-invisível.`);
  return cleaned;
}

type CadenceTouchAttemptRow = {
  touchOrder: number;
  attemptNumber: number;
  channel: 'Email' | 'WhatsApp' | 'Voice';
  attemptedAt: Date;
  result: 'Sent' | 'Failed' | 'Skipped' | 'Pending';
  skipReason: string | null;
  error: string | null;
  providerMessageId: string | null;
};

type CadenceRunRow = {
  id: string;
  organizationId: string;
  leadId: string;
  sequenceId: string;
  status: 'Active' | 'Paused' | 'Stopped' | 'Completed' | 'Failed';
  currentTouchOrder: number;
  stopReason: 'OptOut' | 'LeadReply' | 'Completed' | 'ManualStop' | 'PolicyGuardrail' | null;
  startedAt: Date;
  lastTouchAt: Date | null;
  pausedAt: Date | null;
  stoppedAt: Date | null;
  createdBy: string | null;
  touchAttempts: CadenceTouchAttemptRow[];
};

function toDomainAttempt(row: CadenceTouchAttemptRow): CadenceTouchAttempt {
  return {
    touchOrder: row.touchOrder,
    attemptNumber: row.attemptNumber,
    channel:
      normalizeOptOutChannel(row.channel) ??
      CHANNEL_FROM_DB[row.channel] ??
      (normalizeOptOutIdentifier(row.channel)?.toLowerCase() as CadenceChannel),
    attemptedAt: row.attemptedAt,
    // Resultado desconhecido nunca vira sucesso: fail-closed como `failed`.
    result: cleanTouchResult(row.result) ?? TOUCH_RESULT_FROM_DB[row.result] ?? 'failed',
    skipReason:
      (normalizeOptOutIdentifier(row.skipReason)?.toLowerCase() as CadenceSkipReason | undefined) ??
      undefined,
    error: normalizeOptOutIdentifier(row.error) ? row.error : null,
    providerMessageId: normalizeOptOutIdentifier(row.providerMessageId),
  };
}

function toDomain(row: CadenceRunRow): CadenceRunState {
  return {
    id: normalizeOptOutIdentifier(row.id) ?? row.id,
    organizationId: normalizeOptOutIdentifier(row.organizationId) ?? row.organizationId,
    leadId: normalizeOptOutIdentifier(row.leadId) ?? row.leadId,
    sequenceId: normalizeOptOutIdentifier(row.sequenceId) ?? row.sequenceId,
    // Status desconhecido nunca avança: fail-closed como `failed`.
    status: cleanStatus(row.status) ?? STATUS_FROM_DB[row.status] ?? 'failed',
    currentTouchOrder: row.currentTouchOrder,
    stopReason: row.stopReason
      ? (cleanStopReason(row.stopReason) ?? STOP_REASON_FROM_DB[row.stopReason] ?? null)
      : null,
    startedAt: row.startedAt,
    lastTouchAt: row.lastTouchAt,
    pausedAt: row.pausedAt,
    stoppedAt: row.stoppedAt,
    createdBy: normalizeOptOutIdentifier(row.createdBy),
    attempts: row.touchAttempts.map(toDomainAttempt),
  };
}

/** Ordem estável de leitura das tentativas — cronológica, com o `id` (cuid, criado em sequência) como desempate para `attemptedAt` colidindo no mesmo instante. */
const TOUCH_ATTEMPTS_ORDER = [{ attemptedAt: 'asc' as const }, { id: 'asc' as const }];

export class PrismaCadenceRunRepository implements CadenceRunRepository {
  async save(run: CadenceRunState): Promise<void> {
    // Validação/normalização antes da transação: id só-invisível ou enum
    // desconhecido falha explícito sem gravar nada (nunca `undefined` pro Prisma).
    const id = requiredId('id', run.id);
    const organizationId = requiredId('organizationId', run.organizationId);
    const leadId = requiredId('leadId', run.leadId);
    const sequenceId = requiredId('sequenceId', run.sequenceId);
    const status = cleanStatus(run.status);
    if (!status) throw new Error(`CadenceRun inválido: status desconhecido "${run.status}".`);
    const stopReason = run.stopReason ? cleanStopReason(run.stopReason) : null;
    if (run.stopReason && !stopReason) {
      throw new Error(`CadenceRun inválido: stopReason desconhecido "${run.stopReason}".`);
    }
    const attempts = run.attempts.map((attempt) => {
      const channel = normalizeOptOutChannel(attempt.channel);
      if (!channel) {
        throw new Error(`CadenceRun inválido: channel desconhecido "${attempt.channel}".`);
      }
      const result = cleanTouchResult(attempt.result);
      if (!result) {
        throw new Error(`CadenceRun inválido: result desconhecido "${attempt.result}".`);
      }
      return {
        touchOrder: attempt.touchOrder,
        attemptNumber: attempt.attemptNumber,
        channel: CHANNEL_TO_DB[channel],
        attemptedAt: attempt.attemptedAt,
        result: TOUCH_RESULT_TO_DB[result],
        skipReason: normalizeOptOutIdentifier(attempt.skipReason)?.toLowerCase() ?? null,
        error: normalizeOptOutIdentifier(attempt.error) ? (attempt.error ?? null) : null,
        providerMessageId: normalizeOptOutIdentifier(attempt.providerMessageId),
      };
    });

    // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
    await prisma.$transaction(async (tx) => {
      const alreadyPersisted = await tx.cadenceTouchAttempt.count({
        where: { cadenceRunId: id },
      });
      const newAttempts = attempts.slice(alreadyPersisted);

      await tx.cadenceRun.upsert({
        where: { id },
        create: {
          id,
          organizationId,
          leadId,
          sequenceId,
          status: STATUS_TO_DB[status],
          currentTouchOrder: run.currentTouchOrder,
          stopReason: stopReason ? STOP_REASON_TO_DB[stopReason] : null,
          startedAt: run.startedAt,
          lastTouchAt: run.lastTouchAt,
          pausedAt: run.pausedAt,
          stoppedAt: run.stoppedAt,
          createdBy: normalizeOptOutIdentifier(run.createdBy),
        },
        update: {
          status: STATUS_TO_DB[status],
          currentTouchOrder: run.currentTouchOrder,
          stopReason: stopReason ? STOP_REASON_TO_DB[stopReason] : null,
          lastTouchAt: run.lastTouchAt,
          pausedAt: run.pausedAt,
          stoppedAt: run.stoppedAt,
        },
      });

      if (newAttempts.length > 0) {
        await tx.cadenceTouchAttempt.createMany({
          data: newAttempts.map((attempt) => ({
            organizationId,
            cadenceRunId: id,
            ...attempt,
          })),
        });
      }
    });
  }

  async findById(organizationId: string, id: string): Promise<CadenceRunState | null> {
    const cleanOrganizationId = normalizeOptOutIdentifier(organizationId);
    const cleanId = normalizeOptOutIdentifier(id);
    if (!cleanOrganizationId || !cleanId) return null;
    const row = await prisma.cadenceRun.findFirst({
      where: { id: cleanId, organizationId: cleanOrganizationId },
      include: { touchAttempts: { orderBy: TOUCH_ATTEMPTS_ORDER } },
    });
    return row ? toDomain(row) : null;
  }

  async listByOrganization(
    organizationId: string,
    filter?: CadenceRunListFilter,
  ): Promise<CadenceRunState[]> {
    const cleanOrganizationId = normalizeOptOutIdentifier(organizationId);
    if (!cleanOrganizationId) return [];
    const statusFilter = filter?.status?.length
      ? [
          ...new Set(
            filter.status
              .map((s) => cleanStatus(s))
              .filter((s): s is CadenceRunStatus => s !== null)
              .map((s) => STATUS_TO_DB[s]),
          ),
        ]
      : null;
    // Filtro só com status desconhecido/só-invisível não vira "sem filtro"
    // (listaria tudo como se o filtro tivesse sido aplicado).
    if (statusFilter && statusFilter.length === 0) return [];
    const rows = await prisma.cadenceRun.findMany({
      where: {
        organizationId: cleanOrganizationId,
        ...(statusFilter ? { status: { in: statusFilter } } : {}),
      },
      include: { touchAttempts: { orderBy: TOUCH_ATTEMPTS_ORDER } },
      orderBy: { startedAt: 'desc' },
      take: 200,
    });
    return rows.map(toDomain);
  }
}

/** Instância única, sem estado próprio além da conexão Prisma já compartilhada pelo app. */
export const prismaCadenceRunRepository = new PrismaCadenceRunRepository();
