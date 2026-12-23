import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  classifyChatwootEvent,
  createChatwootMemoryReplayGuard,
  isValidChatwootSignature,
  resolveChatwootOrganizationId,
} from '../chatwoot.helpers.js';

const SECRET = 'segredo-compartilhado';
const NOW_MS = 1_700_000_000_000;

function sign(rawBody: string, timestamp: string, secret = SECRET): string {
  return `sha256=${createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
}

describe('isValidChatwootSignature', () => {
  it('aceita assinatura e timestamp corretos', () => {
    const rawBody = Buffer.from(JSON.stringify({ event: 'conversation_created' }), 'utf8');
    const timestampHeader = String(Math.floor(NOW_MS / 1000));
    const signatureHeader = sign(rawBody.toString('utf8'), timestampHeader);
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader,
        timestampHeader,
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(true);
  });

  it('rejeita quando falta o prefixo sha256=', () => {
    const rawBody = Buffer.from('{}', 'utf8');
    const timestampHeader = String(Math.floor(NOW_MS / 1000));
    const raw = createHmac('sha256', SECRET).update(`${timestampHeader}.{}`).digest('hex');
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader: raw,
        timestampHeader,
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(false);
  });

  it('rejeita quando o corpo foi adulterado depois de assinado', () => {
    const timestampHeader = String(Math.floor(NOW_MS / 1000));
    const signatureHeader = sign('{"event":"a"}', timestampHeader);
    const tampered = Buffer.from('{"event":"b"}', 'utf8');
    expect(
      isValidChatwootSignature({
        rawBody: tampered,
        signatureHeader,
        timestampHeader,
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(false);
  });

  it('rejeita assinatura gerada com outro segredo', () => {
    const rawBody = Buffer.from('{}', 'utf8');
    const timestampHeader = String(Math.floor(NOW_MS / 1000));
    const signatureHeader = sign('{}', timestampHeader, 'outro-segredo');
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader,
        timestampHeader,
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(false);
  });

  it('rejeita timestamp fora da janela de tolerância (replay tardio)', () => {
    const rawBody = Buffer.from('{}', 'utf8');
    const staleTimestamp = String(Math.floor(NOW_MS / 1000) - 60 * 60); // 1h atrás
    const signatureHeader = sign('{}', staleTimestamp);
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader,
        timestampHeader: staleTimestamp,
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(false);
  });

  it('rejeita quando faltam os headers de assinatura ou timestamp', () => {
    const rawBody = Buffer.from('{}', 'utf8');
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader: undefined,
        timestampHeader: '123',
        secret: SECRET,
      }),
    ).toBe(false);
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader: 'sha256=abc',
        timestampHeader: undefined,
        secret: SECRET,
      }),
    ).toBe(false);
  });

  it('rejeita timestamp não numérico', () => {
    const rawBody = Buffer.from('{}', 'utf8');
    expect(
      isValidChatwootSignature({
        rawBody,
        signatureHeader: 'sha256=abc',
        timestampHeader: 'not-a-number',
        secret: SECRET,
        nowMs: NOW_MS,
      }),
    ).toBe(false);
  });
});

describe('resolveChatwootOrganizationId', () => {
  const map = new Map([[7, 'org-1'], [8, 'org-2']]);
  it('conta mapeada resolve o tenant; desconhecida/inválida é quarentena (null)', () => {
    expect(resolveChatwootOrganizationId(7, map)).toBe('org-1');
    expect(resolveChatwootOrganizationId(99, map)).toBeNull();
    expect(resolveChatwootOrganizationId(undefined, map)).toBeNull();
    expect(resolveChatwootOrganizationId(0, map)).toBeNull();
    expect(resolveChatwootOrganizationId(7, new Map([[7, '  ']]))).toBeNull();
  });
});

describe('classifyChatwootEvent', () => {
  it('separa cliente de atendente/nota interna/sistema', () => {
    expect(classifyChatwootEvent({ event: 'message_created', message_type: 'incoming' })).toBe('inbound-message');
    expect(classifyChatwootEvent({ event: 'message_created', message_type: 'outgoing' })).toBe('agent-message');
    expect(classifyChatwootEvent({ event: 'message_created', message_type: 'outgoing', private: true })).toBe('private-note');
    expect(classifyChatwootEvent({ event: 'message_created', message_type: 'activity' })).toBe('ignore');
    expect(classifyChatwootEvent({ event: 'conversation_typing_on' })).toBe('ignore');
    expect(classifyChatwootEvent({ event: 'conversation_created' })).toBe('conversation-opened');
  });
});

describe('createChatwootMemoryReplayGuard (fallback sem Redis)', () => {
  it('primeiro claim é fresh, reentrega na janela é replay, após TTL volta a fresh', () => {
    const guard = createChatwootMemoryReplayGuard(60_000, 10);
    expect(guard.claim('fp-1', NOW_MS)).toBe('fresh');
    expect(guard.claim('fp-1', NOW_MS + 1_000)).toBe('replay');
    expect(guard.claim('fp-2', NOW_MS + 1_000)).toBe('fresh');
    expect(guard.claim('fp-1', NOW_MS + 60_001)).toBe('fresh');
  });

  it('teto de entradas despeja o claim mais antigo em vez de crescer sem limite', () => {
    const guard = createChatwootMemoryReplayGuard(60_000, 2);
    expect(guard.claim('fp-a', NOW_MS)).toBe('fresh');
    expect(guard.claim('fp-b', NOW_MS)).toBe('fresh');
    expect(guard.claim('fp-c', NOW_MS)).toBe('fresh');
    // fp-a foi despejado pelo teto; fp-c segue protegido na janela.
    expect(guard.claim('fp-c', NOW_MS + 1_000)).toBe('replay');
    expect(guard.claim('fp-a', NOW_MS + 1_000)).toBe('fresh');
  });
});
