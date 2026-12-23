export interface HeartbeatClientSocket {
  id: string;
  isAlive: boolean;
  ping(payload?: string): void;
  terminate(): void;
}

export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;
export const MAX_HEARTBEAT_CLIENTS = 5000;

export class RealtimeWebSocketHeartbeatManager {
  private readonly clients = new Map<string, HeartbeatClientSocket>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly intervalMs: number;

  constructor(options?: { intervalMs?: number }) {
    const requested = options?.intervalMs;
    // Intervalo inválido (0/negativo/NaN) viraria busy-loop de sweep.
    this.intervalMs =
      typeof requested === 'number' && Number.isFinite(requested) && requested >= 1000
        ? requested
        : DEFAULT_HEARTBEAT_INTERVAL_MS;
  }

  registerClient(client: HeartbeatClientSocket): void {
    if (!client.id?.trim()) return;
    if (!this.clients.has(client.id) && this.clients.size >= MAX_HEARTBEAT_CLIENTS) {
      try {
        client.terminate();
      } catch {
        // já morto
      }
      return;
    }
    const previous = this.clients.get(client.id);
    if (previous && previous !== client) {
      // Reconexão com o mesmo id: encerra o socket antigo em vez de vazá-lo aberto.
      try {
        previous.terminate();
      } catch {
        // socket antigo já morto
      }
    }
    client.isAlive = true;
    this.clients.set(client.id, client);
  }

  recordPong(clientId: string): void {
    const client = this.clients.get(clientId);
    if (client) {
      client.isAlive = true;
    }
  }

  unregisterClient(clientId: string, client?: HeartbeatClientSocket): void {
    // Close atrasado do socket antigo não pode remover a reconexão nova.
    if (client && this.clients.get(clientId) !== client) return;
    this.clients.delete(clientId);
  }

  /**
   * Executa um ciclo de verificação de heartbeat:
   * - Clientes marcados com `isAlive === false` (não responderam ao ping anterior) são encerrados
   *   via `terminate()` e removidos da lista ativa;
   * - Clientes vivos têm `isAlive` marcado como `false` e recebem um novo `ping()`.
   */
  runHeartbeatSweep(): { pingedCount: number; terminatedClientIds: string[] } {
    const terminatedClientIds: string[] = [];
    let pingedCount = 0;

    for (const [id, client] of this.clients.entries()) {
      if (!client.isAlive) {
        try {
          client.terminate();
        } catch {
          // terminate falhou: remove mesmo assim, não trava o sweep dos demais
        }
        this.clients.delete(id);
        terminatedClientIds.push(id);
        continue;
      }
      client.isAlive = false;
      try {
        client.ping('hb');
        pingedCount += 1;
      } catch {
        this.clients.delete(id);
        terminatedClientIds.push(id);
      }
    }

    return { pingedCount, terminatedClientIds };
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.runHeartbeatSweep();
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getActiveClientCount(): number {
    return this.clients.size;
  }
}
