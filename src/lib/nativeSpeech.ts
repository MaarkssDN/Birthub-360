import { Capacitor } from '@capacitor/core';
import { SpeechRecognition as NativeSpeechPlugin } from '@capacitor-community/speech-recognition';
import { clientLogger } from './clientLogger.js';

/**
 * Fábrica de reconhecimento de voz que funciona na web e no app Capacitor
 * onde o plugin está registrado na bridge (hoje: Android; no iOS o plugin
 * não é compatível com SPM e createSpeechRecognition retorna null).
 *
 * Contexto (handoff 09→02, Onda 8): `VoiceCommandWidget` e demais consumidores
 * usam só a Web Speech API (`window.SpeechRecognition`), que não existe no
 * WebView/WKWebView empacotado — no app o botão de microfone sempre caía no
 * alerta de "não suportado". Aqui, em plataforma nativa, devolvemos um adaptador
 * sobre `@capacitor-community/speech-recognition` que implementa a mesma
 * interface `SpeechRecognitionLike` (tipos ambient em
 * `src/types/speech-recognition.d.ts`), então os consumidores não precisam
 * saber qual motor está por trás — só a fonte do texto transcrito muda.
 *
 * Limitação conhecida do plugin nativo: não existe modo "contínuo" real — cada
 * `start()` cobre uma elocução. Quando `continuous = true`, o adaptador reinicia
 * a escuta automaticamente após cada resultado final, até `stop()` ser chamado.
 */

interface SpeechResultItem {
  0: { transcript: string };
  isFinal: boolean;
}

class NativeSpeechRecognitionAdapter implements SpeechRecognitionLike {
  continuous = false;
  interimResults = true;
  lang = 'pt-BR';

  onresult: SpeechRecognitionLike['onresult'] = null;
  onerror: SpeechRecognitionLike['onerror'] = null;
  onend: SpeechRecognitionLike['onend'] = null;

  // FIX-CAPACITOR-20261215 (F5): estado explícito da sessão. `active` é ligado
  // sincronamente em start() (antes de qualquer await), então start() duplo ou
  // concorrente não abre duas escutas; stop() não impede um start() futuro na
  // mesma instância; listeners são removidos ao encerrar e só são marcados
  // como prontos depois de registrados com sucesso.
  private active = false;
  private stoppedByUser = false;
  private endEmitted = false;
  private listenerHandles: Array<{ remove: () => Promise<void> }> = [];
  private partialTranscript = '';
  // FIX-CAPACITOR-3-20261215: modo contínuo não pode virar loop apertado —
  // plugin resolvendo vazio/falhando de imediato reiniciaria sem pausa,
  // drenando bateria e repetindo pedido de permissão. Restart só após final
  // com transcrição, com pausa, e teto de finais vazios consecutivos.
  private emptyFinalStreak = 0;
  // Lote 41: start() durante o encerramento de uma sessão parada pelo usuário
  // não pode ser engolido pelo guard `active` — fica pendente e executa quando
  // a sessão anterior termina de fato.
  private pendingRestart = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  private emitPartial(matches: string[]): void {
    const transcript = matches.join(' ');
    // Reposição 16/12: plugin emite partial repetido com o mesmo texto;
    // sem dedupe, onresult dispara em rajada e o consumidor reprocessa o
    // mesmo comando de voz várias vezes.
    if (!transcript || transcript === this.partialTranscript) return;
    this.partialTranscript = transcript;
    const item: SpeechResultItem = { 0: { transcript }, isFinal: false };
    this.onresult?.({ resultIndex: 0, results: [item] } as SpeechRecognitionEventLike);
  }

  private emitFinal(matches: string[]): void {
    const transcript = (matches.length > 0 ? matches : [this.partialTranscript])
      .filter(Boolean)
      .join(' ');
    this.partialTranscript = '';
    if (!transcript) return;
    const item: SpeechResultItem = { 0: { transcript }, isFinal: true };
    this.onresult?.({ resultIndex: 0, results: [item] } as SpeechRecognitionEventLike);
  }

  private emitEndOnce(): void {
    if (this.endEmitted) return;
    this.endEmitted = true;
    this.onend?.();
  }

  private async ensureListeners(): Promise<void> {
    if (this.listenerHandles.length > 0) return;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    try {
      handles.push(
        await NativeSpeechPlugin.addListener('partialResults', (data) => {
          if (this.active && this.interimResults !== false) {
            this.emitPartial(data.matches ?? []);
          }
        }),
      );
      handles.push(
        await NativeSpeechPlugin.addListener('listeningState', (data) => {
          if (data.status === 'stopped') {
            this.emitEndOnce();
          }
        }),
      );
      this.listenerHandles = handles;
    } catch (err) {
      // Registro parcial não pode vazar listener nem marcar como pronto:
      // remove o que foi registrado e propaga para a próxima tentativa.
      await Promise.all(handles.map((handle) => handle.remove().catch(() => undefined)));
      throw err;
    }
  }

  private async removeListeners(): Promise<void> {
    const handles = this.listenerHandles;
    this.listenerHandles = [];
    await Promise.all(handles.map((handle) => handle.remove().catch(() => undefined)));
  }

  start(): void {
    if (this.active) {
      if (this.stoppedByUser) this.pendingRestart = true;
      return;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.active = true;
    this.stoppedByUser = false;
    this.endEmitted = false;
    this.partialTranscript = '';
    void this.startInternal();
  }

  private async startInternal(): Promise<void> {
    let completedWithTranscript = false;
    try {
      const { available } = await NativeSpeechPlugin.available();
      if (!available) {
        this.fail();
        return;
      }
      const perms = await NativeSpeechPlugin.requestPermissions();
      if (perms.speechRecognition !== 'granted') {
        this.fail();
        return;
      }
      if (this.stoppedByUser) return;
      await this.ensureListeners();
      if (this.stoppedByUser) return;
      const result = await NativeSpeechPlugin.start({
        language: this.lang || 'pt-BR',
        maxResults: 5,
        partialResults: this.interimResults !== false,
        popup: false,
      });
      if (!this.stoppedByUser) {
        // O plugin resolve com os matches finais quando a escuta termina.
        const transcript = [...(result.matches ?? []), this.partialTranscript]
          .filter(Boolean)
          .join(' ')
          .trim();
        completedWithTranscript = transcript.length > 0;
        this.emptyFinalStreak = completedWithTranscript ? 0 : this.emptyFinalStreak + 1;
        this.emitFinal(result.matches ?? []);
        this.emitEndOnce();
      }
    } catch (err) {
      if (!this.stoppedByUser) {
        clientLogger.error({ err }, 'Falha no reconhecimento de voz nativo');
        this.fail();
      }
    } finally {
      const shouldRestart =
        this.continuous &&
        !this.stoppedByUser &&
        this.active &&
        completedWithTranscript &&
        this.emptyFinalStreak < 3;
      this.active = false;
      await this.removeListeners();
      if (this.pendingRestart) {
        this.pendingRestart = false;
        this.start();
        return;
      }
      // Modo contínuo: reinicia com pausa curta até stop() explícito ou
      // finais vazios consecutivos atingirem o teto.
      if (shouldRestart) {
        this.restartTimer = setTimeout(() => {
          this.restartTimer = null;
          if (!this.stoppedByUser) this.start();
        }, 250);
      }
    }
  }

  private fail(): void {
    this.onerror?.();
    this.emitEndOnce();
  }

  stop(): void {
    this.stoppedByUser = true;
    this.pendingRestart = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.emitEndOnce();
    void this.removeListeners();
    void NativeSpeechPlugin.stop().catch((err) => {
      clientLogger.error({ err }, 'Falha ao parar reconhecimento de voz nativo');
    });
  }
}

/**
 * Retorna um reconhecedor de voz utilizável no ambiente atual:
 * - app nativo (Capacitor): adaptador do plugin `@capacitor-community/speech-recognition`;
 * - web: `window.SpeechRecognition`/`webkitSpeechRecognition` quando existir;
 * - `null` quando nenhum dos dois está disponível.
 */
export function createSpeechRecognition(): SpeechRecognitionLike | null {
  if (Capacitor.isNativePlatform()) {
    // O pacote iOS do plugin não é compatível com SPM (sem Package.swift), então no iOS o
    // bridge não registra SpeechRecognition. Sem este gate o adaptador seria devolvido mesmo
    // assim e todo start() falharia em runtime; melhor reportar "não suportado" como na web.
    if (!Capacitor.isPluginAvailable('SpeechRecognition')) {
      return null;
    }
    return new NativeSpeechRecognitionAdapter();
  }
  if (typeof window === 'undefined') return null;
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  return Ctor ? new Ctor() : null;
}
