import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';

// ── TTL do estado 'syncing' outbound (Lead.bitrixSyncStatus) — cartão 620 / PR #598 ──────────
//
// `claimOutboundSync` (outboundSync.ts) marca `bitrixSyncStatus='syncing'` antes de chamar o
// Bitrix e já aceita reclaim de um 'syncing' mais velho que o TTL (ONDA-021). O que faltava na
// main era a varredura periódica: sem ela, um claim zumbi (processo morto entre o claim e a
// gravação de 'synced'/'failed') só era recuperado se alguém tentasse reexportar o mesmo lead —
// até lá a UI mostrava "sincronizando" para sempre, sem erro observável.
//
// Sem coluna nova no schema: `Lead.updatedAt` é bumpado pelo próprio claim (Prisma
// `@updatedAt`), então "'syncing' + updatedAt mais velho que o TTL" aproxima "claim abandonado".
// Conservador por construção: qualquer update posterior reinicia a janela — o pior caso é um
// zumbi demorar mais para expirar, nunca um sync legítimo ser marcado como falho.
//
// A varredura roda a cada tick do bitrix-sync (syncRules.ts), por organização, mesmo sem regra
// ativa. Idempotente: o `updateMany` é atômico e o `where` exige status='syncing', então rodar
// 2x não tem efeito duplo.

/** Fonte única do TTL — outboundSync.ts reexporta como BITRIX_SYNCING_STALE_TTL_MS.
 *  15min: ordens de magnitude acima do timeout/retry de qualquer chamada Bitrix. */
export const BITRIX_SYNCING_TTL_MS = 15 * 60 * 1000;

/**
 * Marca como 'failed' (retryável — o claim aceita qualquer status ≠ 'syncing') os leads cujo
 * claim outbound ficou 'syncing' além do TTL. Retorna quantos foram reconciliados.
 */
export async function reconcileStuckBitrixSyncs(
  organizationId: string,
  ttlMs = BITRIX_SYNCING_TTL_MS,
  now: Date = new Date(),
): Promise<{ reconciledCount: number }> {
  const cutoff = new Date(now.getTime() - ttlMs);
  const { count } = await prisma.lead.updateMany({
    where: {
      organizationId,
      bitrixSyncStatus: 'syncing',
      bitrixLeadId: null,
      updatedAt: { lt: cutoff },
    },
    data: {
      bitrixSyncStatus: 'failed',
      bitrixSyncError:
        'Sincronização com o Bitrix24 interrompida (processo reiniciado ou timeout) — status expirado por TTL; é seguro reenviar.',
    },
  });

  if (count > 0) {
    logger.warn(
      { organizationId, reconciledCount: count, ttlMs },
      '[bitrix] Claims outbound "syncing" expirados pelo TTL marcados como failed (recuperação de estado zumbi)',
    );
  }

  return { reconciledCount: count };
}
