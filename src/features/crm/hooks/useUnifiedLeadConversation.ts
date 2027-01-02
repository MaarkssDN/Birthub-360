import { useEffect, useState } from 'react';
import type { TimelineItem } from '../../../components/ui/Timeline.js';
import { api } from '../../../lib/api.js';
import { isTimelineEventType, type TimelineEventType } from '../../../shared/types/crm.js';

/**
 * Central unificada de conversas (item #18 do roadmap comercial) — mescla, num único feed
 * cronológico, os eventos nativos do CRM (`lead.timeline`, já resolvidos pelo chamador em
 * `TimelineItem[]`) com WhatsApp, e-mail e ligações de voz, cada um buscado por `leadId` na sua
 * própria integração (`GET /api/whatsapp/messages`, `GET /api/integrations/email/messages`,
 * `GET /api/integrations/birth-voice/calls`). Não substitui `WhatsAppChatPanel` (que continua
 * sendo o lugar de ENVIAR mensagem) nem `VoiceCallActivity` (feed geral, todos os leads) — aqui é
 * só leitura, um resumo por item, igual ao resto da timeline.
 *
 * Três chamadas independentes (mesmo raciocínio de `LeadCopilotoPanel`): a falha de uma fonte
 * nunca esconde as outras nem quebra o resto do drawer — mas também não é silenciosa: a fonte
 * que falhou volta em `failedSources` para o drawer avisar, em vez de a ausência de itens ser
 * lida como "nenhum evento" (Fatia 1 da timeline comercial, Agente 41).
 */

interface WhatsAppMessageRow {
  id: string;
  direction: 'inbound' | 'outbound';
  body: string | null;
  receivedAt: string;
}

interface EmailMessageRow {
  id: string;
  direction: 'inbound' | 'outbound';
  subject: string | null;
  body: string | null;
  receivedAt: string;
}

type CallOutcome =
  | 'completed'
  | 'voicemail'
  | 'no-answer'
  | 'busy'
  | 'invalid-number'
  | 'failed'
  | 'cancelled'
  | 'timeout'
  | 'unknown';

interface VoiceCallRow {
  id: string;
  outcome: CallOutcome;
  durationSeconds: number;
  summary: string | null;
  createdAt: string;
}

/** Mesmos rótulos de `VoiceCallActivity.tsx` (`OUTCOME_LABEL`) — não exportado de lá (é um
 * componente, não um módulo compartilhado), então redeclarado aqui, mesmo padrão já usado em
 * `LeadCopilotoPanel.tsx` (`SENTIMENT_BADGE_VARIANT`) para um mapa pequeno e local. */
const CALL_OUTCOME_LABEL: Record<CallOutcome, string> = {
  completed: 'conversa real',
  voicemail: 'caixa postal',
  'no-answer': 'não atendeu',
  busy: 'ocupado',
  'invalid-number': 'número inválido',
  failed: 'falha',
  cancelled: 'cancelada',
  timeout: 'tempo esgotado',
  unknown: 'desconhecido',
};

function truncate(text: string, max = 160): string {
  const trimmed = text.trim();
  return trimmed.length > max ? `${trimmed.slice(0, max)}…` : trimmed;
}

interface SortableItem {
  sortAt: number;
  item: TimelineItem;
}

export interface RawTimelineEvent {
  id: string;
  title: string;
  description?: string;
  createdAt: string;
  type?: TimelineItem['type'];
  /** `TimelineEvent.type` cru do backend (ex.: 'activity', 'conversion') — usado para
   * identificar o evento nativo de ligação de voz na deduplicação do feed. */
  nativeType?: string;
}

export type ConversationSource = 'whatsapp' | 'email' | 'voice';

/**
 * Rótulos pt-BR de todos os `TimelineEvent.type` do contrato fechado
 * (`TIMELINE_EVENT_TYPES`, Fatia 3): creation/edition/movement
 * (PrismaLeadRepository), activity (atividades e webhooks de voz), comment
 * (notas), generic (qualificação IA na fila), conversion
 * (PrismaCrm360Repository), social_selling (socialInteraction.service) e
 * whatsapp/email (cadência/canais). Os mapas são exaustivos por tipo
 * (`Record<TimelineEventType, …>`): registrar tipo novo no contrato sem
 * rótulo/ícone aqui quebra a compilação, em vez de cair no fallback cru.
 * Leitura segue tolerante: valor desconhecido (legado/produtor futuro)
 * renderiza como "Evento registrado", sem ícone próprio, nunca some do feed.
 */
const TIMELINE_TYPE_LABELS: Record<TimelineEventType, string> = {
  creation: 'Lead criado',
  edition: 'Dados atualizados',
  movement: 'Mudança de etapa',
  activity: 'Atividade registrada',
  comment: 'Comentário',
  generic: 'Evento',
  conversion: 'Lead convertido em negócio',
  social_selling: 'Interação social',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
};

const TIMELINE_ITEM_TYPE: Record<TimelineEventType, TimelineItem['type'] | undefined> = {
  creation: undefined,
  edition: undefined,
  movement: 'status_change',
  activity: 'activity',
  comment: 'note',
  generic: undefined,
  conversion: 'status_change',
  social_selling: 'activity',
  whatsapp: 'whatsapp',
  email: 'email',
};

export function timelineTypeLabel(nativeType: string): string {
  return isTimelineEventType(nativeType) ? TIMELINE_TYPE_LABELS[nativeType] : 'Evento registrado';
}

export function timelineItemType(nativeType: string): TimelineItem['type'] | undefined {
  return isTimelineEventType(nativeType) ? TIMELINE_ITEM_TYPE[nativeType] : undefined;
}

/**
 * O webhook de voz grava um evento nativo `activity` ("SDR de voz ligou para o lead — …",
 * birthVoice.webhook.ts / voiceResult.webhook.ts) E este hook busca a mesma ligação em
 * `/birth-voice/calls`: sem dedup, cada ligação entra duas vezes no feed. A regra suprime
 * o nativo quando existe ligação correspondente na janela (pareamento 1 para 1 em ordem
 * cronológica, consumindo a ligação mais antiga que cabe na janela — parear pelo "mais
 * próximo" roubaria a ligação de um nativo vizinho quando duas ligações reais caem
 * próximas, deixando um duplicado no feed; ressalva R1 do G4 do Silas). Se a fonte de
 * voz falhar, nada é suprimido — o nativo é o registro
 * que resta. Evento com opt-out nunca é suprimido: é ele que explica ao SDR humano por
 * que o lead parou de ser discado, e o item de voz não carrega essa informação.
 */
const VOICE_NATIVE_PREFIX = 'SDR de voz ligou para o lead';
const VOICE_OPT_OUT_MARKER = 'não receber mais ligações';
const VOICE_DEDUP_WINDOW_MS = 30 * 60 * 1000;

export function suppressDuplicatedVoiceEvents(
  nativeEvents: RawTimelineEvent[],
  callTimesMs: number[],
): RawTimelineEvent[] {
  if (callTimesMs.length === 0) return nativeEvents;
  const isVoiceNative = (event: RawTimelineEvent) =>
    event.nativeType === 'activity' &&
    (event.description ?? '').startsWith(VOICE_NATIVE_PREFIX) &&
    !(event.description ?? '').includes(VOICE_OPT_OUT_MARKER);
  // Pareamento em ordem cronológica: cada nativo (do mais antigo ao mais novo) consome
  // a ligação mais antiga ainda livre dentro da janela. É o pareamento que maximiza
  // casamentos em pontos numa linha com tolerância fixa — duas ligações reais próximas
  // casam cada uma com seu nativo, sem roubo entre vizinhos.
  const unmatchedCalls = [...callTimesMs].sort((a, b) => a - b);
  const suppressedIds = new Set<string>();
  const voiceNatives = nativeEvents
    .filter(isVoiceNative)
    .map((event) => ({ id: event.id, ms: new Date(event.createdAt).getTime() }))
    .sort((a, b) => a.ms - b.ms);
  for (const native of voiceNatives) {
    const index = unmatchedCalls.findIndex(
      (callMs) => Math.abs(callMs - native.ms) <= VOICE_DEDUP_WINDOW_MS,
    );
    if (index >= 0) {
      unmatchedCalls.splice(index, 1);
      suppressedIds.add(native.id);
    }
  }
  return nativeEvents.filter((event) => !suppressedIds.has(event.id));
}

export function useUnifiedLeadConversation(
  leadId: string,
  nativeEvents: RawTimelineEvent[],
): { items: TimelineItem[]; loading: boolean; failedSources: ConversationSource[] } {
  const [channelItems, setChannelItems] = useState<SortableItem[]>([]);
  const [callTimesMs, setCallTimesMs] = useState<number[]>([]);
  const [failedSources, setFailedSources] = useState<ConversationSource[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    if (!leadId) {
      setChannelItems([]);
      setCallTimesMs([]);
      setFailedSources([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    Promise.all([
      api
        .get<WhatsAppMessageRow[]>(`/api/whatsapp/messages?leadId=${encodeURIComponent(leadId)}`)
        .then((rows) => ({ rows, failed: false }))
        .catch(() => ({ rows: [] as WhatsAppMessageRow[], failed: true })),
      api
        .get<EmailMessageRow[]>(
          `/api/integrations/email/messages?leadId=${encodeURIComponent(leadId)}`,
        )
        .then((rows) => ({ rows, failed: false }))
        .catch(() => ({ rows: [] as EmailMessageRow[], failed: true })),
      api
        .get<{ calls: VoiceCallRow[] }>(
          `/api/integrations/birth-voice/calls?leadId=${encodeURIComponent(leadId)}&limit=20`,
        )
        .then((data) => ({ calls: data.calls ?? [], failed: false }))
        .catch(() => ({ calls: [] as VoiceCallRow[], failed: true })),
    ]).then(([whatsappResult, emailResult, voiceResult]) => {
      const whatsapp = whatsappResult.rows;
      const email = emailResult.rows;
      const voice = { calls: voiceResult.calls };
      if (cancelled) return;

      const whatsappItems: SortableItem[] = whatsapp.map((m) => ({
        sortAt: new Date(m.receivedAt).getTime(),
        item: {
          id: `wa-${m.id}`,
          type: 'whatsapp',
          title: m.direction === 'inbound' ? 'WhatsApp recebido' : 'WhatsApp enviado',
          description: m.body ? truncate(m.body) : undefined,
          timestamp: new Date(m.receivedAt).toLocaleString('pt-BR'),
        },
      }));

      const emailItems: SortableItem[] = email.map((m) => ({
        sortAt: new Date(m.receivedAt).getTime(),
        item: {
          id: `email-${m.id}`,
          type: 'email',
          title:
            (m.direction === 'inbound' ? 'E-mail recebido' : 'E-mail enviado') +
            (m.subject ? `: ${m.subject}` : ''),
          description: m.body ? truncate(m.body) : undefined,
          timestamp: new Date(m.receivedAt).toLocaleString('pt-BR'),
        },
      }));

      const callItems: SortableItem[] = (voice.calls ?? []).map((c) => ({
        sortAt: new Date(c.createdAt).getTime(),
        item: {
          id: `call-${c.id}`,
          type: 'call',
          title: `Ligação — ${CALL_OUTCOME_LABEL[c.outcome] ?? c.outcome}`,
          description: c.summary ? truncate(c.summary) : undefined,
          timestamp: new Date(c.createdAt).toLocaleString('pt-BR'),
        },
      }));

      setChannelItems([...whatsappItems, ...emailItems, ...callItems]);
      // Só deduplica contra ligação realmente buscada: fonte de voz falha = nenhum
      // horário, nenhum nativo suprimido.
      setCallTimesMs(voiceResult.failed ? [] : callItems.map((entry) => entry.sortAt));
      setFailedSources([
        ...(whatsappResult.failed ? (['whatsapp'] as const) : []),
        ...(emailResult.failed ? (['email'] as const) : []),
        ...(voiceResult.failed ? (['voice'] as const) : []),
      ]);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [leadId]);

  const visibleNativeEvents = suppressDuplicatedVoiceEvents(nativeEvents, callTimesMs);
  const nativeSortable: SortableItem[] = visibleNativeEvents.map((event) => ({
    sortAt: new Date(event.createdAt).getTime(),
    item: {
      id: event.id,
      title: event.title,
      description: event.description,
      timestamp: new Date(event.createdAt).toLocaleString('pt-BR'),
      type: event.type,
    },
  }));

  const items = [...nativeSortable, ...channelItems]
    .sort((a, b) => b.sortAt - a.sortAt)
    .map((entry) => entry.item);

  return { items, loading, failedSources };
}
