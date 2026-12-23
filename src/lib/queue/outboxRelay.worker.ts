/**
 * Outbox Relay Worker (Passo 21 / Agente 16)
 *
 * ATENÇÃO (verificado 16/12/2026, main 3177f9dc): código morto e NÃO funcional —
 * nenhum caller usa esta classe, `start()` não agenda polling algum e o dispatcher
 * apenas loga e retorna `true` (sem entrega, backoff ou dead-letter, apesar do
 * cabeçalho original). Não ligar produtor aqui esperando entrega de eventos;
 * outbox real exige tabela + relay + ack, decisão de produto/arquitetura pendente.
 */

import { logger } from '../logger.js';
import { type OutboxMessage, outboxDispatcher } from './outboxDispatcher.service.js';

export class OutboxRelayWorker {
  private isRunning = false;

  public async start(): Promise<void> {
    this.isRunning = true;
    logger.info('Outbox Relay Worker iniciado.');
  }

  public async stop(): Promise<void> {
    this.isRunning = false;
    logger.info('Outbox Relay Worker finalizado.');
  }

  public async processBatch(messages: OutboxMessage[]): Promise<number> {
    let processed = 0;
    for (const msg of messages) {
      const ok = await outboxDispatcher.dispatch(msg);
      if (ok) processed++;
    }
    return processed;
  }
}

export const outboxRelayWorker = new OutboxRelayWorker();
