import { describe, expect, it, vi } from 'vitest';
import { RealtimeWebSocketHeartbeatManager } from './websocket.server.js';

function client(id: string) {
  return { id, isAlive: true, ping: vi.fn(), terminate: vi.fn() };
}

describe('RealtimeWebSocketHeartbeatManager', () => {
  it('reconexão com mesmo id encerra o socket antigo', () => {
    const mgr = new RealtimeWebSocketHeartbeatManager();
    const old = client('c1');
    const fresh = client('c1');
    mgr.registerClient(old);
    mgr.registerClient(fresh);
    expect(old.terminate).toHaveBeenCalledTimes(1);
    expect(mgr.getActiveClientCount()).toBe(1);
  });

  it('ping que lança não trava o sweep dos demais clientes', () => {
    const mgr = new RealtimeWebSocketHeartbeatManager();
    const broken = client('bad');
    broken.ping.mockImplementation(() => {
      throw new Error('socket morto');
    });
    const good = client('good');
    mgr.registerClient(broken);
    mgr.registerClient(good);
    const result = mgr.runHeartbeatSweep();
    expect(good.ping).toHaveBeenCalledTimes(1);
    expect(result.pingedCount).toBe(1);
    expect(result.terminatedClientIds).toEqual(['bad']);
  });
});

describe('RealtimeWebSocketHeartbeatManager — reconexão e limites', () => {
  it('close atrasado do socket antigo não remove a reconexão nova', () => {
    const mgr = new RealtimeWebSocketHeartbeatManager();
    const old = client('c1');
    const fresh = client('c1');
    mgr.registerClient(old);
    mgr.registerClient(fresh);
    mgr.unregisterClient('c1', old);
    expect(mgr.getActiveClientCount()).toBe(1);
    mgr.unregisterClient('c1', fresh);
    expect(mgr.getActiveClientCount()).toBe(0);
  });

  it('id vazio não registra e intervalo inválido não vira busy-loop', () => {
    const mgr = new RealtimeWebSocketHeartbeatManager({ intervalMs: 0 });
    mgr.registerClient(client('  '));
    expect(mgr.getActiveClientCount()).toBe(0);
    mgr.start();
    mgr.stop();
  });
});
