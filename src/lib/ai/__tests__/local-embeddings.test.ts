import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@xenova/transformers', () => ({
  pipeline: vi.fn(),
  env: {} as Record<string, unknown>,
}));

import { pipeline } from '@xenova/transformers';
import { embedLocal, resetLocalEmbeddings } from '../local-embeddings.js';

const vetor768 = () => new Array(768).fill(0.01);
const extratorOk = vi.fn(async () => ({ data: new Float32Array(768).fill(0.02) }));

function fetchQueRespeitaSignal() {
  return vi.fn(
    (_url: unknown, init?: { signal?: AbortSignal }) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), {
          once: true,
        });
      }),
  );
}

describe('embedLocal — abort/timeout TEI e fallback local (H70)', () => {
  beforeEach(() => {
    resetLocalEmbeddings();
    vi.clearAllMocks();
    extratorOk.mockClear();
    (pipeline as ReturnType<typeof vi.fn>).mockResolvedValue(extratorOk);
    delete process.env.TEI_BASE_URL;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.TEI_BASE_URL;
  });

  it('TEI ok: passa signal ao fetch, valida e não devolve a referência cacheada', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local/';
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => [vetor768()],
    }));
    vi.stubGlobal('fetch', fetchMock);

    const primeiro = await embedLocal('documento um', 'passage');
    expect(primeiro).toHaveLength(768);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as { signal?: unknown };
    expect(init.signal).toBeInstanceOf(AbortSignal);

    primeiro[0] = 999;
    const segundo = await embedLocal('documento um', 'passage');
    expect(segundo[0]).toBe(0.01);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('TEI falha de rede: fallback transparente para o extrator local', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );

    await expect(embedLocal('documento dois')).resolves.toHaveLength(768);
    expect(pipeline).toHaveBeenCalledTimes(1);
    expect(extratorOk).toHaveBeenCalledTimes(1);
  });

  it('TEI HTTP 500 ou dimensão errada: fallback local, sem cachear lixo', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local';
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
        .mockResolvedValueOnce({ ok: true, status: 200, json: async () => [[0.1, 0.2]] }),
    );

    await expect(embedLocal('documento tres')).resolves.toHaveLength(768);
    await expect(embedLocal('documento quatro')).resolves.toHaveLength(768);
    expect(extratorOk).toHaveBeenCalledTimes(2);
  });

  it('abort do chamador durante o TEI não cai no fallback local', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local';
    vi.stubGlobal('fetch', fetchQueRespeitaSignal());
    const controller = new AbortController();

    const promessa = embedLocal('documento cinco', 'query', { signal: controller.signal });
    controller.abort(new Error('cliente desconectou'));

    await expect(promessa).rejects.toThrow('cliente desconectou');
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('timeoutMs estourado no TEI rejeita sem fallback local', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local';
    vi.stubGlobal('fetch', fetchQueRespeitaSignal());

    await expect(embedLocal('documento seis', 'query', { timeoutMs: 30 })).rejects.toThrow(
      /timeout|tempo/i,
    );
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('signal já abortado rejeita antes de rede, modelo ou cache', async () => {
    process.env.TEI_BASE_URL = 'http://tei.local';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    controller.abort(new Error('já abortado'));

    await expect(
      embedLocal('documento sete', 'query', { signal: controller.signal }),
    ).rejects.toThrow('já abortado');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('timeoutMs inválido rejeita sem tocar rede nem modelo', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    for (const timeoutMs of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      await expect(embedLocal('documento oito', 'query', { timeoutMs })).rejects.toThrow(
        /timeoutMs/,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pipeline).not.toHaveBeenCalled();
  });

  it('abort durante a inferência local rejeita sem esperar e sem cachear', async () => {
    let liberar: ((v: { data: Float32Array }) => void) | undefined;
    const extratorLento = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ data: Float32Array }>((resolve) => {
            liberar = resolve;
          }),
      )
      .mockResolvedValue({ data: new Float32Array(768).fill(0.03) });
    (pipeline as ReturnType<typeof vi.fn>).mockResolvedValue(extratorLento);
    const controller = new AbortController();

    const promessa = embedLocal('documento nove', 'passage', { signal: controller.signal });
    await vi.waitFor(() => expect(extratorLento).toHaveBeenCalledTimes(1));
    controller.abort(new Error('desconectou na inferência'));

    await expect(promessa).rejects.toThrow('desconectou na inferência');
    liberar?.({ data: new Float32Array(768).fill(0.03) });

    // Resultado abandonado não foi cacheado: a próxima chamada infere de novo.
    await expect(embedLocal('documento nove')).resolves.toHaveLength(768);
    expect(extratorLento).toHaveBeenCalledTimes(2);
  });

  it('timeoutMs durante a inferência local rejeita por timeout', async () => {
    const extratorTravado = vi.fn(() => new Promise(() => {}));
    (pipeline as ReturnType<typeof vi.fn>).mockResolvedValue(extratorTravado);

    await expect(embedLocal('documento dez', 'passage', { timeoutMs: 30 })).rejects.toThrow(
      /timeout|tempo/i,
    );
  });
});
