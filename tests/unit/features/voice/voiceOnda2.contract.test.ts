import { describe, expect, it } from 'vitest';
import {
  admitVoiceOnda2Segment,
  buildVoiceOnda2TelemetryEvent,
  validateVoiceOnda2Config,
  validateVoiceOnda2Pipeline,
  validateVoiceOnda2Segment,
  type VoiceOnda2Segment,
} from '../../../../src/features/voice/onda2/voiceOnda2.contract.js';

const syntheticSegment: VoiceOnda2Segment = {
  organizationId: 'org-sintetica',
  sessionId: 'sessao-sintetica',
  dataClassification: 'synthetic',
  optIn: true,
  sampleRateHz: 16_000,
  channels: 1,
  durationMs: 1_200,
};

describe('Voz Onda 2 — contrato executável (Aurora 60)', () => {
  it('nasce desligado: default-off mesmo com config válida', () => {
    const validation = validateVoiceOnda2Config();
    expect(validation.ok).toBe(true);
    expect(validation.effectiveEnabled).toBe(false);
    expect(admitVoiceOnda2Segment(validation, syntheticSegment, 0)).toEqual({
      admitted: false,
      reason: 'disabled',
    });
  });

  it('kill-switch vence enabled', () => {
    const validation = validateVoiceOnda2Config({ enabled: true, killSwitch: true });
    expect(validation.effectiveEnabled).toBe(false);
    expect(admitVoiceOnda2Segment(validation, syntheticSegment, 0)).toEqual({
      admitted: false,
      reason: 'kill-switch',
    });
  });

  it('guarda anti-SIP/PSTN recusa qualquer transporte de telefonia', () => {
    for (const transport of [
      'sip',
      'pstn',
      'sip-webrtc-bridge',
      '3cx',
      'twilio-voice',
      'browser-phone',
    ]) {
      const validation = validateVoiceOnda2Config({ enabled: true, transport });
      expect(validation.ok, transport).toBe(false);
      expect(validation.effectiveEnabled, transport).toBe(false);
    }
  });

  it('só admite Silero + faster-whisper local + LiveKit no navegador', () => {
    expect(
      validateVoiceOnda2Config({ enabled: true, vadProvider: 'energy' }).ok,
    ).toBe(false);
    expect(
      validateVoiceOnda2Config({ enabled: true, sttProvider: 'openai-whisper' }).ok,
    ).toBe(false);
    expect(validateVoiceOnda2Config({ enabled: true }).effectiveEnabled).toBe(true);
  });

  it('piloto é loopback-only e sem credencial embutida', () => {
    expect(
      validateVoiceOnda2Config({
        enabled: true,
        livekitUrl: 'wss://livekit.exemplo.com',
      }).ok,
    ).toBe(false);
    expect(
      validateVoiceOnda2Config({
        enabled: true,
        sttUrl: 'http://usuario:senha@127.0.0.1:8001',
      }).ok,
    ).toBe(false);
  });

  it('ordem do pipeline é VAD -> STT -> LiveKit navegador', () => {
    expect(validateVoiceOnda2Pipeline(['vad', 'stt', 'livekit-browser'])).toEqual([]);
    expect(validateVoiceOnda2Pipeline(['stt', 'vad', 'livekit-browser'])).toHaveLength(1);
    expect(validateVoiceOnda2Pipeline(['vad', 'stt', 'sip'])).toHaveLength(1);
  });

  it('segmento exige sintético, opt-in, tenancy e formato do contrato', () => {
    expect(validateVoiceOnda2Segment(syntheticSegment)).toEqual([]);
    expect(
      validateVoiceOnda2Segment({ ...syntheticSegment, dataClassification: 'real' }),
    ).not.toEqual([]);
    expect(validateVoiceOnda2Segment({ ...syntheticSegment, optIn: false })).not.toEqual(
      [],
    );
    expect(
      validateVoiceOnda2Segment({ ...syntheticSegment, organizationId: ' ' }),
    ).not.toEqual([]);
    expect(
      validateVoiceOnda2Segment({ ...syntheticSegment, sampleRateHz: 48_000 }),
    ).not.toEqual([]);
  });

  it('backpressure recusa segmento com fila cheia em vez de acumular áudio', () => {
    const validation = validateVoiceOnda2Config({
      enabled: true,
      maxQueuedSegments: 2,
    });
    expect(admitVoiceOnda2Segment(validation, syntheticSegment, 1)).toEqual({
      admitted: true,
    });
    expect(admitVoiceOnda2Segment(validation, syntheticSegment, 2)).toEqual({
      admitted: false,
      reason: 'backpressure',
    });
  });

  it('telemetria nunca carrega transcrição nem áudio', () => {
    const event = buildVoiceOnda2TelemetryEvent({
      sessionId: 'sessao-sintetica',
      stage: 'stt',
      status: 'ok',
      durationMs: 42,
      queuedSegments: 0,
      transcript: 'texto que não pode vazar',
      audioBase64: 'AAAA',
      leadPhone: '+55 16 90000-0000',
    });
    expect(event).toEqual({
      event: 'voice.onda2.stage',
      sessionId: 'sessao-sintetica',
      stage: 'stt',
      status: 'ok',
      durationMs: 42,
      queuedSegments: 0,
    });
    expect(JSON.stringify(event)).not.toContain('vazar');
  });
});
