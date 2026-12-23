import type { PlaybookKey } from '../../../config/playbooks.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import type {
  AssistantHistoryMessage,
  AssistantHistoryRepository,
} from '../domain/AssistantHistory.js';

export class PrismaAssistantHistoryRepository implements AssistantHistoryRepository {
  async listRecent(
    organizationId: string,
    userId: string,
    brand: PlaybookKey,
    limit: number = 50,
  ): Promise<AssistantHistoryMessage[]> {
    const rows = await prisma.assistantMessage.findMany({
      where: { organizationId, userId, brand },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: {
        id: true,
        role: true,
        content: true,
        brand: true,
        createdAt: true,
      },
    });

    return rows.map((r) => ({
      id: r.id,
      role: r.role as 'user' | 'assistant',
      content: r.content,
      brand: r.brand as PlaybookKey,
      createdAt: r.createdAt,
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
      // biome-ignore lint/plugin/no-prisma-tx-escape: uso legado congelado no baseline (parecer 15 #40 L1); migrar para runInTransaction
      const rows = await prisma.$transaction([
        prisma.assistantMessage.create({
          data: {
            id: ids?.[0],
            organizationId,
            userId,
            brand,
            role: 'user',
            content: userText,
          },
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
      logger.error(
        {
          organizationId,
          userId,
          brand,
          err,
        },
        'Failed to persist assistant history turn',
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
