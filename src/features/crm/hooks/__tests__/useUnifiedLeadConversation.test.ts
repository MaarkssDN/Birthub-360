import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * Fatia 1 da timeline comercial (Agente 41): verdade do feed unificado — rótulos de
 * todos os tipos produzidos, dedup da ligação de voz (evento nativo do webhook × item
 * de /calls), falha de fonte declarada em vez de silenciosa e loading observável.
 * Dados sintéticos, nenhuma integração real.
 */
const apiGetMock = vi.fn();
vi.mock('../../../../lib/api', () => ({
  api: { get: (...args: unknown[]) => apiGetMock(...args) },
}));

const {
  suppressDuplicatedVoiceEvents,
  timelineItemType,
  timelineTypeLabel,
  useUnifiedLeadConversation,
} = await import('../useUnifiedLeadConversation.js');
const { TIMELINE_EVENT_TYPES, isTimelineEventType } = await import(
  '../../../../shared/types/crm.js'
);

afterEach(() => {
  vi.clearAllMocks();
});

const nativeVoiceEvent = {
  id: 'evt-voz-1',
  title: 'Atividade registrada',
  description: 'SDR de voz ligou para o lead — conversa real.',
  createdAt: '2026-12-13T10:05:00.000Z',
  nativeType: 'activity',
};

describe('timelineTypeLabel / timelineItemType', () => {
  it('rotula em pt-BR todos os tipos que os produtores reais gravam', () => {
    expect(timelineTypeLabel('creation')).toBe('Lead criado');
    expect(timelineTypeLabel('edition')).toBe('Dados atualizados');
    expect(timelineTypeLabel('movement')).toBe('Mudança de etapa');
    expect(timelineTypeLabel('activity')).toBe('Atividade registrada');
    expect(timelineTypeLabel('comment')).toBe('Comentário');
    expect(timelineTypeLabel('generic')).toBe('Evento');
    expect(timelineTypeLabel('conversion')).toBe('Lead convertido em negócio');
    expect(timelineTypeLabel('social_selling')).toBe('Interação social');
    expect(timelineTypeLabel('whatsapp')).toBe('WhatsApp');
    expect(timelineTypeLabel('email')).toBe('E-mail');
  });

  it('contrato fechado: os 10 tipos têm rótulo pt-BR (nenhum cai no type cru)', () => {
    expect(TIMELINE_EVENT_TYPES).toHaveLength(10);
    for (const type of TIMELINE_EVENT_TYPES) {
      expect(isTimelineEventType(type)).toBe(true);
      expect(timelineTypeLabel(type)).not.toBe(type);
      expect(timelineTypeLabel(type).length).toBeGreaterThan(0);
    }
    expect(isTimelineEventType('tipo_futuro')).toBe(false);
  });

  it('tipo desconhecido lê tolerante: rótulo genérico, sem ícone, nunca some', () => {
    expect(timelineTypeLabel('tipo_futuro')).toBe('Evento registrado');
    expect(timelineItemType('tipo_futuro')).toBeUndefined();
  });

  it('conversion e social_selling têm ícone próprio no feed', () => {
    expect(timelineItemType('conversion')).toBe('status_change');
    expect(timelineItemType('social_selling')).toBe('activity');
    expect(timelineItemType('whatsapp')).toBe('whatsapp');
    expect(timelineItemType('email')).toBe('email');
  });
});

describe('suppressDuplicatedVoiceEvents', () => {
  it('suprime o nativo quando há ligação correspondente na janela', () => {
    const callMs = new Date('2026-12-13T10:00:00.000Z').getTime();
    expect(suppressDuplicatedVoiceEvents([nativeVoiceEvent], [callMs])).toEqual([]);
  });

  it('sem ligação buscada (fonte falha ou vazia), o nativo permanece', () => {
    expect(suppressDuplicatedVoiceEvents([nativeVoiceEvent], [])).toEqual([nativeVoiceEvent]);
  });

  it('ligação fora da janela não suprime o nativo', () => {
    const farMs = new Date('2026-12-13T12:00:00.000Z').getTime();
    expect(suppressDuplicatedVoiceEvents([nativeVoiceEvent], [farMs])).toEqual([
      nativeVoiceEvent,
    ]);
  });

  it('evento com opt-out nunca é suprimido', () => {
    const optOut = {
      ...nativeVoiceEvent,
      description:
        'SDR de voz ligou para o lead — conversa real. O lead pediu para não receber mais ligações; número bloqueado.',
    };
    const callMs = new Date('2026-12-13T10:00:00.000Z').getTime();
    expect(suppressDuplicatedVoiceEvents([optOut], [callMs])).toEqual([optOut]);
  });

  it('pareamento é 1 para 1: duas ligações, dois nativos, nenhum sobra duplicado', () => {
    const second = {
      ...nativeVoiceEvent,
      id: 'evt-voz-2',
      createdAt: '2026-12-13T11:05:00.000Z',
    };
    const calls = [
      new Date('2026-12-13T10:00:00.000Z').getTime(),
      new Date('2026-12-13T11:00:00.000Z').getTime(),
    ];
    expect(suppressDuplicatedVoiceEvents([nativeVoiceEvent, second], calls)).toEqual([]);
    // Uma ligação só suprime um nativo — o outro continua visível.
    expect(suppressDuplicatedVoiceEvents([nativeVoiceEvent, second], [calls[0]])).toEqual([
      second,
    ]);
  });

  it('duas ligações reais próximas casam cada uma com seu nativo (R1 do G4)', () => {
    // Nativos às 10:04 e 10:09, ligações às 10:00 e 10:07 — janelas sobrepostas.
    const second = {
      ...nativeVoiceEvent,
      id: 'evt-voz-2',
      createdAt: '2026-12-13T10:09:00.000Z',
    };
    const first = { ...nativeVoiceEvent, createdAt: '2026-12-13T10:04:00.000Z' };
    const calls = [
      new Date('2026-12-13T10:00:00.000Z').getTime(),
      new Date('2026-12-13T10:07:00.000Z').getTime(),
    ];
    expect(suppressDuplicatedVoiceEvents([first, second], calls)).toEqual([]);
  });

  it('pareamento cronológico não rouba a ligação do vizinho (borda da janela)', () => {
    // Nativo A 10:29 alcança as duas ligações (10:00 a 29min, 10:35 a 6min);
    // nativo B 10:36 só alcança a das 10:35. Parear pelo "mais próximo" daria a
    // das 10:35 para A e B sobraria duplicado — o cronológico casa os dois.
    const a = { ...nativeVoiceEvent, id: 'evt-a', createdAt: '2026-12-13T10:29:00.000Z' };
    const b = { ...nativeVoiceEvent, id: 'evt-b', createdAt: '2026-12-13T10:36:00.000Z' };
    const calls = [
      new Date('2026-12-13T10:00:00.000Z').getTime(),
      new Date('2026-12-13T10:35:00.000Z').getTime(),
    ];
    expect(suppressDuplicatedVoiceEvents([a, b], calls)).toEqual([]);
    // Ordem de entrada invertida (feed vem desc) não muda o resultado.
    expect(suppressDuplicatedVoiceEvents([b, a], calls)).toEqual([]);
  });

  it('atividade que não é de voz não é tocada', () => {
    const activity = {
      id: 'evt-ativ',
      title: 'Atividade registrada',
      description: "Atividade 'Reunião' agendada para 14/12/2026",
      createdAt: '2026-12-13T10:05:00.000Z',
      nativeType: 'activity',
    };
    const callMs = new Date('2026-12-13T10:00:00.000Z').getTime();
    expect(suppressDuplicatedVoiceEvents([activity], [callMs])).toEqual([activity]);
  });
});

describe('useUnifiedLeadConversation', () => {
  it('mescla nativo + canais ordenado desc e deduplica a ligação de voz', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/whatsapp/')) {
        return Promise.resolve([
          {
            id: 'wa1',
            direction: 'inbound',
            body: 'Olá',
            receivedAt: '2026-12-13T09:00:00.000Z',
          },
        ]);
      }
      if (url.startsWith('/api/integrations/email/')) return Promise.resolve([]);
      return Promise.resolve({
        calls: [
          {
            id: 'call1',
            outcome: 'completed',
            durationSeconds: 120,
            summary: 'Conversa boa',
            createdAt: '2026-12-13T10:00:00.000Z',
          },
        ],
      });
    });

    const { result } = renderHook(() =>
      useUnifiedLeadConversation('lead-sintetico', [nativeVoiceEvent]),
    );
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.failedSources).toEqual([]);
    // 1 ligação = 1 item (o de voz), sem o par nativo duplicado; WhatsApp antes.
    expect(result.current.items.map((item) => item.id)).toEqual(['call-call1', 'wa-wa1']);
    expect(result.current.items[0].title).toBe('Ligação — conversa real');
  });

  it('falha de fonte é declarada e não esconde as outras nem o nativo', async () => {
    apiGetMock.mockImplementation((url: string) => {
      if (url.startsWith('/api/whatsapp/')) return Promise.reject(new Error('indisponível'));
      if (url.startsWith('/api/integrations/email/')) return Promise.resolve([]);
      return Promise.reject(new Error('indisponível'));
    });

    const { result } = renderHook(() =>
      useUnifiedLeadConversation('lead-sintetico', [nativeVoiceEvent]),
    );
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.failedSources).toEqual(['whatsapp', 'voice']);
    // Voz falhou: o evento nativo da ligação continua no feed (não é suprimido).
    expect(result.current.items.map((item) => item.id)).toEqual(['evt-voz-1']);
  });

  it('sem leadId não busca nada e não fica em loading', () => {
    const { result } = renderHook(() => useUnifiedLeadConversation('', []));
    expect(result.current.loading).toBe(false);
    expect(result.current.items).toEqual([]);
    expect(apiGetMock).not.toHaveBeenCalled();
  });
});
