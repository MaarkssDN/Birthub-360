import { describe, expect, it } from 'vitest';
import { WorkloadWellbeingService } from '../services/workloadWellbeing.service.js';

/**
 * FIX-AGENDA-50: o bem-estar da agenda comparava/gravava crus
 * organizationId/sellerId — vendedor em variante fullwidth/invisível
 * caía em preferência fantasma com opt-out desligado e recebia
 * recomendação apesar do opt-out voluntário; data/horários fullwidth
 * viravam NaN (carga zerada), exerciseType em variante quebrava e o
 * coletivo contava o mesmo vendedor em grafias distintas (e métrica
 * de outro tenant) para o mínimo de anonimização.
 */
describe('Bem-estar da agenda com artefato de cópia', () => {
  const orgId = 'org-1';
  const sellerId = 'seller-1';
  const events = [
    {
      id: 'evt-1',
      title: 'Demo',
      startTime: '2026-12-20T09:00:00Z',
      endTime: '2026-12-20T10:00:00Z',
      isCommercialMeeting: true,
    },
    {
      id: 'evt-2',
      title: 'Fechamento',
      startTime: '2026-12-20T10:00:00Z',
      endTime: '2026-12-20T11:00:00Z',
      isCommercialMeeting: true,
    },
  ];

  it('opt-out vale para org/vendedor em variante, sem preferência fantasma', () => {
    const service = new WorkloadWellbeingService();
    service.updatePreferences(orgId, sellerId, { optOutWellbeingFeatures: true });

    const pref = service.getOrCreatePreferences('ｏｒｇ-１\ufeff', 'ｓｅｌｌｅｒ-１\u200b');
    expect(pref.organizationId).toBe(orgId);
    expect(pref.sellerId).toBe(sellerId);
    expect(pref.optOutWellbeingFeatures).toBe(true);

    const metrics = service.calculateDailyWorkloadMetrics(orgId, sellerId, '2026-12-20', events);
    expect(service.generateRecommendations('ｏｒｇ-１', 'seller-1\u200b', metrics)).toHaveLength(0);
  });

  it('data e horários fullwidth calculam a carga real', () => {
    const service = new WorkloadWellbeingService();
    const metrics = service.calculateDailyWorkloadMetrics(
      'ｏｒｇ-１\u200b',
      'ｓｅｌｌｅｒ-１',
      '２０２６-１２-２０',
      events.map((event) => ({
        ...event,
        startTime: event.startTime.replace(/[0-9]/g, (d) =>
          String.fromCharCode(d.charCodeAt(0) + 0xfee0),
        ),
        endTime: event.endTime.replace(/[0-9]/g, (d) =>
          String.fromCharCode(d.charCodeAt(0) + 0xfee0),
        ),
      })),
    );

    expect(metrics.organizationId).toBe(orgId);
    expect(metrics.sellerId).toBe(sellerId);
    expect(metrics.date).toBe('2026-12-20');
    expect(metrics.totalMeetingMinutes).toBe(120);
    expect(metrics.backToBackMeetingsCount).toBe(1);
  });

  it('microtreinamento em variante cria e conclui na forma limpa', () => {
    const service = new WorkloadWellbeingService();
    const session = service.createMicroTrainingSession(
      'ｏｒｇ-１',
      'ｓｅｌｌｅｒ-１\u200b',
      'ＶＡＬＵＥ＿ＰＲＯＰＯＳＩＴＩＯＮ＿ＡＬＩＧＮＭＥＮＴ' as never,
      '\u200b\ufeff',
    );

    expect(session.organizationId).toBe(orgId);
    expect(session.sellerId).toBe(sellerId);
    expect(session.exerciseType).toBe('VALUE_PROPOSITION_ALIGNMENT');
    expect(session.objective).toContain('o cliente');

    const completed = service.completeMicroTraining(`${session.trainingId}\u200b`, 'ｏｒｇ-１', 5);
    expect(completed.isCompleted).toBe(true);
  });

  it('coletivo não conta o mesmo vendedor em grafias nem métrica de outro tenant', () => {
    const service = new WorkloadWellbeingService();
    const sameSeller = [
      'seller-1',
      'ｓｅｌｌｅｒ-１',
      'seller-1\u200b',
      'ＳＥＬＬＥＲ-１',
      'seller-1\ufeff',
    ].map((id) => service.calculateDailyWorkloadMetrics(orgId, id, '2026-12-20', events));
    // 'SELLER-1' é outro vendedor (caixa distinta); as demais grafias são o mesmo.
    const report = service.getCollectiveAggregatedWorkload('ｏｒｇ-１\u200b', [
      ...sameSeller,
      service.calculateDailyWorkloadMetrics('org-2', 'seller-9', '2026-12-20', events),
    ]);

    expect(report.organizationId).toBe(orgId);
    expect(report.anonymizedSampleCount).toBe(2);
    expect(report.averageDailyMeetingMinutes).toBe(0);
  });

  it('identidade só-invisível não cria fantasma nem recomenda', () => {
    const service = new WorkloadWellbeingService();
    expect(() => service.getOrCreatePreferences('\u200b\ufeff', sellerId)).toThrow();
    expect(() => service.getOrCreatePreferences(orgId, '\u200b')).toThrow();
    expect(() =>
      service.createMicroTrainingSession(orgId, sellerId, 'INEXISTENTE' as never),
    ).toThrow();

    const metrics = service.calculateDailyWorkloadMetrics(orgId, sellerId, '2026-12-20', events);
    expect(service.generateRecommendations('\u200b', sellerId, metrics)).toHaveLength(0);
  });
});
