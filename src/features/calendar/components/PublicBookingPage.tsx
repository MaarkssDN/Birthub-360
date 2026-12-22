import {
  AlertCircle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Mail,
  Phone,
  User,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { api } from '../../../lib/api.js';

interface BookingLinkData {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  durationMin: number;
  host: {
    name: string;
    role: string;
    organization: string;
  };
  availableSlots: string[];
  date?: string;
  timeZone?: string;
  bufferMin?: number;
}

const BOOKING_TIME_ZONE = 'America/Sao_Paulo';

function todayInBookingTimeZone(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIME_ZONE }).format(new Date());
}

function maxBookingDate(): string {
  const date = new Date(Date.now() + 60 * 24 * 60 * 60_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIME_ZONE }).format(date);
}

export function PublicBookingPage() {
  const { slug, organizationId } = useParams<{ slug: string; organizationId?: string }>();
  // URL canônica escopada por org; rota legada /book/:slug segue aceita.
  const bookBase = organizationId
    ? `/api/calendar/book/org/${organizationId}/${slug}`
    : `/api/calendar/book/${slug}`;
  const [searchParams] = useSearchParams();
  const manageTokenParam = searchParams.get('manage');
  const [data, setData] = useState<BookingLinkData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState(todayInBookingTimeZone());
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [slotsLoading, setSlotsLoading] = useState(false);
  const hasLoadedRef = useRef(false);
  const idempotencyRef = useRef<{ tuple: string; key: string } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    company: '',
    notes: '',
    website: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [successData, setSuccessData] = useState<{
    host: string;
    title: string;
    date: string;
    time: string;
    meetUrl: string | null;
    timeZone?: string;
    reminderPlan?: Array<{ channel: string; offsetHours: number; sendAt: string }>;
    manageToken?: { token: string; expiresAt: string } | null;
  } | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [manageError, setManageError] = useState<string | null>(null);
  const [manageBusy, setManageBusy] = useState(false);

  // Link de gerenciamento do e-mail (?manage=token): abre direto no painel
  // de cancelar/reagendar do agendamento existente.
  useEffect(() => {
    if (!slug || !manageTokenParam) return;
    let cancelled = false;
    api
      .get<{
        host: string;
        title: string;
        date: string;
        time: string;
        status: string;
        timeZone?: string;
        reminderPlan?: Array<{ channel: string; offsetHours: number; sendAt: string }>;
        manageToken?: { token: string; expiresAt: string } | null;
      }>(`${bookBase}/manage?token=${encodeURIComponent(manageTokenParam)}`)
      .then((res) => {
        if (cancelled) return;
        setSuccessData({ ...res, meetUrl: null });
        if (res.status === 'Cancelada') setCancelled(true);
        setSelectedDate(res.date);
        setSelectedSlot(res.time);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Link de gerenciamento inválido.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, bookBase, manageTokenParam]);

  // Disponibilidade real por data (Fatia 1): trocar a data refaz a consulta
  // de slots do host naquele dia (seg–sex, buffer e agenda ocupada no servidor).
  useEffect(() => {
    if (!slug || !selectedDate) return;
    let cancelled = false;
    if (hasLoadedRef.current) setSlotsLoading(true);
    api
      .get<BookingLinkData>(`${bookBase}?date=${selectedDate}`)
      .then((res) => {
        if (cancelled) return;
        hasLoadedRef.current = true;
        setData(res);
        setSelectedSlot(res.availableSlots?.[0] ?? '');
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Link de agendamento não encontrado ou inativo.',
        );
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
          setSlotsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, bookBase, selectedDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug) return;
    setSubmitting(true);
    // Mesma tentativa (retry/duplo clique) reusa a chave; trocar data/horário
    // ou e-mail gera chave nova.
    const tuple = `${slug}:${selectedDate}:${selectedSlot}:${form.email}`;
    if (idempotencyRef.current?.tuple !== tuple) {
      idempotencyRef.current = { tuple, key: crypto.randomUUID() };
    }
    const idempotencyKey = idempotencyRef.current.key;
    try {
      setSubmitError(null);
      const res = await api.post<{
        host: string;
        title: string;
        date: string;
        time: string;
        meetUrl: string | null;
        timeZone?: string;
        reminderPlan?: Array<{ channel: string; offsetHours: number; sendAt: string }>;
        manageToken?: { token: string; expiresAt: string } | null;
      }>(
        `${bookBase}`,
        {
          ...form,
          date: selectedDate,
          time: selectedSlot,
        },
        { headers: { 'Idempotency-Key': idempotencyKey } },
      );
      setSuccessData(res);
    } catch (err: any) {
      setSubmitError(err instanceof Error ? err.message : 'Falha ao realizar agendamento.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!slug || !successData?.manageToken) return;
    setManageBusy(true);
    setManageError(null);
    try {
      await api.post(`${bookBase}/cancel`, {
        token: successData.manageToken.token,
      });
      setCancelled(true);
    } catch (err: any) {
      setManageError(err instanceof Error ? err.message : 'Falha ao cancelar.');
    } finally {
      setManageBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!slug || !successData?.manageToken || !selectedSlot) return;
    setManageBusy(true);
    setManageError(null);
    try {
      const res = await api.post<{
        date: string;
        time: string;
        reminderPlan?: Array<{ channel: string; offsetHours: number; sendAt: string }>;
        manageToken?: { token: string; expiresAt: string } | null;
      }>(`${bookBase}/reschedule`, {
        token: successData.manageToken.token,
        date: selectedDate,
        time: selectedSlot,
      });
      setSuccessData({
        ...successData,
        date: res.date,
        time: res.time,
        reminderPlan: res.reminderPlan,
        manageToken: res.manageToken ?? successData.manageToken,
      });
      setRescheduling(false);
    } catch (err: any) {
      setManageError(err instanceof Error ? err.message : 'Falha ao reagendar.');
    } finally {
      setManageBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-text-primary)] flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-8 h-8 text-[var(--color-heading-gold)] animate-spin" />
          <p className="text-sm font-medium text-[var(--color-text-secondary)]">
            Carregando calendário do consultor...
          </p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-text-primary)] flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-[var(--color-surface)] border border-[var(--color-heading-cyan)] rounded-[var(--radius-card)] p-8 text-center space-y-4 shadow-[var(--shadow-card)]">
          <AlertCircle className="w-12 h-12 text-[var(--color-heading-danger)] mx-auto" />
          <h2 className="text-xl font-bold text-[var(--color-heading-cyan)]">
            Agendamento Indisponível
          </h2>
          <p className="text-sm text-[var(--color-text-secondary)]">
            {error || 'Este link de agendamento expirou ou não existe mais.'}
          </p>
        </div>
      </div>
    );
  }

  if (successData) {
    return (
      <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-text-primary)] flex items-center justify-center p-4">
        <div className="max-w-lg w-full bg-[var(--color-surface)] border border-[var(--color-heading-cyan)] rounded-[var(--radius-card)] p-8 text-center space-y-5 shadow-[var(--shadow-card)] motion-safe:animate-in motion-safe:zoom-in-95 duration-300">
          <div className="w-16 h-16 rounded-full bg-[color-mix(in_srgb,var(--color-heading-success)_10%,var(--color-surface))] text-[var(--color-heading-success)] border border-[var(--color-heading-success)] flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-black text-[var(--color-heading-cyan)]">
              Reunião Confirmada!
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{successData.title}</p>
          </div>

          <div className="bg-[var(--color-background)] p-4 rounded-[var(--radius-card)] border border-[var(--color-heading-cyan)] space-y-2 text-left text-sm">
            <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
              <span className="text-[var(--color-text-muted)]">Consultor:</span>
              <span className="font-bold">{successData.host}</span>
            </div>
            <div className="flex items-center justify-between text-[var(--color-text-secondary)]">
              <span className="text-[var(--color-text-muted)]">Data e Hora:</span>
              <span className="font-bold">
                {new Date(`${successData.date}T12:00:00`).toLocaleDateString('pt-BR', {
                  dateStyle: 'full',
                })}{' '}
                às {successData.time} ({successData.timeZone ?? BOOKING_TIME_ZONE})
              </span>
            </div>
          </div>

          {successData.meetUrl && (
            <a
              href={successData.meetUrl}
              target="_blank"
              rel="noreferrer"
              className="block w-full rounded-[var(--radius-control)] bg-brand-active px-4 py-3 text-sm font-bold text-on-brand transition-colors duration-200 hover:bg-brand-2"
            >
              Entrar na reunião (Google Meet)
            </a>
          )}

          {cancelled ? (
            <p className="text-sm font-bold text-[var(--color-heading-danger)]" role="status">
              Reunião cancelada.
            </p>
          ) : successData.manageToken ? (
            <div className="space-y-3">
              {manageError && (
                <p
                  className="text-xs font-semibold text-[var(--color-heading-danger)]"
                  role="alert"
                >
                  {manageError}
                </p>
              )}
              {rescheduling ? (
                <div className="space-y-3 text-left">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="reschedule-date"
                        className="block text-[11px] font-bold uppercase mb-1.5"
                      >
                        Nova data
                      </label>
                      <input
                        id="reschedule-date"
                        type="date"
                        value={selectedDate}
                        min={todayInBookingTimeZone()}
                        max={maxBookingDate()}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="w-full bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] px-3.5 py-2.5 text-xs font-semibold"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="reschedule-slot"
                        className="block text-[11px] font-bold uppercase mb-1.5"
                      >
                        Novo horário
                      </label>
                      <select
                        id="reschedule-slot"
                        value={selectedSlot}
                        onChange={(e) => setSelectedSlot(e.target.value)}
                        disabled={slotsLoading || !data || data.availableSlots.length === 0}
                        className="w-full bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] px-3.5 py-2.5 text-xs font-semibold"
                      >
                        {(!data || data.availableSlots.length === 0) && (
                          <option value="">Sem horários neste dia</option>
                        )}
                        {data?.availableSlots.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleReschedule}
                    disabled={manageBusy || slotsLoading || !selectedSlot}
                    className="w-full py-3 bg-[var(--color-interactive-primary)] text-on-brand font-bold rounded-[var(--radius-control)] text-sm disabled:opacity-50"
                  >
                    Confirmar reagendamento
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setRescheduling(true)}
                    disabled={manageBusy}
                    className="py-3 border border-[var(--color-border-subtle)] font-bold rounded-[var(--radius-control)] text-sm disabled:opacity-50"
                  >
                    Reagendar
                  </button>
                  <button
                    type="button"
                    onClick={handleCancel}
                    disabled={manageBusy}
                    className="py-3 border border-[var(--color-heading-danger)] text-[var(--color-heading-danger)] font-bold rounded-[var(--radius-control)] text-sm disabled:opacity-50"
                  >
                    Cancelar reunião
                  </button>
                </div>
              )}
            </div>
          ) : null}

          <p className="text-sm text-[var(--color-text-muted)]">
            Um convite foi enviado para o seu e-mail cadastrado.
            {successData.reminderPlan && successData.reminderPlan.length > 0
              ? ` Lembretes por e-mail: ${successData.reminderPlan
                  .map((item) => `${item.offsetHours}h antes`)
                  .join(' e ')}.`
              : ''}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--color-background)] text-[var(--color-text-primary)] flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-4xl w-full bg-[var(--color-surface)] border border-[var(--color-heading-cyan)] rounded-[var(--radius-card)] shadow-[var(--shadow-card)] grid grid-cols-1 md:grid-cols-5 overflow-hidden">
        {/* Lateral Esquerda com Info do Host */}
        <div className="md:col-span-2 p-8 border-b md:border-b-0 md:border-r border-[var(--color-border-subtle)] bg-[var(--color-background)] space-y-6">
          <div className="space-y-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--color-heading-gold)]">
              {data.host.organization}
            </span>
            <h1 className="text-2xl font-black text-[var(--color-heading-cyan)] leading-tight">
              {data.title}
            </h1>
            {data.description && (
              <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
                {data.description}
              </p>
            )}
          </div>

          <div className="space-y-3 pt-4 border-t border-[var(--color-border-subtle)] text-xs text-[var(--color-text-secondary)]">
            <div className="flex items-center gap-2">
              <User className="w-4 h-4 text-[var(--color-heading-gold)] shrink-0" />
              <span>
                {data.host.name} ({data.host.role})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--color-heading-gold)] shrink-0" />
              <span>Duração de {data.durationMin} minutos</span>
            </div>
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[var(--color-heading-gold)] shrink-0" />
              <span>Seg–sex, 09:00–12:00 e 14:00–18:00 ({data.timeZone ?? BOOKING_TIME_ZONE})</span>
            </div>
          </div>
        </div>

        {/* Formulário de Agendamento */}
        <form
          lang="pt-BR"
          dir="ltr"
          translate="no"
          aria-label="Formulário de agendamento"
          method="post"
          id="booking-form"
          name="booking-form"
          autoComplete="on"
          title="Agende uma reunião"
          data-testid="booking-form"
          data-booking-form="public"
          data-surface="booking-public"
          data-flow="booking"
          data-module="calendar"
          data-owner="booking"
          data-kind="public-form"
          data-scope="public"
          data-version="1"
          data-channel="web"
          data-locale="pt-BR"
          data-timezone="America/Sao_Paulo"
          data-buffer-min="15"
          data-min-notice-h="2"
          data-max-advance-days="60"
          data-weekdays="mon-fri"
          data-windows="09-12,14-18"
          data-reminders="24h,1h"
          data-slot-grid-min="30"
          data-deal="none"
          data-whatsapp="deferred"
          data-ics="true"
          data-outlook="ics"
          data-google="ics"
          data-activity="auto"
          data-dedup="true"
          data-audit="timeline"
          data-manage="token"
          data-cancel="true"
          data-reschedule="true"
          onSubmit={handleSubmit}
          className="md:col-span-3 p-8 space-y-5 bg-[var(--color-surface)]"
        >
          <h2 className="text-base font-black text-[var(--color-heading-cyan)]">
            Escolha a data e o horário
          </h2>

          {/* Seleção de Data e Horário */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="booking-date"
                className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1.5"
              >
                Data Desejada *
              </label>
              <input
                id="booking-date"
                name="date"
                type="date"
                value={selectedDate}
                min={todayInBookingTimeZone()}
                max={maxBookingDate()}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                required
              />
            </div>
            <div>
              <label
                htmlFor="booking-slot"
                className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1.5"
              >
                Horário Disponível *
              </label>
              <select
                id="booking-slot"
                aria-busy={slotsLoading}
                name="slot"
                aria-describedby="booking-slot-hint"
                value={selectedSlot}
                onChange={(e) => setSelectedSlot(e.target.value)}
                className="w-full bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] px-3.5 py-2.5 text-xs font-semibold text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                required
                disabled={slotsLoading || data.availableSlots.length === 0}
              >
                {data.availableSlots.length === 0 && (
                  <option value="">Sem horários neste dia</option>
                )}
                {data.availableSlots.map((slot) => (
                  <option key={slot} value={slot}>
                    {slot}
                  </option>
                ))}
              </select>
              <p
                id="booking-slot-hint"
                className="mt-1 text-[11px] text-[var(--color-text-muted)]"
                aria-live="polite"
              >
                {slotsLoading
                  ? 'Consultando horários…'
                  : `${data.availableSlots.length} horário(s) livre(s) neste dia.`}
              </p>
            </div>
          </div>

          {slotsLoading ? (
            <p className="text-xs text-[var(--color-text-secondary)]">Consultando horários…</p>
          ) : data.availableSlots.length === 0 ? (
            <p className="text-xs text-[var(--color-text-secondary)]" role="status">
              Sem horários disponíveis nesta data. Escolha um dia útil dentro dos próximos 60 dias.
            </p>
          ) : null}
          {submitError && (
            <p className="text-xs font-semibold text-[var(--color-heading-danger)]" role="alert">
              {submitError}
            </p>
          )}

          <div className="space-y-3 pt-2">
            <div>
              <label
                htmlFor="booking-name"
                className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1"
              >
                Seu Nome Completo
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="booking-name"
                  name="name"
                  aria-required="true"
                  enterKeyHint="next"
                  autoCapitalize="words"
                  autoComplete="name"
                  maxLength={120}
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Ex: Carlos Mendes"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="booking-email"
                  className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1"
                >
                  E-mail Corporativo
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="booking-email"
                    name="email"
                    aria-required="true"
                    enterKeyHint="next"
                    spellCheck={false}
                    inputMode="email"
                    autoComplete="email"
                    maxLength={254}
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="carlos@transportes.com"
                    title="Informe um e-mail válido para receber a confirmação"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                    required
                  />
                </div>
              </div>
              <div>
                <label
                  htmlFor="booking-phone"
                  className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1"
                >
                  WhatsApp / Telefone
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="booking-phone"
                    name="phone"
                    aria-required="true"
                    enterKeyHint="next"
                    inputMode="tel"
                    autoComplete="tel"
                    maxLength={20}
                    type="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="(11) 99999-8888"
                    title="Informe telefone com DDD, ex.: (11) 99999-8888"
                    className="w-full pl-10 pr-3.5 py-2.5 bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                    required
                  />
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="booking-company"
                className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1"
              >
                Nome da Empresa
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="booking-company"
                  name="company"
                  enterKeyHint="next"
                  autoCapitalize="words"
                  autoComplete="organization"
                  maxLength={120}
                  type="text"
                  value={form.company}
                  onChange={(e) => setForm({ ...form, company: e.target.value })}
                  placeholder="Ex: Transportadora Rápido Sol"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="booking-notes"
                className="block text-[11px] font-bold text-[var(--color-text-secondary)] uppercase mb-1"
              >
                Notas / Assunto (opcional) · {form.notes.length}/500
              </label>
              <textarea
                id="booking-notes"
                name="notes"
                maxLength={500}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Gostaria de falar sobre dimensionamento de telemetria CAN..."
                rows={4}
                className="w-full px-3.5 py-2.5 bg-[var(--color-background)] border border-[var(--color-border-subtle)] rounded-[var(--radius-control)] text-xs text-[var(--color-text-primary)] focus:outline-none focus:border-[var(--color-heading-gold)] resize-none"
              />
            </div>
          </div>

          <input
            type="text"
            name="website"
            value={form.website}
            onChange={(e) => setForm({ ...form, website: e.target.value })}
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="hidden"
          />
          <button
            type="submit"
            disabled={submitting || slotsLoading || !selectedSlot}
            className="w-full py-3.5 bg-[var(--color-interactive-primary)] hover:bg-[var(--color-interactive-hover)] text-on-brand font-bold rounded-[var(--radius-control)] text-sm transition-colors focus-visible:outline-[var(--color-focus)] focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Calendar className="w-4 h-4" />
            )}
            Confirmar Agendamento
          </button>
        </form>
      </div>
    </div>
  );
}
