import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioRecordingService } from '../audioRecording.service.js';
import { auditCapacitorLeastPrivilegeConfig } from '../../../mobile/plugins/permissionAuditor.js';
import {
  type ApiClientAdapter,
  type FieldMeetingAudioPayload,
  LocalStorageAdapter,
  OfflineSyncService,
} from '../offlineSync.service.js';

function validPayload(overrides: Partial<FieldMeetingAudioPayload> = {}): FieldMeetingAudioPayload {
  const now = new Date().toISOString();
  return {
    title: 'Reunião de campo',
    leadId: 'lead-real-1',
    audioData: 'QUJD',
    audioMimeType: 'audio/webm;codecs=opus',
    audioSizeBytes: 3,
    durationMs: 1000,
    recordedAt: now,
    consentGranted: true,
    consentGrantedAt: now,
    participantNames: ['Maria Silva'],
    consentMethod: 'FIELD_VERBAL_CONSENT',
    textVersion: 'v1.0',
    ...overrides,
  };
}

describe('FIX-VOZ-MOBILE: consentimento como pré-condição da captura', () => {
  it('startRecording sem consentimento é recusado antes do microfone', async () => {
    const service = new AudioRecordingService();
    await expect(service.startRecording({ consentGranted: false })).rejects.toThrow(
      /sem consentimento/,
    );
    expect(service.getState()).toBe('idle');
  });

  it('startRecording com método/versão fora da allowlist é recusado', async () => {
    const service = new AudioRecordingService();
    await expect(
      service.startRecording({ consentGranted: true, consentMethod: 'qualquer' }),
    ).rejects.toThrow(/Método de consentimento/);
    await expect(
      service.startRecording({ consentGranted: true, textVersion: 'v9.9' }),
    ).rejects.toThrow(/Versão do texto/);
  });

  it('hasPermission é fail-closed sem Permissions API', async () => {
    const service = new AudioRecordingService();
    const original = (navigator as any).permissions;
    Object.defineProperty(navigator, 'permissions', { value: undefined, configurable: true });
    try {
      await expect(service.hasPermission()).resolves.toBe(false);
    } finally {
      Object.defineProperty(navigator, 'permissions', { value: original, configurable: true });
    }
  });

  it('auditor de permissões reprova acesso à agenda do aparelho', () => {
    const audit = auditCapacitorLeastPrivilegeConfig(
      '<uses-permission android:name="android.permission.READ_CONTACTS" />',
    );
    expect(audit.compliant).toBe(false);
    expect(audit.unusedPermissionsFound).toContain('READ_CONTACTS');
  });

  it('resumeRecording sem consentimento vigente é recusado', () => {
    const service = new AudioRecordingService();
    expect(() => service.resumeRecording(false)).toThrow(/sem consentimento/);
  });
});

describe('FIX-VOZ-MOBILE: fila offline com escopo de tenant e retenção', () => {
  let apiClient: { request: ReturnType<typeof vi.fn> };
  const services: OfflineSyncService[] = [];

  function makeService(
    options: Partial<ConstructorParameters<typeof OfflineSyncService>[0]> = {},
  ): OfflineSyncService {
    const service = new OfflineSyncService({
      storage: new LocalStorageAdapter(),
      apiClient: apiClient as unknown as ApiClientAdapter,
      autoSync: false,
      ...options,
    });
    services.push(service);
    return service;
  }

  beforeEach(() => {
    window.localStorage.clear();
    apiClient = { request: vi.fn().mockResolvedValue({ id: 'meeting_1' }) };
  });

  afterEach(async () => {
    for (const service of services.splice(0)) {
      await service.clearQueue().catch(() => undefined);
      service.destroy();
    }
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('requireTenantScope: sem escopo vinculado nada enfileira nem sincroniza', async () => {
    const service = makeService({ requireTenantScope: true });
    await service.ready;
    await expect(service.enqueueFieldMeetingAudio(validPayload())).rejects.toThrow(
      /sem escopo de tenant/,
    );
    const result = await service.syncQueue();
    expect(result.succeeded).toBe(0);
    expect(apiClient.request).not.toHaveBeenCalled();
  });

  it('troca de conta isola a fila: item da conta A não sincroniza sob a conta B', async () => {
    const service = makeService({ requireTenantScope: true });
    await service.setTenantScope('org-a:user-a');
    service.setOnlineState(false);
    await service.enqueueFieldMeetingAudio(validPayload());
    expect(service.getQueue()).toHaveLength(1);

    await service.setTenantScope('org-b:user-b');
    expect(service.getQueue()).toHaveLength(0);
    service.setOnlineState(true);
    const resultB = await service.syncQueue();
    expect(resultB.succeeded).toBe(0);
    expect(apiClient.request).not.toHaveBeenCalled();

    await service.setTenantScope('org-a:user-a');
    expect(service.getQueue()).toHaveLength(1);
    const resultA = await service.syncQueue();
    expect(resultA.succeeded).toBe(1);
    expect(apiClient.request).toHaveBeenCalledTimes(1);
  });

  it('item carimbado com outro escopo é recusado na sincronização', async () => {
    const service = makeService({
      tenantId: 'org-a:user-a',
      storageKey: 'fix_voz_quarantine_queue',
      idMapKey: 'fix_voz_quarantine_ids',
    });
    await service.ready;
    service.setOnlineState(false);
    const item = await service.enqueueFieldMeetingAudio(validPayload());
    item.meta = { ...item.meta, tenantScope: 'org-b:user-b' };
    service.setOnlineState(true);

    const result = await service.syncQueue();
    expect(result.succeeded).toBe(0);
    expect(result.failed).toBe(1);
    expect(apiClient.request).not.toHaveBeenCalled();
    expect(service.getQueue()[0]?.status).toBe('failed');
  });

  it('áudio de campo expirado pelo TTL é removido; item recente permanece', async () => {
    const service = makeService({
      storageKey: 'fix_voz_ttl_queue',
      idMapKey: 'fix_voz_ttl_ids',
      queueTtlMs: 60_000,
    });
    await service.ready;
    service.setOnlineState(false);
    const old = await service.enqueueFieldMeetingAudio(validPayload());
    old.timestamp = Date.now() - 120_000;
    await service.enqueueFieldMeetingAudio(validPayload({ title: 'Recente' }));

    // O segundo enqueue já expurga o item expirado (purge no enqueue/load/sync).
    expect(service.purgeExpiredAudioQueue()).toBe(0);
    const queue = service.getQueue();
    expect(queue).toHaveLength(1);
    expect((queue[0].payload as FieldMeetingAudioPayload).title).toBe('Recente');
  });

  it('enqueueFieldMeetingAudio recusa sem lead, sem consentimento e formato inválido', async () => {
    const service = makeService({
      storageKey: 'fix_voz_validation_queue',
      idMapKey: 'fix_voz_validation_ids',
    });
    await service.ready;
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ leadId: undefined })),
    ).rejects.toThrow(/lead vinculado/);
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ consentGranted: false })),
    ).rejects.toThrow(/sem consentimento/);
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ audioMimeType: 'audio/mpeg' })),
    ).rejects.toThrow(/limites\/formato/);
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ consentMethod: 'livre' })),
    ).rejects.toThrow();
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ participantNames: [] })),
    ).rejects.toThrow();
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ durationMs: 200 })),
    ).rejects.toThrow(/limites\/formato/);
    await expect(
      service.enqueueFieldMeetingAudio(validPayload({ meetingNotes: 'x'.repeat(5001) })),
    ).rejects.toThrow(/fora dos limites/);
    expect(service.getQueue()).toHaveLength(0);
  });
});
