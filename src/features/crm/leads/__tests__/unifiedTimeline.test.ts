import { describe, expect, it } from 'vitest';
import {
  type ChannelEventInput,
  buildUnifiedTimeline,
} from '../unifiedTimeline.js';

const NOW = new Date('2027-01-02T15:00:00Z');

function event(overrides: Partial<ChannelEventInput> = {}): ChannelEventInput {
  return {
    source: 'whatsapp',
    externalId: 'w1',
    tenantId: 'tenant-1',
    leadId: 'lead-1',
    channel: 'WHATSAPP',
    direction: 'in',
    summary: 'Cliente pediu proposta',
    occurredAt: new Date('2027-01-02T13:00:00Z'),
    ...overrides,
  };
}

function build(events: ChannelEventInput[]) {
  return buildUnifiedTimeline({
    tenantId: 'tenant-1',
    leadId: 'lead-1',
    events,
    now: NOW,
  });
}

describe('[45 · Otto] N23 timeline unificada do cliente', () => {
  it('mescla canais numa linha só, do mais recente ao mais antigo, com rótulo pt-BR', () => {
    const timeline = build([
      event({ occurredAt: new Date('2027-01-01T13:00:00Z') }),
      event({
        source: 'gmail',
        externalId: 'e1',
        channel: 'EMAIL',
        direction: 'out',
        summary: 'Proposta enviada',
        occurredAt: new Date('2027-01-02T14:00:00Z'),
      }),
      event({
        source: 'voice',
        externalId: 'c1',
        channel: 'CALL',
        direction: 'out',
        summary: 'Ligação de 6 min',
        occurredAt: new Date('2027-01-02T12:00:00Z'),
      }),
    ]);
    expect(timeline.events.map((e) => e.id)).toEqual([
      'gmail:e1',
      'voice:c1',
      'whatsapp:w1',
    ]);
    expect(timeline.events.map((e) => e.channelLabel)).toEqual([
      'E-mail',
      'Ligação',
      'WhatsApp',
    ]);
    expect(timeline.countsByChannel).toMatchObject({
      EMAIL: 1,
      CALL: 1,
      WHATSAPP: 1,
      MEETING: 0,
    });
  });

  it('deduplica webhook + sync do mesmo evento e conta a repetição', () => {
    const timeline = build([event(), event(), event({ source: ' WhatsApp ' })]);
    expect(timeline.events).toHaveLength(1);
    expect(timeline.duplicatesDropped).toBe(2);
  });

  it('evento de outro tenant ou lead falha visível, não entra disfarçado', () => {
    expect(() => build([event({ tenantId: 'tenant-2' })])).toThrow(/outro tenant/);
    expect(() => build([event({ leadId: 'lead-2' })])).toThrow(/outro tenant/);
  });

  it('reunião futura vira próximo compromisso, fora do histórico', () => {
    const timeline = build([
      event(),
      event({
        source: 'agenda',
        externalId: 'm1',
        channel: 'MEETING',
        direction: 'system',
        summary: 'Reunião de fechamento',
        occurredAt: NOW,
        scheduledFor: new Date('2027-01-05T17:00:00Z'),
      }),
      event({
        source: 'agenda',
        externalId: 't1',
        channel: 'TASK',
        direction: 'system',
        summary: 'Enviar contrato',
        occurredAt: NOW,
        scheduledFor: new Date('2027-01-03T17:00:00Z'),
      }),
    ]);
    expect(timeline.events.map((e) => e.id)).toEqual(['whatsapp:w1']);
    expect(timeline.nextCommitment?.id).toBe('agenda:t1');
  });

  it('última interação ignora nota/etapa interna e mede os dias', () => {
    const timeline = build([
      event({ occurredAt: new Date('2026-12-30T15:00:00Z') }),
      event({
        source: 'crm',
        externalId: 's1',
        channel: 'STAGE_CHANGE',
        direction: 'system',
        summary: 'Etapa: proposta',
        occurredAt: new Date('2027-01-02T14:00:00Z'),
      }),
    ]);
    expect(timeline.lastInteractionAt?.toISOString()).toBe(
      '2026-12-30T15:00:00.000Z',
    );
    expect(timeline.daysSinceLastInteraction).toBe(3);
  });

  it('agrupa por dia civil de São Paulo, não pelo dia UTC', () => {
    const timeline = build([
      // 2027-01-02T01:30Z ainda é 2027-01-01 22:30 em São Paulo.
      event({ occurredAt: new Date('2027-01-02T01:30:00Z') }),
      event({
        externalId: 'w2',
        occurredAt: new Date('2027-01-02T13:00:00Z'),
      }),
    ]);
    expect(timeline.days.map((d) => d.day)).toEqual(['2027-01-02', '2027-01-01']);
  });

  it('rejeita entrada inválida sem inventar evento', () => {
    expect(() => build([event({ externalId: ' ' })])).toThrow(/fonte\/id/);
    expect(() => build([event({ summary: ' ' })])).toThrow(/resumo/);
    expect(() =>
      build([event({ occurredAt: new Date('inválida') })]),
    ).toThrow(/occurredAt/);
    expect(() =>
      buildUnifiedTimeline({ tenantId: '', leadId: 'lead-1', events: [] }),
    ).toThrow(/obrigatórios/);
  });

  it('vazio é vazio: sem interação nem compromisso inventados', () => {
    const timeline = build([]);
    expect(timeline.events).toEqual([]);
    expect(timeline.lastInteractionAt).toBeNull();
    expect(timeline.daysSinceLastInteraction).toBeNull();
    expect(timeline.nextCommitment).toBeNull();
  });
});
