import { prisma } from '../../../../lib/prisma.js';
import { AppError } from '../../../../shared/middlewares/errorHandler.js';

/**
 * Resolução FAIL-CLOSED de conexão Bitrix24 — PEND-170 / D-ONDA027-03.
 *
 * Mesmo risco multi-portal corrigido no writeback do Copiloto IA (ONDA-027/PEND-137,
 * `infra/BitrixLeadWritebackAdapter.ts`): `findFirst({ orderBy: createdAt asc })` ou
 * "primeira da lista" escolhiam o portal mais antigo da organização em silêncio — numa org
 * com mais de um portal Bitrix, syncs, comentários, atividades e tasks iam para o portal
 * errado. Aqui a conexão de destino precisa ser INEQUÍVOCA:
 *
 *  1. `connectionId` explícito → deve pertencer à organização; se não existir/pertencer a
 *     outro tenant, erro — nunca cai para outra conexão.
 *  2. Evidência de sync (`BitrixSyncLog.leadId`): o histórico registra qual `connectionId`
 *     já tocou cada lead (import, export, webhook). Exatamente UMA conexão distinta → é ela.
 *     Mais de uma → ambíguo, erro.
 *  3. Sem evidência: só prossegue quando a organização tem EXATAMENTE UMA `BitrixConnection`
 *     (associação inequívoca por eliminação). Zero → erro "não configurada"; múltiplas →
 *     erro explícito. O fallback silencioso para "o portal mais antigo" foi eliminado.
 */
export interface ResolvedBitrixConnection {
  id: string;
  webhookUrl: string;
  label: string;
}

const CONNECTION_SELECT = { id: true, webhookUrl: true, label: true } as const;

/**
 * Resolve a ÚNICA conexão Bitrix da organização, ou falha explicitamente. Use quando a
 * operação não é escopada a um registro (ex.: exportação em lote).
 */
export async function resolveUnambiguousBitrixConnection(
  organizationId: string,
): Promise<ResolvedBitrixConnection> {
  const connections = await prisma.bitrixConnection.findMany({
    where: { organizationId },
    select: CONNECTION_SELECT,
    orderBy: { createdAt: 'asc' },
    take: 2, // só precisamos saber se é 0, 1 ou "mais de uma" — nunca "pegar o primeiro"
  });
  if (connections.length === 0) {
    throw new AppError('Bitrix24 não está conectado para esta organização.', 400);
  }
  if (connections.length > 1) {
    throw new AppError(
      'Esta organização tem mais de uma conexão Bitrix24 — a operação foi recusada para não atingir o portal errado. Selecione a conexão explicitamente.',
      409,
    );
  }
  return connections[0];
}

/**
 * Resolve a conexão Bitrix de destino para operações escopadas a um lead local, na ordem:
 * `connectionId` explícito → evidência de `BitrixSyncLog` → conexão única da organização.
 * Lança `AppError` quando a associação é ambígua ou a conexão não existe — o chamador decide
 * se propaga (rotas/fila) ou trata como efeito secundário não-bloqueante.
 */
export async function resolveBitrixConnectionForLead(
  organizationId: string,
  leadId: string,
  opts: { connectionId?: string } = {},
): Promise<ResolvedBitrixConnection> {
  // 1) Conexão explícita — validada contra o tenant, sem fallback.
  if (opts.connectionId) {
    const connection = await prisma.bitrixConnection.findFirst({
      where: { id: opts.connectionId, organizationId },
      select: CONNECTION_SELECT,
    });
    if (!connection) {
      throw new AppError(
        'A conexão Bitrix24 informada não existe ou não pertence a esta organização.',
        409,
      );
    }
    return connection;
  }

  // 2) Evidência de sync por lead — qualquer direção conta: o registro vive no portal que
  // já o importou/exportou/webhookou, independente de quem falou primeiro. Só log de
  // SUCESSO (ou 'skipped' de webhook, que prova que o registro existe naquele portal) é
  // evidência: um log 'failed' é só uma TENTATIVA — contá-lo travaria o lead no portal
  // onde a tentativa falhou, ou geraria ambiguidade falsa com o portal certo depois.
  const logs = await prisma.bitrixSyncLog.findMany({
    where: {
      organizationId,
      leadId,
      connectionId: { not: null },
      status: { in: ['success', 'skipped'] },
    },
    select: { connectionId: true },
    distinct: ['connectionId'],
    take: 2, // só precisamos distinguir 0, 1 ou "mais de uma"
  });
  const evidenceConnectionIds = [
    ...new Set(logs.map((l) => l.connectionId).filter((id): id is string => id !== null)),
  ];
  if (evidenceConnectionIds.length > 1) {
    throw new AppError(
      'Este lead tem histórico de sincronização em mais de uma conexão Bitrix24 — operação recusada por ambiguidade.',
      409,
    );
  }
  if (evidenceConnectionIds.length === 1) {
    const connection = await prisma.bitrixConnection.findFirst({
      where: { id: evidenceConnectionIds[0], organizationId },
      select: CONNECTION_SELECT,
    });
    if (!connection) {
      throw new AppError(
        'A conexão Bitrix24 registrada no histórico de sync deste lead não existe mais.',
        409,
      );
    }
    return connection;
  }

  // 3) Sem evidência — só a conexão única da organização é inequívoca.
  return resolveUnambiguousBitrixConnection(organizationId);
}
