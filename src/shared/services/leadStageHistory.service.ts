import { createHash } from 'node:crypto';
import { runInTransaction } from '../../lib/prisma.js';

/**
 * Ponto único de escrita de `LeadStageHistory` (ver comentário no schema). Chamado pelos pontos
 * do CRM que movem uma oportunidade de etapa (`PrismaCrm360Repository.ts`: `updateLeadStage`,
 * `convertLead`; `PrismaLeadRepository.ts`: `update`/`updateStatus`, ver CRM-011). Movido para
 * `src/shared/` (era `commercial-intelligence/infra/stageHistory.ts`) porque é consumido por
 * `crm`, `crm360` e `commercial-intelligence` — nenhuma feature é dona exclusiva do escritor,
 * então composição via import direto entre features violaria `no-cross-feature-imports`
 * (ver `.dependency-cruiser.cjs`).
 *
 * Fecha a entrada aberta anterior (se houver) e abre uma nova. Não lança em caso de erro de
 * histórico — nunca deve derrubar a operação real de mover o negócio (o histórico é uma camada de
 * observabilidade, não a fonte de verdade da etapa atual, que continua sendo `Lead.pipelineStageId`).
 *
 * FIX-PIPELINES-DEALS-2-20261215 (concorrência/tenant): fechar+abrir era duas escritas soltas —
 * duas transições simultâneas do mesmo lead podiam deixar DUAS entradas abertas
 * (`exitedAt: null`), quebrando Aging por Etapa/Sales Cycle, e um retry da mesma etapa
 * duplicava a entrada. Agora roda numa transação com advisory lock por (organização, lead),
 * confere que o lead pertence ao tenant antes de gravar histórico órfão e é idempotente
 * quando a entrada aberta já é a etapa de destino.
 */

/** Chave do advisory lock: bigint derivado de sha256 (mesmo padrão da cadeia de consentimento). */
export function leadStageHistoryLockKey(organizationId: string, leadId: string): string {
  return createHash('sha256')
    .update(`lead-stage-history:${organizationId}:${leadId}`)
    .digest()
    .readBigInt64BE(0)
    .toString();
}

export async function recordStageTransition(
  organizationId: string,
  leadId: string,
  stage: { id: string; name: string; probability: number; isWon: boolean; isLost: boolean } | null,
  pipelineId: string | null,
  now: Date = new Date(),
): Promise<void> {
  try {
    await runInTransaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${leadStageHistoryLockKey(organizationId, leadId)}::bigint)`;

        // Tenant: histórico só para lead da própria organização — id estrangeiro/inexistente
        // não gera entrada órfã (os callers já validam, isto é defesa em profundidade).
        const lead = await tx.lead.findFirst({
          where: { id: leadId, organizationId },
          select: { id: true },
        });
        if (!lead) return;

        const open = await tx.leadStageHistory.findFirst({
          where: { organizationId, leadId, exitedAt: null },
          orderBy: { enteredAt: 'desc' },
          select: { stageId: true, pipelineId: true },
        });
        // Idempotência: retry/replay da mesma transição não fecha e reabre a mesma etapa.
        if (stage && open?.stageId === stage.id && open.pipelineId === pipelineId) return;

        await tx.leadStageHistory.updateMany({
          where: { organizationId, leadId, exitedAt: null },
          data: { exitedAt: now },
        });

        if (stage) {
          await tx.leadStageHistory.create({
            data: {
              organizationId,
              leadId,
              pipelineId,
              stageId: stage.id,
              stageName: stage.name,
              probability: stage.probability,
              isWon: stage.isWon,
              isLost: stage.isLost,
              enteredAt: now,
            },
          });
        }
      },
      { organizationId },
    );
  } catch (error: any) {
    // Logger estruturado em vez de console — mesmo padrão do resto do backend
    // (ver src/lib/logger.ts). Falha aqui nunca deve propagar para o caller (moveRecord/
    // createDeal/convertLead) — o negócio já foi movido de verdade, só o registro histórico
    // (usado por Aging por Etapa/Sales Cycle) que ficaria incompleto.
    const { logger } = await import('../../lib/logger.js');
    logger.error({ err: error, leadId, organizationId }, 'Falha ao registrar LeadStageHistory');
  }
}
