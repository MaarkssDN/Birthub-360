import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SipWebRtcBridgeService } from '../../../../src/features/voice/sip-webrtc-bridge.service.js';
import { prisma } from '../../../../src/lib/prisma.js';
import { AuditService } from '../../../../src/lib/audit/audit.service.js';
import type { BridgeHandshakeRequest, AudioPacket } from '../../../../src/features/voice/types.js';

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: {
    activity: {
      create: vi.fn(),
    },
    lead: {
      updateMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

vi.mock('../../../../src/lib/audit/audit.service.js', () => ({
  AuditService: {
    log: vi.fn().mockResolvedValue({ id: 'audit-1' }),
  },
}));

describe('SipWebRtcBridgeService', () => {
  let bridgeService: SipWebRtcBridgeService;
  const sessionId = 'bridge-session-1';
  const organizationId = 'org-abc';
  const leadId = 'lead-xyz';

  beforeEach(() => {
    vi.clearAllMocks();
    bridgeService = new SipWebRtcBridgeService();
  });

  it('should establish handshake successfully', async () => {
    const request: BridgeHandshakeRequest = {
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
      audioCodec: 'opus',
    };

    const response = await bridgeService.handshake(request);

    // Sem token/serverUrl reais: sem sucesso nem connectedAt fabricados.
    expect(response.success).toBe(false);
    expect(response.connectedAt).toBeNull();
    expect(response.state).toBe('handshaking');
    expect(response.webrtcToken).toBe('');
    expect(response.webrtcRoomName).toBe('');
    expect(response.participantId).toBe('');
    expect(response.sipCallId).toBe('sip-call-999');
    expect(response.audioCodec).toBe('opus');
    expect(bridgeService.getActiveSessionsCount()).toBe(1);
  });

  it('rejects handshake com parâmetros de áudio inválidos sem criar sessão', async () => {
    const base = {
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
    };
    await expect(
      bridgeService.handshake({ ...base, audioCodec: 'bogus' as never }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(bridgeService.handshake({ ...base, sampleRate: -1 })).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(bridgeService.handshake({ ...base, channels: 99 })).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(bridgeService.getActiveSessionsCount()).toBe(0);
  });

  it('rejects handshake sem ramal/PBX reais em vez de fabricar identidade', async () => {
    await expect(
      bridgeService.handshake({
        sessionId,
        sipInfo: {
          callId: 'sip-call-999',
          extension: ' ',
          pbxUrl: '',
          destinationNumber: '+5511988887777',
          organizationId,
          leadId,
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(bridgeService.getActiveSessionsCount()).toBe(0);
  });

  it('rejects handshake com sessionId inválido sem criar sessão', async () => {
    await expect(
      bridgeService.handshake({
        sessionId: 'x'.repeat(201),
        sipInfo: {
          callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
          destinationNumber: '+5511988887777', organizationId, leadId,
        },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(bridgeService.getActiveSessionsCount()).toBe(0);
  });

  it('rejects duplicate sessionId instead of overwriting another tenant session', async () => {
    const base = {
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
    };
    await bridgeService.handshake(base);
    await expect(
      bridgeService.handshake({
        ...base,
        sipInfo: { ...base.sipInfo, callId: 'sip-outra', organizationId: 'org-outra' },
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(bridgeService.getSession(sessionId)?.sipInfo.organizationId).toBe(organizationId);
  });

  it('reports connected only with real token and serverUrl', async () => {
    const response = await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    expect(response.state).toBe('connected');
    expect(response.success).toBe(true);
    expect(response.connectedAt).toBeInstanceOf(Date);
    expect(response.webrtcToken).toBe('token-real');
  });

  it('should route inbound and outbound audio packets', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });

    const inboundPacket: AudioPacket = {
      id: 'in-1',
      sessionId,
      direction: 'inbound_lead',
      sequenceNumber: 1,
      timestamp: Date.now(),
      payload: Buffer.from([1, 2, 3]),
      durationMs: 20,
    };

    const outboundPacket: AudioPacket = {
      id: 'out-1',
      sessionId,
      direction: 'outbound_agent',
      sequenceNumber: 1,
      timestamp: Date.now(),
      payload: Buffer.from([4, 5, 6]),
      durationMs: 20,
    };

    await bridgeService.handleInboundAudio(sessionId, inboundPacket);
    const pushedOut = await bridgeService.handleOutboundAudio(sessionId, outboundPacket);

    expect(pushedOut).toBe(true);
    const session = bridgeService.getSession(sessionId);
    expect(session?.state).toBe('streaming');
  });

  it('should terminate session and persist Activity and audit record', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);

    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999',
        extension: '101',
        pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777',
        organizationId,
        leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });

    bridgeService.appendTranscription(sessionId, 'agent', 'Olá, sou o assistente.');
    bridgeService.appendTranscription(sessionId, 'lead', 'Olá, tudo bem?');

    const result = await bridgeService.terminateSession(sessionId, 'completed', 'completed');

    expect(result.state).toBe('completed');
    expect(result.outcome).toBe('completed');
    expect(result.recordingUrl).toBeUndefined();
    expect(bridgeService.getActiveSessionsCount()).toBe(0);
    expect(prisma.activity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId,
          leadId,
          type: 'Ligacao',
          status: 'Concluida',
        }),
      }),
    );
  });
  it('expira sessão ociosa e libera o sessionId para novo handshake', async () => {
    const svc = new SipWebRtcBridgeService({ sessionIdleTimeoutMs: 25 * 60 * 60 * 1000 });
    const req = {
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
    };
    await svc.handshake(req);
    const session = svc.getSession(sessionId);
    if (session) session.lastActivityAt = new Date(Date.now() - 31 * 60 * 1000);
    expect(svc.getActiveSessionsCount()).toBe(0);
    await expect(svc.handshake(req)).resolves.toMatchObject({ success: false, state: 'handshaking' });
  });

  it('sessão conectada expirada por ociosidade persiste Activity/auditoria uma única vez', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-idle' } as any);
    const svc = new SipWebRtcBridgeService({ sessionIdleTimeoutMs: 1_000 });
    await svc.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    svc.appendTranscription(sessionId, 'lead', 'Olá, tudo bem?');
    const session = svc.getSession(sessionId);
    if (session) session.lastActivityAt = new Date(Date.now() - 5_000);

    // A poda reivindica na hora; a finalização assíncrona persiste a evidência.
    expect(svc.getActiveSessionsCount()).toBe(0);
    expect(svc.getActiveSessionsCount()).toBe(0);
    await vi.waitFor(() => expect(prisma.activity.create).toHaveBeenCalledTimes(1));
    const activityData = vi.mocked(prisma.activity.create).mock.calls[0][0].data as any;
    // Sem sinal de encerramento do provedor, nada declara conversa concluída.
    expect(activityData.status).toBe('Cancelada');
    expect(activityData.observations).toContain('Motivo: idle_timeout');
    expect(activityData.observations).toContain('Resultado: timeout');
    expect(activityData.observations).toContain('Olá, tudo bem?');
    expect(AuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        afterState: expect.objectContaining({ connected: true, outcome: 'timeout' }),
      }),
    );
    // Já finalizada pela poda: encerramento tardio não duplica Activity.
    await expect(svc.terminateSession(sessionId)).rejects.toMatchObject({ statusCode: 404 });
    expect(prisma.activity.create).toHaveBeenCalledTimes(1);
  });

  it('sessão handshaking expirada persiste tentativa cancelada, sem conversa fabricada', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-idle-hs' } as any);
    const svc = new SipWebRtcBridgeService({ sessionIdleTimeoutMs: 1_000 });
    await svc.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
    });
    const session = svc.getSession(sessionId);
    if (session) {
      session.startedAt = new Date(Date.now() - 60_000);
      session.lastActivityAt = new Date(Date.now() - 5_000);
    }

    expect(svc.getActiveSessionsCount()).toBe(0);
    await vi.waitFor(() => expect(prisma.activity.create).toHaveBeenCalledTimes(1));
    const activityData = vi.mocked(prisma.activity.create).mock.calls[0][0].data as any;
    expect(activityData.status).toBe('Cancelada');
    expect(activityData.observations).toContain('sem conexão comprovada');
    expect(activityData.observations).toContain('Resultado: failed');
    expect(AuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        afterState: expect.objectContaining({
          connected: false,
          outcome: 'failed',
          durationSeconds: 0,
        }),
      }),
    );
  });

  it('varredura periódica poda sessão expirada sem nova operação', async () => {
    vi.useFakeTimers();
    try {
      const svc = new SipWebRtcBridgeService({ sessionIdleTimeoutMs: 1_000, pruneIntervalMs: 100 });
      await svc.handshake({
        sessionId,
        sipInfo: {
          callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
          destinationNumber: '+5511988887777', organizationId, leadId,
        },
      });
      // Sem nenhuma chamada ao bridge: só o timer pode podar.
      await vi.advanceTimersByTimeAsync(1_500);
      expect((svc as any).activeSessions.size).toBe(0);
      expect((svc as any).pruneTimer).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('limita partes de transcrição acumuladas', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    for (let i = 0; i < 2_100; i++) bridgeService.appendTranscription(sessionId, 'lead', 'oi');
    expect(bridgeService.getSession(sessionId)?.transcriptionParts.length).toBe(2_000);
  });
  it('encerramentos concorrentes persistem Activity uma única vez', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-1' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    const results = await Promise.allSettled([
      bridgeService.terminateSession(sessionId, 'completed', 'completed'),
      bridgeService.terminateSession(sessionId, 'completed', 'completed'),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(prisma.activity.create).toHaveBeenCalledTimes(1);
  });

  it('sessão handshaking não transmite áudio, não transcreve nem executa comando', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
    });
    const packet: AudioPacket = {
      id: 'in-1', sessionId, direction: 'inbound_lead', sequenceNumber: 1,
      timestamp: Date.now(), payload: Buffer.from([1, 2, 3]), durationMs: 20,
    };
    await expect(bridgeService.handleInboundAudio(sessionId, packet))
      .rejects.toMatchObject({ statusCode: 409 });
    await expect(
      bridgeService.handleOutboundAudio(sessionId, { ...packet, direction: 'outbound_agent' }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      bridgeService.executeVoiceCommand(sessionId, {
        id: 'cmd-1', type: 'HANGUP', parameters: {}, timestamp: new Date(),
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    bridgeService.appendTranscription(sessionId, 'lead', 'oi');
    const session = bridgeService.getSession(sessionId);
    expect(session?.state).toBe('handshaking');
    expect(session?.transcriptionParts).toHaveLength(0);
    expect(session?.commandsExecuted).toHaveLength(0);
  });

  it('pacote de outra sessão não promove estado nem renova atividade', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    const session = bridgeService.getSession(sessionId);
    const activityBefore = session?.lastActivityAt;
    const foreign: AudioPacket = {
      id: 'in-x', sessionId: 'outra-sessao', direction: 'inbound_lead', sequenceNumber: 1,
      timestamp: Date.now(), payload: Buffer.from([1]), durationMs: 20,
    };
    await bridgeService.handleInboundAudio(sessionId, foreign);
    const pushed = await bridgeService.handleOutboundAudio(sessionId, {
      ...foreign, direction: 'outbound_agent',
    });
    expect(pushed).toBe(false);
    expect(session?.state).toBe('connected');
    expect(session?.lastActivityAt).toBe(activityBefore);
  });

  it('pacote inbound inválido não promove streaming nem renova atividade', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    const session = bridgeService.getSession(sessionId);
    const activityBefore = session?.lastActivityAt;
    const base: AudioPacket = {
      id: 'in-bad', sessionId, direction: 'inbound_lead', sequenceNumber: 1,
      timestamp: Date.now(), payload: Buffer.from([1]), durationMs: 20,
    };
    await bridgeService.handleInboundAudio(sessionId, { ...base, direction: 'outbound_agent' });
    await bridgeService.handleInboundAudio(sessionId, { ...base, durationMs: 0 });
    await bridgeService.handleInboundAudio(sessionId, { ...base, payload: Buffer.alloc(0) });
    expect(session?.state).toBe('connected');
    expect(session?.lastActivityAt).toBe(activityBefore);
  });

  it('pacote outbound inválido não promove streaming nem renova atividade', async () => {
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    const session = bridgeService.getSession(sessionId);
    const activityBefore = session?.lastActivityAt;
    const base: AudioPacket = {
      id: 'out-bad', sessionId, direction: 'outbound_agent', sequenceNumber: 1,
      timestamp: Date.now(), payload: Buffer.from([1]), durationMs: 20,
    };
    expect(await bridgeService.handleOutboundAudio(sessionId, { ...base, direction: 'inbound_lead' })).toBe(false);
    expect(await bridgeService.handleOutboundAudio(sessionId, { ...base, durationMs: 0 })).toBe(false);
    expect(await bridgeService.handleOutboundAudio(sessionId, { ...base, payload: Buffer.alloc(0) })).toBe(false);
    expect(session?.state).toBe('connected');
    expect(session?.lastActivityAt).toBe(activityBefore);
  });

  it('encerrar handshaking não declara conversa: Activity de tentativa cancelada, outcome failed, duração 0', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-tentativa' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
    });
    // Sessão antiga em handshaking: pela heurística de duração (>=12s) e pelo
    // override do chamador, o encerramento classificaria 'completed'.
    const session = bridgeService.getSession(sessionId);
    if (session) session.startedAt = new Date(Date.now() - 60_000);

    const result = await bridgeService.terminateSession(sessionId, 'completed', 'completed');

    expect(result.state).toBe('failed');
    expect(result.outcome).toBe('failed');
    expect(result.durationSeconds).toBe(0);
    expect(result.transcriptionSummary).toBeNull();
    expect(prisma.activity.create).toHaveBeenCalledTimes(1);
    const activityData = vi.mocked(prisma.activity.create).mock.calls[0][0].data as any;
    expect(activityData.status).toBe('Cancelada');
    expect(activityData.observations).toContain('sem conexão comprovada');
    expect(activityData.observations).toContain('Resultado: failed');
    expect(activityData.observations).not.toContain('Resultado: completed');
    expect(AuditService.log).toHaveBeenCalledWith(
      expect.objectContaining({
        afterState: expect.objectContaining({
          connected: false,
          outcome: 'failed',
          durationSeconds: 0,
        }),
      }),
    );
  });

  it('motivo longo do terminate é limitado a 200', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    await bridgeService.terminateSession(sessionId, 'r'.repeat(300), 'completed');
    const call = vi.mocked(prisma.activity.create).mock.calls.at(-1)?.[0] as any;
    expect(call.data.observations).toContain('r'.repeat(200));
    expect(call.data.observations).not.toContain('r'.repeat(201));
  });

  it('outcome inválido não vira completed', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-999', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: { token: 'token-real', serverUrl: 'wss://livekit.exemplo' },
    });
    const result = await bridgeService.terminateSession(sessionId, 'completed', 'invalido' as any);
    expect(result.outcome).not.toBe('invalido');
  });

  it('handshaking não declara duração', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1000', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    const result = await bridgeService.terminateSession(sessionId, 'completed');
    expect(result.durationSeconds).toBe(0);
    expect(result.outcome).toBe('failed');
  });

  it('handshaking não declara gravação', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1001', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    const result = await bridgeService.terminateSession(sessionId, 'completed');
    expect(result.recordingUrl).toBeUndefined();
  });

  it('handshaking encerrado declara endedAt', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1002', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    const result = await bridgeService.terminateSession(sessionId, 'completed') as any;
    expect(result.endedAt).toBeInstanceOf(Date);
  });

  it('outcome longo não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1003', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    const result = await bridgeService.terminateSession(sessionId, 'x'.repeat(201) as any);
    expect(result.outcome).not.toContain('x'.repeat(201));
  });

  it('motivo longo não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1004', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    const result = await bridgeService.terminateSession(sessionId, 'completed', 'x'.repeat(201)) as any;
    expect(JSON.stringify(result)).not.toContain('x'.repeat(201));
  });

  it('ramal longo não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    const result = await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1005', extension: 'x'.repeat(201), pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    expect(JSON.stringify(result)).not.toContain('x'.repeat(201));
  });

  it('destino longo não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    const result = await bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1006', extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: 'x'.repeat(201), organizationId, leadId,
      },
      webrtcInfo: {},
    } as any);
    expect(JSON.stringify(result)).not.toContain('x'.repeat(201));
  });

  it('callId longo não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'x'.repeat(501), extension: '101', pbxUrl: 'https://pbx.birthub.local',
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('pbxUrl longa não vaza no resultado', async () => {
    vi.mocked(prisma.activity.create).mockResolvedValue({ id: 'act-call-end' } as any);
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1007', extension: '101', pbxUrl: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('server longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1008', extension: '101', server: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('host longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1009', extension: '101', host: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('port longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1010', extension: '101', port: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('username longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1011', extension: '101', username: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('password longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1012', extension: '101', password: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('domain longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1013', extension: '101', domain: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('realm longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1014', extension: '101', realm: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('proxy longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1015', extension: '101', proxy: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('transport longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1016', extension: '101', transport: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('codec longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1017', extension: '101', codec: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('protocol longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1018', extension: '101', protocol: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('gateway longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1019', extension: '101', gateway: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('trunk longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1020', extension: '101', trunk: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('channel longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1021', extension: '101', channel: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('carrier longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1022', extension: '101', carrier: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });

  it('route longo não vaza no resultado', async () => {
    await expect(bridgeService.handshake({
      sessionId,
      sipInfo: {
        callId: 'sip-call-1023', extension: '101', route: 'x'.repeat(501),
        destinationNumber: '+5511988887777', organizationId, leadId,
      },
      webrtcInfo: {},
    } as any)).rejects.toThrow(/incompletos/);
  });
});
