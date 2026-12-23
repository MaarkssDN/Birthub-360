import type { PlaybookKey } from '../../../config/playbooks.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import type {
  AssistantHistoryMessage,
  AssistantHistoryRepository,
} from '../domain/AssistantHistory.js';

const HISTORY_LIMIT = 20;

export class PrismaAssistantHistoryRepository implements AssistantHistoryRepository {
  async listRecent(
    organizationId: string,
    userId: string,
    brand: PlaybookKey,
    limit: number = HISTORY_LIMIT,
  ): Promise<AssistantHistoryMessage[]> {
    const rows = await prisma.assistantMessage.findMany({
      where: { organizationId, userId, brand },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.reverse().map((row: any) => ({
      id: row.id,
      role: row.role as 'user' | 'assistant',
      content: row.content,
      brand: row.brand as PlaybookKey,
      createdAt: row.createdAt,
    }));
  }

  async appendTurn(
    organizationId: string,
    userId: string,
    brand: PlaybookKey,
    userText: string,
    assistantText: string,
    ids?: [string, string],
  ): Promise<string[]> {
    try {
      // biome-ignore lint/plugin/no-prisma-tx-escape: mesmo padrão do repositório gêmeo; ids necessários para compensação tardia
      const rows = await prisma.$transaction([
        prisma.assistantMessage.create({
          data: { id: ids?.[0], organizationId, userId, brand, role: 'user', content: userText },
          select: { id: true },
        }),
        prisma.assistantMessage.create({
          data: {
            id: ids?.[1],
            organizationId,
            userId,
            brand,
            role: 'assistant',
            content: assistantText,
          },
          select: { id: true },
        }),
      ]);
      return rows.map((row) => row.id);
    } catch (err: any) {
      logger.warn(
        { err, organizationId, userId, brand },
        'Falha ao persistir turno do Chatbook (a resposta já foi entregue ao usuário).',
      );
      return [];
    }
  }

  async deleteTurn(organizationId: string, userId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await prisma.assistantMessage.deleteMany({
      where: { id: { in: ids }, organizationId, userId },
    });
  }
}

export const prismaAssistantHistoryRepository = new PrismaAssistantHistoryRepository();
