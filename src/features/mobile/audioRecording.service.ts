/**
 * audioRecording.service.ts
 *
 * Serviço de gravação de áudio nativo/web para reuniões presenciais de campo (Capacidade 6 - Mobile).
 * Projetado para operar tanto no WebView do Android/iOS via Capacitor quanto em PWA/desktop.
 * Coleta áudio via MediaRecorder com fallback de codecs, calcula durações reais,
 * gera base64 sanitizado e integra diretamente com o OfflineSyncService.
 */

import {
  isFieldMeetingConsentMethod,
  isFieldMeetingConsentTextVersion,
  MAX_FIELD_MEETING_AUDIO_BYTES,
  MAX_FIELD_MEETING_DURATION_MS,
  MIN_FIELD_MEETING_DURATION_MS,
  normalizeFieldMeetingAudioMimeType,
  normalizeFieldMeetingParticipantNames,
  parseFieldMeetingTimestamp,
} from './fieldMeetingConsent.js';
import {
  type FieldMeetingAudioPayload,
  type OfflineQueueItem,
  offlineSyncService,
} from './offlineSync.service.js';

export type AudioRecordingState = 'idle' | 'recording' | 'paused' | 'stopped';

export interface AudioRecordingResult {
  blob: Blob;
  base64: string;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  recordedAt: string;
  consentGrantedAt: string;
  consentMethod: string;
  textVersion: string;
}

export interface AudioRecordingOptions {
  mimeType?: string;
  audioBitsPerSecond?: number;
  timeSliceMs?: number;
  /** Consentimento do titular é pré-condição da captura, não só do envio. */
  consentGranted: boolean;
  consentGrantedAt?: string;
  consentMethod?: string;
  textVersion?: string;
}

export interface RecordFieldMeetingInput {
  title: string;
  /** Obrigatório: vincula a gravação ao titular (erasure/retenção LGPD). */
  leadId: string;
  meetingNotes?: string;
  consentGranted: boolean;
  consentGrantedAt: string;
  consentMethod?: string;
  textVersion?: string;
  participantNames: string[];
}

export class AudioRecordingService {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private audioChunks: Blob[] = [];
  private state: AudioRecordingState = 'idle';
  private startTime = 0;
  private pausedTime = 0;
  private totalPausedDuration = 0;
  private onStateChangeListeners = new Set<(state: AudioRecordingState) => void>();
  private consentSnapshot: {
    consentGrantedAt: string;
    consentMethod: string;
    textVersion: string;
  } | null = null;

  /**
   * Verifica se o ambiente possui suporte à API de gravação de áudio MediaRecorder.
   */
  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  /**
   * Retorna o melhor codec de áudio suportado pelo dispositivo.
   */
  public getSupportedMimeType(): string {
    if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) {
      return 'audio/webm';
    }
    const candidates = [
      'audio/webm;codecs=opus',
      'audio/webm',
      'audio/mp4',
      'audio/ogg;codecs=opus',
      'audio/wav',
    ];
    for (const mime of candidates) {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return 'audio/webm';
  }

  /**
   * Verifica permissão de microfone.
   */
  public async hasPermission(): Promise<boolean> {
    // Fail-closed: permissão desconhecida não é permissão concedida.
    if (typeof navigator === 'undefined' || !navigator.permissions) {
      return false;
    }
    try {
      const permission = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      return permission.state === 'granted';
    } catch {
      return false;
    }
  }

  /**
   * Solicita acesso ao microfone ao usuário ou sistema operacional.
   */
  public async requestPermission(): Promise<boolean> {
    if (!this.isSupported()) return false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Libera as faixas imediatamente após verificação
      for (const track of stream.getTracks()) {
        track.stop();
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Inicia a gravação de áudio da reunião.
   */
  public async startRecording(options: AudioRecordingOptions): Promise<void> {
    if (this.state === 'recording' || this.state === 'paused') {
      throw new Error('Já existe uma gravação em andamento ou pausada.');
    }
    if (!options?.consentGranted) {
      throw new Error('Gravação não pode iniciar sem consentimento prévio do titular (LGPD).');
    }
    const consentMethod = options.consentMethod || 'FIELD_VERBAL_CONSENT';
    const textVersion = options.textVersion || 'v1.0';
    if (!isFieldMeetingConsentMethod(consentMethod)) {
      throw new Error('Método de consentimento não reconhecido.');
    }
    if (!isFieldMeetingConsentTextVersion(textVersion)) {
      throw new Error('Versão do texto de consentimento não reconhecida.');
    }
    const consentGrantedAt = options.consentGrantedAt
      ? parseFieldMeetingTimestamp(options.consentGrantedAt)
      : new Date();
    if (!consentGrantedAt || consentGrantedAt.getTime() > Date.now() + 5 * 60 * 1000) {
      throw new Error('Horário do consentimento inválido.');
    }
    this.consentSnapshot = {
      consentGrantedAt: consentGrantedAt.toISOString(),
      consentMethod,
      textVersion,
    };

    if (!this.isSupported()) {
      throw new Error('Gravação de áudio não é suportada neste navegador ou ambiente.');
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch (err) {
      this.consentSnapshot = null;
      throw err;
    }
    // Track encerrada pelo SO/dispositivo (revogação, troca de aparelho):
    // sem isso o serviço segue "gravando" silêncio com o microfone morto.
    for (const track of this.stream.getTracks()) {
      track.addEventListener?.('ended', () => {
        if (this.state === 'recording' || this.state === 'paused') {
          this.cancelRecording();
        }
      });
    }

    this.audioChunks = [];
    const mimeType = options?.mimeType || this.getSupportedMimeType();

    try {
      this.mediaRecorder = new MediaRecorder(this.stream, {
        mimeType,
        audioBitsPerSecond: options?.audioBitsPerSecond || 64000,
      });
    } catch {
      try {
        // Fallback para construtor sem opções caso o mimeType não seja aceito
        this.mediaRecorder = new MediaRecorder(this.stream);
      } catch (err) {
        // Sem recorder não há gravação: fecha o microfone em vez de vazar a track.
        this.cleanup();
        this.consentSnapshot = null;
        throw err;
      }
    }

    let capturedBytes = 0;
    this.mediaRecorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        capturedBytes += event.data.size;
        this.audioChunks.push(event.data);
        // Teto de captura: chunks vivem em memória até o stop; sem limite, uma
        // gravação esquecida estoura memória e nunca entra na fila (50 MB/4 h).
        if (
          capturedBytes > MAX_FIELD_MEETING_AUDIO_BYTES ||
          this.getDurationMs() > MAX_FIELD_MEETING_DURATION_MS
        ) {
          void this.stopRecording().catch(() => undefined);
        }
      }
    };

    this.startTime = Date.now();
    this.totalPausedDuration = 0;
    this.mediaRecorder.start(options?.timeSliceMs || 1000);
    this.setState('recording');
  }

  /**
   * Pausa a gravação em andamento.
   */
  public pauseRecording(): void {
    if (this.state !== 'recording' || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause();
      this.pausedTime = Date.now();
      this.setState('paused');
    }
  }

  /**
   * Retoma a gravação pausada.
   */
  public resumeRecording(consentGranted: boolean): void {
    if (!consentGranted) {
      throw new Error('Gravação não pode retomar sem consentimento vigente do titular (LGPD).');
    }
    if (this.state !== 'paused' || !this.mediaRecorder) return;
    if (this.mediaRecorder.state === 'paused') {
      this.totalPausedDuration += Date.now() - this.pausedTime;
      this.mediaRecorder.resume();
      this.setState('recording');
    }
  }

  /**
   * Finaliza a gravação e retorna o resultado compactado e codificado em base64.
   */
  public async stopRecording(): Promise<AudioRecordingResult> {
    if (this.state === 'idle' || !this.mediaRecorder) {
      throw new Error('Nenhuma gravação ativa para finalizar.');
    }

    const durationMs = this.getDurationMs();

    return new Promise<AudioRecordingResult>((resolve, reject) => {
      if (!this.mediaRecorder) {
        return reject(new Error('MediaRecorder indisponível.'));
      }
      // onstop pode nunca disparar (aba suspensa/driver): sem timeout a UI
      // fica presa em "gravando" e o áudio nunca é entregue nem descartado.
      const timeout = setTimeout(() => {
        this.cleanup();
        this.setState('idle');
        reject(new Error('Tempo esgotado ao finalizar a gravação.'));
      }, 10_000);
      const settle =
        <T>(fn: (value: T) => void) =>
        (value: T) => {
          clearTimeout(timeout);
          fn(value);
        };
      const resolveOnce = settle(resolve);
      const rejectOnce = settle(reject);

      this.mediaRecorder.onstop = async () => {
        try {
          const effectiveMimeType = this.mediaRecorder?.mimeType || 'audio/webm';
          const blob = new Blob(this.audioChunks, { type: effectiveMimeType });
          const base64 = await this.blobToBase64(blob);

          this.cleanup();
          this.setState('stopped');

          const consent = this.consentSnapshot;
          resolveOnce({
            blob,
            base64,
            mimeType: effectiveMimeType,
            sizeBytes: blob.size,
            durationMs,
            recordedAt: new Date(this.startTime).toISOString(),
            consentGrantedAt: consent?.consentGrantedAt ?? new Date(this.startTime).toISOString(),
            consentMethod: consent?.consentMethod ?? 'FIELD_VERBAL_CONSENT',
            textVersion: consent?.textVersion ?? 'v1.0',
          });
        } catch (err) {
          this.cleanup();
          this.setState('idle');
          rejectOnce(err instanceof Error ? err : new Error(String(err)));
        }
      };

      if (this.mediaRecorder.state !== 'inactive') {
        this.mediaRecorder.stop();
      } else if (this.mediaRecorder.onstop) {
        // Já inativo (ex.: parado pelo teto de captura): dispara o fechamento.
        this.mediaRecorder.onstop(new Event('stop'));
      }
    });
  }

  /**
   * Cancela a gravação descartando os buffers.
   */
  public cancelRecording(): void {
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      try {
        this.mediaRecorder.stop();
      } catch {
        // Ignora erros ao parar
      }
    }
    this.cleanup();
    this.consentSnapshot = null;
    this.setState('idle');
  }

  /**
   * Retorna a duração atual da gravação em milissegundos.
   */
  public getDurationMs(): number {
    if (this.startTime === 0) return 0;
    if (this.state === 'paused') {
      return this.pausedTime - this.startTime - this.totalPausedDuration;
    }
    if (this.state === 'recording') {
      return Date.now() - this.startTime - this.totalPausedDuration;
    }
    return 0;
  }

  public getState(): AudioRecordingState {
    return this.state;
  }

  public onStateChange(listener: (state: AudioRecordingState) => void): () => void {
    this.onStateChangeListeners.add(listener);
    return () => {
      this.onStateChangeListeners.delete(listener);
    };
  }

  private setState(newState: AudioRecordingState): void {
    this.state = newState;
    for (const listener of this.onStateChangeListeners) {
      listener(newState);
    }
  }

  private cleanup(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignora
        }
      }
      this.stream = null;
    }
    this.mediaRecorder = null;
  }

  /**
   * Converte um Blob de áudio para string Base64.
   */
  public async blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        // Remove o prefixo data:audio/...;base64, se presente
        const base64Index = result.indexOf(';base64,');
        if (base64Index !== -1) {
          resolve(result.substring(base64Index + 8));
        } else {
          resolve(result);
        }
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  /**
   * Método de alto nível para finalizar a gravação e enfileirar no OfflineSyncService.
   */
  public async recordFieldMeetingAndEnqueue(
    input: RecordFieldMeetingInput,
    recordingResult: AudioRecordingResult,
  ): Promise<OfflineQueueItem<FieldMeetingAudioPayload>> {
    if (!input.consentGranted) {
      throw new Error(
        'Gravação de reunião não pode ser enfileirada sem consentimento prévio do titular (LGPD).',
      );
    }
    if (!input.leadId?.trim()) {
      throw new Error('Gravação de reunião exige lead vinculado ao titular (LGPD).');
    }
    const consentMethod = input.consentMethod || 'FIELD_VERBAL_CONSENT';
    const textVersion = input.textVersion || 'v1.0';
    if (!isFieldMeetingConsentMethod(consentMethod)) {
      throw new Error('Método de consentimento não reconhecido.');
    }
    if (!isFieldMeetingConsentTextVersion(textVersion)) {
      throw new Error('Versão do texto de consentimento não reconhecida.');
    }
    const consentGrantedAt = parseFieldMeetingTimestamp(input.consentGrantedAt);
    const recordedAt = parseFieldMeetingTimestamp(recordingResult.recordedAt);
    if (!consentGrantedAt || !recordedAt) {
      throw new Error('Horários de consentimento/gravação inválidos.');
    }
    if (consentGrantedAt.getTime() > recordedAt.getTime() + 5 * 60 * 1000) {
      throw new Error('Consentimento posterior ao início da gravação.');
    }
    if (!normalizeFieldMeetingAudioMimeType(recordingResult.mimeType)) {
      throw new Error('Formato de áudio não suportado.');
    }
    if (
      recordingResult.sizeBytes <= 0 ||
      recordingResult.sizeBytes > MAX_FIELD_MEETING_AUDIO_BYTES ||
      recordingResult.durationMs < MIN_FIELD_MEETING_DURATION_MS ||
      recordingResult.durationMs > MAX_FIELD_MEETING_DURATION_MS
    ) {
      throw new Error('Áudio fora dos limites de tamanho/duração permitidos.');
    }

    const payload: FieldMeetingAudioPayload = {
      title: input.title,
      leadId: input.leadId.trim(),
      audioData: recordingResult.base64,
      audioMimeType: recordingResult.mimeType,
      audioSizeBytes: recordingResult.sizeBytes,
      durationMs: recordingResult.durationMs,
      recordedAt: recordedAt.toISOString(),
      consentGranted: true,
      consentGrantedAt: consentGrantedAt.toISOString(),
      consentMethod,
      textVersion,
      participantNames: normalizeFieldMeetingParticipantNames(input.participantNames) ?? [],
      meetingNotes: input.meetingNotes,
    };

    return offlineSyncService.enqueueFieldMeetingAudio(payload);
  }
}

export const audioRecordingService = new AudioRecordingService();
