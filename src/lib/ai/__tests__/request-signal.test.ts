import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { createRequestAbortSignal, runWithinRequestBudget } from '../request-signal.js';

function fakeRes() {
  const emitter = new EventEmitter();
  return Object.assign(emitter, { writableEnded: false });
}

describe('createRequestAbortSignal', () => {
  it('aborta quando a response fecha antes do fim (desconexão do cliente)', () => {
    const res = fakeRes();
    const { signal, cleanup } = createRequestAbortSignal(res);
    expect(signal.aborted).toBe(false);
    res.emit('close');
    expect(signal.aborted).toBe(true);
    cleanup();
  });

  it('NÃO aborta no close normal após res.end() (writableEnded)', () => {
    const res = fakeRes();
    const { signal, cleanup } = createRequestAbortSignal(res);
    res.writableEnded = true;
    res.emit('close');
    expect(signal.aborted).toBe(false);
    cleanup();
  });

  it('cleanup remove o listener (close posterior não aborta)', () => {
    const res = fakeRes();
    const { signal, cleanup } = createRequestAbortSignal(res);
    cleanup();
    res.emit('close');
    expect(signal.aborted).toBe(false);
    expect(res.listenerCount('close')).toBe(0);
  });

  it('expõe orçamento absoluto da rota (deadlineMs limitado + deadlineAt) sem abortar por timer', () => {
    const res = fakeRes();
    const before = Date.now();
    const { signal, cleanup, deadlineMs, deadlineAt } = createRequestAbortSignal(res, {
      deadlineMs: 999_999_999,
    });
    expect(deadlineMs).toBe(300_000);
    expect(deadlineAt).toBeGreaterThanOrEqual(before + 300_000);
    expect(deadlineAt).toBeLessThanOrEqual(Date.now() + 300_000);
    expect(signal.aborted).toBe(false);
    cleanup();
  });
});

describe('runWithinRequestBudget (persistência pós-geração)', () => {
  it('abort já disparado não inicia a escrita', async () => {
    const controller = new AbortController();
    controller.abort();
    const op = vi.fn(async () => 'gravado');
    await expect(
      runWithinRequestBudget({ signal: controller.signal, deadlineAt: Date.now() + 60_000 }, op),
    ).rejects.toThrow();
    expect(op).not.toHaveBeenCalled();
  });

  it('deadline já estourado não inicia a escrita e rejeita 504', async () => {
    const op = vi.fn(async () => 'gravado');
    await expect(runWithinRequestBudget({ deadlineAt: Date.now() - 1 }, op)).rejects.toMatchObject({
      statusCode: 504,
    });
    expect(op).not.toHaveBeenCalled();
  });

  it('escrita travada além do restante rejeita 504 sem pendurar a rota', async () => {
    const op = vi.fn(() => new Promise<string>(() => {}));
    await expect(runWithinRequestBudget({ deadlineAt: Date.now() + 20 }, op)).rejects.toMatchObject(
      { statusCode: 504 },
    );
    expect(op).toHaveBeenCalledTimes(1);
  });

  it('abort durante a escrita rejeita como abort', async () => {
    const controller = new AbortController();
    const op = vi.fn(() => new Promise<string>(() => {}));
    const pending = runWithinRequestBudget(
      { signal: controller.signal, deadlineAt: Date.now() + 60_000 },
      op,
    );
    controller.abort();
    await expect(pending).rejects.toThrow();
  });

  it('escrita que conclui após o abort é compensada (sem órfão)', async () => {
    const controller = new AbortController();
    let resolveWrite!: (v: string) => void;
    const op = vi.fn(
      () =>
        new Promise<string>((r) => {
          resolveWrite = r;
        }),
    );
    const compensate = vi.fn(async (_result: string) => {});
    const pending = runWithinRequestBudget(
      { signal: controller.signal, deadlineAt: Date.now() + 60_000 },
      op,
      compensate,
    );
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(compensate).not.toHaveBeenCalled();
    resolveWrite('rep-orfao');
    await vi.waitFor(() => expect(compensate).toHaveBeenCalledWith('rep-orfao'));
  });

  it('escrita que conclui após o deadline é compensada e rejeita 504', async () => {
    let resolveWrite!: (v: string) => void;
    const op = vi.fn(
      () =>
        new Promise<string>((r) => {
          resolveWrite = r;
        }),
    );
    const compensate = vi.fn(async (_result: string) => {});
    await expect(
      runWithinRequestBudget({ deadlineAt: Date.now() + 20 }, op, compensate),
    ).rejects.toMatchObject({ statusCode: 504 });
    resolveWrite('rep-tardio');
    await vi.waitFor(() => expect(compensate).toHaveBeenCalledWith('rep-tardio'));
  });

  it('escrita dentro do orçamento NÃO é compensada; falha tardia não compensa', async () => {
    const compensate = vi.fn(async (_result: string) => {});
    await expect(
      runWithinRequestBudget({ deadlineAt: Date.now() + 60_000 }, async () => 'ok', compensate),
    ).resolves.toBe('ok');
    const controller = new AbortController();
    let rejectWrite!: (e: Error) => void;
    const pending = runWithinRequestBudget(
      { signal: controller.signal },
      () =>
        new Promise<string>((_r, rej) => {
          rejectWrite = rej;
        }),
      compensate,
    );
    controller.abort();
    await expect(pending).rejects.toThrow();
    rejectWrite(new Error('insert falhou'));
    await new Promise((r) => setTimeout(r, 10));
    expect(compensate).not.toHaveBeenCalled();
  });

  it('dentro do orçamento grava e devolve o resultado', async () => {
    await expect(
      runWithinRequestBudget({ deadlineAt: Date.now() + 60_000 }, async () => 'gravado'),
    ).resolves.toBe('gravado');
    await expect(runWithinRequestBudget(undefined, async () => 'sem-orçamento')).resolves.toBe(
      'sem-orçamento',
    );
  });
});
