import type { PlaybookKey } from '../../../config/playbooks.js';
import type {
  AssistantHistoryMessage,
  AssistantHistoryRepository,
} from '../domain/AssistantHistory.js';
import { prismaAssistantHistoryRepository } from '../infra/PrismaAssistantHistoryRepository.js';

export type { AssistantHistoryMessage, AssistantHistoryRepository };

export class AssistantHistoryService {
  constructor(
    private readonly repository: AssistantHistoryRepository = prismaAssistantHistoryRepository,
  ) {}

  async listAssistantHistory(
    organizationId: string,
    userId: string,
    brand: PlaybookKey,
  ): Promise<AssistantHistoryMessage[]> {
    return this.repository.listRecent(organizationId, userId, brand);
  }

  async appendAssistantTurn(
    organizationId: string,
    userId: string,
    brand: PlaybookKey,
    userText: string,
    assistantText: string,
    ids?: [string, string],
  ): Promise<string[]> {
    return this.repository.appendTurn(organizationId, userId, brand, userText, assistantText, ids);
  }

  async deleteAssistantTurn(organizationId: string, userId: string, ids: string[]): Promise<void> {
    return this.repository.deleteTurn(organizationId, userId, ids);
  }
}

export const assistantHistoryService = new AssistantHistoryService();

export function listAssistantHistory(
  organizationId: string,
  userId: string,
  brand: PlaybookKey,
): Promise<AssistantHistoryMessage[]> {
  return assistantHistoryService.listAssistantHistory(organizationId, userId, brand);
}

export function appendAssistantTurn(
  organizationId: string,
  userId: string,
  brand: PlaybookKey,
  userText: string,
  assistantText: string,
  ids?: [string, string],
): Promise<string[]> {
  return assistantHistoryService.appendAssistantTurn(
    organizationId,
    userId,
    brand,
    userText,
    assistantText,
    ids,
  );
}

export function deleteAssistantTurn(
  organizationId: string,
  userId: string,
  ids: string[],
): Promise<void> {
  return assistantHistoryService.deleteAssistantTurn(organizationId, userId, ids);
}
