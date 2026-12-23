/**
 * Outbox Dispatcher Service (Passo 21 / Agente 16)
 *
 * ATENÇÃO: stub sem entrega real — `dispatch` só loga e retorna `true` sempre,
 * sem backoff nem dead-letter. Sem callers (verificado 16/12/2026). Não usar
 * como evidência de que eventos do outbox são entregues.
 */

import { logger } from '../logger.js';

export interface OutboxMessage {
  id: string;
  eventType: string;
  organizationId: string;
  payload: Record<string, unknown>;
  attempts: number;
  createdAt: string;
}

export class OutboxDispatcherService {
  public async dispatch(message: OutboxMessage): Promise<boolean> {
    logger.info(
      { messageId: message.id, eventType: message.eventType },
      'Despachando evento do outbox',
    );
    return true;
  }
}

export const outboxDispatcher = new OutboxDispatcherService();
