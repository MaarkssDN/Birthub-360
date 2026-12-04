import { logger } from '../../../../lib/logger.js';
import { prisma } from '../../../../lib/prisma.js';

// ── TTL do estado 'syncing' outbound (Lead.bitrixSyncStatus) — NX-E08 ──────────────────────────
//
// `claimOutboundSync` (outboundSync.ts) marca `bitrixSyncStatus='syncing'` antes de chamar o
// Bitrix e só sai desse estado nos caminhos de sucesso ('synced') ou erro ('failed') do MESMO
// `syncLeadToBitrix`. Se o processo morrer no meio (crash, deploy, OOM, timeout de infra), a
// linha fica 'syncing' para sempre — estado zumbi: toda nova exportação daquele lead bate no
// claim e recebe 409 "já está sendo sincronizado", sem nenhum caminho de recuperação.
//
// Este módulo dá o TTL sem exigir coluna nova no schema ( Lead não tem "syncStartedAt"; a
// migração pertence a outro agente/dono de schema): `Lead.updatedAt` é bumpado pelo próprio
// claim (Prisma `@updatedAt`), então "'syncing' + updatedAt mais velho que o TTL" é a melhor
// aproximação disponível de "claim abandonado". É conservador por construção: qualquer update
// posterior no Lead (edição manual, outra sincronização) reinicia a janela — o pior caso é um
// zumbi demorar mais para expirar, nunca um sync legítimo em andamento ser marcado como falho.
//
// Recuperação em dois pontos, ambos idempotentes:
// 1. No claim (outboundSync.ts): um 'syncing' expirado pode ser reivindicado de novo — o usuário
//    que tenta reenviar depois do TTL não fica mais preso no 409 eterno.
// 2. Nesta varredura, chamada a cada tick do bitrix-sync (syncRules.ts): 'syncing' expirado vira
//    'failed' com motivo legível em bitrixSyncError, o que destrava a UI (LeadDetailDrawer já
//    mostra "Falha ao sincronizar") e torna o estado observável em vez de silencioso. O
//    `updateMany` é atômico e o `where` exige status='syncing', então rodar 2x não tem efeito
//    duplo — a segunda execução simplesmente não encontra mais linhas candidatas.

/** Mesma ordem de grandeza do stuck-timeout de extrações (15min) — chamadas Bitrix com retry
 *  (callBitrix) nunca devem passar disso em operação normal. */
export const BITRIX_SYNCING_TTL_MS = 15 * 60 * 1000;

/**
 * Marca como 'failed' (retryável — o claim aceita qualquer status ≠ 'syncing') os leads cujo
 * claim de outbound ficou 'syncing' além do TTL. Retorna quantos foram reconciliados.
 * Idempotente: a condição `bitrixSyncStatus='syncing'` sai do resultado após a primeira
 * execução bem-sucedida.
 */
export async function reconcileStuckBitrixSyncs(
  organizationId?: string,
  ttlMs = BITRIX_SYNCING_TTL_MS,
): Promise<{ reconciledCount: number }> {
  const cutoff = new Date(Date.now() - ttlMs);
  const { count } = await prisma.lead.updateMany({
    where: {
      bitrixSyncStatus: 'syncing',
      bitrixLeadId: null,
      updatedAt: { lte: cutoff },
      ...(organizationId ? { organizationId } : {}),
    },
    data: {
      bitrixSyncStatus: 'failed',
      bitrixSyncError:
        'Sincronização com o Bitrix24 interrompida (processo reiniciado ou timeout) — status expirado por TTL; é seguro reenviar.',
    },
  });

  if (count > 0) {
    logger.warn(
      { organizationId: organizationId ?? '*', reconciledCount: count, ttlMs },
      '[bitrix] Claims outbound "syncing" expirados pelo TTL marcados como failed (recuperação de estado zumbi)',
    );
  }

  return { reconciledCount: count };
}
