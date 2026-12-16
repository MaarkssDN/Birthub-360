import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  isNativePlatform: vi.fn(() => false),
  isPluginAvailable: vi.fn(() => true),
  available: vi.fn(async () => ({ available: true })),
  requestPermissions: vi.fn(async () => ({ speechRecognition: 'granted' })),
  start: vi.fn(async () => ({ matches: ['abrir crm'] })),
  stop: vi.fn(async () => {}),
  listeners: {} as Record<string, (data: any) => void>,
  removes: [] as Array<ReturnType<typeof vi.fn>>,
  addListener: vi.fn(async (event: string, cb: (data: any) => void) => {
    mocks.listeners[event] = cb;
    const remove = vi.fn(async () => {});
    mocks.removes.push(remove);
    return { remove };
  }),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mocks.isNativePlatform(),
    isPluginAvailable: () => mocks.isPluginAvailable(),
  },
}));
vi.mock('@capacitor-community/speech-recognition', () => ({
  SpeechRecognition: {
    available: mocks.available,
    requestPermissions: mocks.requestPermissions,
    start: mocks.start,
    stop: mocks.stop,
    addListener: mocks.addListener,
  },
}));

import { createSpeechRecognition } from '../nativeSpeech.js';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('createSpeechRecognition', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isNativePlatform.mockReturnValue(false);
    mocks.isPluginAvailable.mockReturnValue(true);
    mocks.available.mockResolvedValue({ available: true });
    mocks.requestPermissions.mockResolvedValue({ speechRecognition: 'granted' });
    mocks.start.mockResolvedValue({ matches: ['abrir crm'] });
    mocks.listeners = {};
    mocks.removes = [];
    window.SpeechRecognition = undefined;
    window.webkitSpeechRecognition = undefined;
  });

  it('na web usa window.SpeechRecognition quando existe', () => {
    class FakeRec {
      continuous = false;
      lang = '';
      start() {}
      stop() {}
    }
    // @ts-expect-error stub mínimo da Web Speech API
    window.SpeechRecognition = FakeRec;
    const rec = createSpeechRecognition();
    expect(rec).toBeInstanceOf(FakeRec);
  });

  it('na web retorna null sem a API', () => {
    expect(createSpeechRecognition()).toBeNull();
  });

  it('no nativo retorna null quando o plugin não está registrado na bridge', () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.isPluginAvailable.mockReturnValue(false);
    expect(createSpeechRecognition()).toBeNull();
  });

  it('no app nativo retorna adaptador que emite resultado final e onend', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const rec = createSpeechRecognition();
    expect(rec).not.toBeNull();

    const onresult = vi.fn();
    const onend = vi.fn();
    const onerror = vi.fn();
    rec!.onresult = onresult;
    rec!.onend = onend;
    rec!.onerror = onerror;
    rec!.lang = 'pt-BR';

    rec!.start();
    await flush();
    await flush();

    expect(mocks.requestPermissions).toHaveBeenCalled();
    expect(mocks.start).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'pt-BR', partialResults: true }),
    );
    // resultado final emitido pelo plugin
    expect(onresult).toHaveBeenCalledWith(
      expect.objectContaining({
        results: [expect.objectContaining({ 0: { transcript: 'abrir crm' }, isFinal: true })],
      }),
    );
    expect(onend).toHaveBeenCalled();
    expect(onerror).not.toHaveBeenCalled();
  });

  it('emite resultados parciais durante a escuta', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.start.mockImplementation(() => new Promise(() => {})); // nunca resolve
    const rec = createSpeechRecognition()!;
    const onresult = vi.fn();
    rec.onresult = onresult;
    rec.start();
    await flush();
    await flush();

    mocks.listeners.partialResults?.({ matches: ['abrir', 'crm'] });
    expect(onresult).toHaveBeenCalledWith(
      expect.objectContaining({
        results: [expect.objectContaining({ 0: { transcript: 'abrir crm' }, isFinal: false })],
      }),
    );
    rec.stop();
  });

  it('permissão negada dispara onerror + onend sem iniciar', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.requestPermissions.mockResolvedValue({ speechRecognition: 'denied' });
    const rec = createSpeechRecognition()!;
    const onerror = vi.fn();
    const onend = vi.fn();
    rec.onerror = onerror;
    rec.onend = onend;
    rec.start();
    await flush();
    await flush();

    expect(mocks.start).not.toHaveBeenCalled();
    expect(onerror).toHaveBeenCalled();
    expect(onend).toHaveBeenCalled();
  });

  it('stop() chama o plugin e impede novo start automático', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const rec = createSpeechRecognition()!;
    rec.start();
    await flush();
    await flush();
    rec.stop();
    await flush();
    expect(mocks.stop).toHaveBeenCalled();
  });

  it('start() duplo não abre duas escutas e remove listeners ao encerrar', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const rec = createSpeechRecognition()!;
    rec.start();
    rec.start();
    await flush();
    await flush();
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.removes.length).toBeGreaterThan(0);
    for (const remove of mocks.removes) expect(remove).toHaveBeenCalled();
  });

  it('permite novo start() na mesma instância depois de stop()', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    const rec = createSpeechRecognition()!;
    rec.start();
    await flush();
    await flush();
    rec.stop();
    await flush();
    rec.start();
    await flush();
    await flush();
    expect(mocks.start).toHaveBeenCalledTimes(2);
  });

  it('permissão não concedida (prompt) não inicia a escuta', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.requestPermissions.mockResolvedValue({ speechRecognition: 'prompt' });
    const rec = createSpeechRecognition()!;
    const onerror = vi.fn();
    rec.onerror = onerror;
    rec.start();
    await flush();
    await flush();
    expect(mocks.start).not.toHaveBeenCalled();
    expect(onerror).toHaveBeenCalled();
  });

  it('contínuo com final vazio não entra em loop de restart', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.start.mockResolvedValue({ matches: [] });
    const rec = createSpeechRecognition()!;
    rec.continuous = true;
    rec.start();
    await flush();
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(mocks.start).toHaveBeenCalledTimes(1);
  });

  it('contínuo com permissão negada não repete pedido em loop', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    mocks.requestPermissions.mockResolvedValue({ speechRecognition: 'denied' });
    const rec = createSpeechRecognition()!;
    rec.continuous = true;
    rec.start();
    await flush();
    await flush();
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(mocks.requestPermissions).toHaveBeenCalledTimes(1);
    expect(mocks.start).not.toHaveBeenCalled();
  });

  it('start durante encerramento pós-stop não é engolido: reinicia ao terminar', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    let releaseFirst: (value: { matches: string[] }) => void = () => undefined;
    mocks.start
      .mockImplementationOnce(
        () => new Promise((resolve) => { releaseFirst = resolve; }),
      )
      .mockResolvedValue({ matches: ['crm'] });
    const rec = createSpeechRecognition()!;
    rec.start();
    await flush();
    rec.stop();
    rec.start();
    releaseFirst({ matches: [] });
    await flush();
    await flush();
    await flush();
    expect(mocks.start).toHaveBeenCalledTimes(2);
  });

  it('partial repetido com mesmo texto não reemite onresult', async () => {
    mocks.isNativePlatform.mockReturnValue(true);
    let release: (value: { matches: string[] }) => void = () => undefined;
    mocks.start.mockImplementationOnce(
      () => new Promise((resolve) => { release = resolve; }),
    );
    const rec = createSpeechRecognition()!;
    const onresult = vi.fn();
    rec.onresult = onresult;
    rec.start();
    await flush();
    await flush();
    mocks.listeners.partialResults?.({ matches: ['abrir', 'crm'] });
    mocks.listeners.partialResults?.({ matches: ['abrir', 'crm'] });
    mocks.listeners.partialResults?.({ matches: ['abrir', 'crm', 'agora'] });
    expect(onresult).toHaveBeenCalledTimes(2);
    release({ matches: ['abrir crm agora'] });
    await flush();
  });
});
