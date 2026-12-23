/**
 * Geometria da grade do calendário — separada do componente porque é aritmética de data pura,
 * a parte mais fácil de errar e a mais fácil de testar.
 *
 * Convenção do produto: atividade guarda DIA CIVIL + horário de parede em
 * America/Sao_Paulo (`date` = meia-noite civil desse fuso, `time` separado).
 * Agrupar/arrastar no fuso do NAVEGADOR deslocava o dia para quem está fora
 * de São Paulo (meia-noite SP = 22h do dia anterior em Nova York).
 */
export const CALENDAR_TIME_ZONE = 'America/Sao_Paulo';

/**
 * Rótulo legado/importado com artefato de cópia (FIX-AGENDA-48): largura
 * total/invisível é o rótulo real — comparado/exibido cru no Calendário
 * mensal, status perdia a cor e o detalhe mostrava Concluir/Cancelar de
 * novo, tipo/responsável saíam incasáveis e nome só-invisível (truthy)
 * vencia o fallback. NFKC dobra fullwidth/NBSP para ASCII e os
 * invisíveis são removidos antes do trim; só-invisível vale como
 * ausente. Acento real é preservado.
 */
export function cleanCalendarLabel(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .trim();
}

/** Horário de parede legado limpo; só-invisível/ausente é "Sem horário". */
export function calendarTimeLabel(time: string | null | undefined): string {
  return cleanCalendarLabel(time) || 'Sem horário';
}

/**
 * Observações são texto livre: só o invisível sai (fullwidth preservado);
 * observação só-invisível vale como ausente e não abre caixa em branco.
 */
export function cleanCalendarObservations(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim();
}

/**
 * Data de atividade legada/importada com artefato de cópia (FIX-AGENDA-56):
 * ISO em largura total/invisível é a data real — crua virava Invalid Date,
 * derrubava o agrupamento da grade (Intl lança em data inválida) e o
 * detalhe mostrava "Invalid Date". Devolve o ISO limpo ou '' quando
 * só-invisível/inválida (ausente, nunca data inventada).
 */
export function cleanCalendarDate(value: string | null | undefined): string {
  const cleaned = cleanCalendarLabel(value);
  if (!cleaned) return '';
  const parsed = new Date(cleaned);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString();
}

/** Rótulo de data do detalhe; inválida/só-invisível não vira "Invalid Date". */
export function calendarActivityDateLabel(value: string | null | undefined): string {
  const cleaned = cleanCalendarDate(value);
  if (!cleaned) return 'Data a confirmar';
  return new Date(cleaned).toLocaleDateString('pt-BR', {
    timeZone: CALENDAR_TIME_ZONE,
    dateStyle: 'full',
  });
}

/** Dia civil (YYYY-MM-DD) de um instante em America/Sao_Paulo. */
export function civilDayKey(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CALENDAR_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Chave de dia civil limpa (FIX-AGENDA-63): as primitivas abaixo recebiam
 * a chave crua — largura total/invisível de cópia virava NaN/Invalid Date
 * (e `civilDayStartUtc` lançava no Intl), apesar de todo o restante da
 * pilha já limpar. Só-invisível/inexistente segue inválida, sem inventar
 * dia nem deslocar para o mês seguinte.
 */
function cleanDayKey(key: string): string {
  return cleanCalendarLabel(key);
}

/** Instante UTC da meia-noite civil de `key` (YYYY-MM-DD) em America/Sao_Paulo. */
export function civilDayStartUtc(key: string): Date {
  const [y, mo, d] = cleanDayKey(key).split('-').map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return new Date(Number.NaN);
  }
  const [y, mo, d] = key.split('-').map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d);
  const offsetMs = (instant: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: CALENDAR_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const get = (t: string) => Number(parts.find((part) => part.type === t)?.value ?? '0');
    return (
      Date.UTC(
        get('year'),
        get('month') - 1,
        get('day'),
        get('hour'),
        get('minute'),
        get('second'),
      ) -
      Math.floor(instant.getTime() / 1000) * 1000
    );
  };
  const firstGuess = wallAsUtc - offsetMs(new Date(wallAsUtc));
  return new Date(wallAsUtc - offsetMs(new Date(firstGuess)));
}

/** Chave estável de um dia (YYYY-MM-DD) no fuso local, usada para agrupar e como id de drop. */
export function dayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Converte uma chave YYYY-MM-DD de volta para Date local à meia-noite. */
export function dayKeyToDate(key: string): Date {
  const [y, m, d] = cleanDayKey(key).split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== m - 1 || probe.getUTCDate() !== d) {
    return new Date(Number.NaN);
  }
  return new Date(y, m - 1, d);
}

export function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isSameDay(a: Date, b: Date): boolean {
  return dayKey(a) === dayKey(b);
}

export function addMonths(date: Date, delta: number): Date {
  // Fixa o dia 1 antes de somar: senão 31/jan + 1 mês vira 03/mar (fevereiro não tem 31).
  return new Date(date.getFullYear(), date.getMonth() + delta, 1);
}

/**
 * As 6 semanas (42 dias) que cobrem o mês, começando no domingo.
 *
 * Sempre 6 linhas, mesmo quando 5 bastariam: uma grade que muda de altura ao trocar de mês faz o
 * conteúdo abaixo dela pular.
 */
export function buildMonthGrid(reference: Date): Date[] {
  const firstOfMonth = new Date(reference.getFullYear(), reference.getMonth(), 1);
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(1 - firstOfMonth.getDay());

  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(gridStart);
    d.setDate(gridStart.getDate() + i);
    return d;
  });
}

/** Intervalo [from, to) que cobre a grade inteira — é o que o backend recebe. */
export function monthGridRange(reference: Date): { from: Date; to: Date } {
  const grid = buildMonthGrid(reference);
  // Limites no dia civil de São Paulo: meia-noite do navegador cortava/
  // incluía atividades da borda da grade conforme o fuso de quem olha.
  const from = civilDayStartUtc(dayKey(grid[0]));
  const last = dayKeyToDate(dayKey(grid[grid.length - 1]));
  last.setDate(last.getDate() + 1);
  const to = civilDayStartUtc(dayKey(last));
  return { from, to };
}

/**
 * Reposiciona uma atividade num novo dia civil. O horário marcado vive no
 * campo `time` separado e não é tocado pelo arrasto; `date` volta a ser a
 * meia-noite civil de São Paulo do dia alvo (preservar a hora do instante no
 * fuso do navegador gravava um instante que caía em outro dia civil).
 */
export function moveToDay(_original: Date | string, targetDayKey: string): Date {
  return civilDayStartUtc(targetDayKey);
}

/**
 * Agrupa por dia, mantendo a ordem cronológica dentro de cada um. Data em
 * variante casa o dia limpo; inválida/só-invisível fica fora da grade em
 * vez de derrubar o calendário inteiro (FIX-AGENDA-56).
 */
export function groupByDay<T extends { date: string }>(items: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  const dated = items
    .map((item) => ({ item, date: cleanCalendarDate(item.date) }))
    .filter((entry) => entry.date)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  for (const { item, date } of dated) {
    const key = civilDayKey(new Date(date));
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }
  return map;
}

/**
 * Validação do formulário de link de agendamento, espelhando o schema do
 * servidor (slug 3-50 [a-z0-9-], título 3-100, duração 15-120): sem isto o
 * usuário só recebia um 400 genérico depois de submeter.
 */
export function validateBookingLinkForm(form: {
  title: string;
  slug: string;
  durationMin: number;
}): string | null {
  // FIX-AGENDA-54: o servidor já limpa cópia (FIX-AGENDA-49), mas a
  // validação do cliente comparava cru — slug/título em largura total
  // eram recusados antes do POST e título só-invisível passava no
  // comprimento. Valida na forma limpa, a mesma que o servidor grava.
  const title = cleanCalendarLabel(form.title);
  // FIX-AGENDA-63: o servidor passou a gravar slug em minúsculas a partir
  // de caixa alta (FIX-AGENDA-62), mas este validador seguia recusando —
  // o cliente barrava o que o servidor aceita. Valida na forma gravada.
  const slug = cleanCalendarLabel(form.slug).toLowerCase();
  const slug = cleanCalendarLabel(form.slug);
  if (title.length < 3 || title.length > 100) {
    return 'O título deve ter entre 3 e 100 caracteres.';
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])?$/.test(slug)) {
    return 'O slug deve ter 3 a 50 caracteres (letras minúsculas, números e hífens, sem hífen nas pontas).';
  }
  if (!Number.isInteger(form.durationMin) || form.durationMin < 15 || form.durationMin > 120) {
    return 'A duração deve estar entre 15 e 120 minutos.';
  }
  return null;
}

/**
 * Texto da tela de sucesso do booking público: só promete e-mail quando o
 * servidor confirmou o envio (emailSent) — antes a promessa era fixa.
 */
export function bookingSuccessMessage(emailSent: boolean | undefined): string {
  return emailSent
    ? 'Um convite com os detalhes foi enviado para o seu e-mail cadastrado.'
    : 'Guarde esta confirmação: não foi possível enviar o convite por e-mail.';
}

/** Tetos do booking público, espelhando `publicBookSchema`/`resolvePublicBookingInstant`. */
export const PUBLIC_BOOKING_NOTES_MAX = 500;
export const PUBLIC_BOOKING_MAX_ADVANCE_DAYS = 90;

/** Último dia civil agendável (hoje + 90 dias) para o atributo `max` do input de data. */
export function maxBookingDateKey(todayKey: string): string {
  const date = dayKeyToDate(cleanCalendarLabel(todayKey));
  date.setDate(date.getDate() + PUBLIC_BOOKING_MAX_ADVANCE_DAYS);
  return dayKey(date);
}

/**
 * Validação do formulário público de agendamento antes do POST. Sem isto,
 * nome/telefone só com espaços passavam no `required` do navegador e no
 * `min` do servidor (criando Lead/Company em branco), notas acima de 500
 * caracteres e data além de 90 dias só falhavam com o erro genérico do
 * servidor — e a tela de slots nem sinalizava o teto de antecedência.
 */
export function validatePublicBookingForm(
  form: { name: string; email: string; phone: string; notes: string },
  dateKey: string,
  todayKey: string,
): string | null {
  // FIX-AGENDA-54: idem no formulário público — nome/e-mail/telefone/data
  // copiados em largura total eram recusados no cliente apesar de o
  // servidor limpar (FIX-AGENDA-49), e nome só-invisível passava como
  // presente. Notas são texto livre: só o invisível sai da contagem.
  const name = cleanCalendarLabel(form.name);
  const email = cleanCalendarLabel(form.email);
  const phone = cleanCalendarLabel(form.phone);
  const notes = cleanCalendarObservations(form.notes);
  const cleanDateKey = cleanCalendarLabel(dateKey);
  const cleanTodayKey = cleanCalendarLabel(todayKey);
  if (name.length < 2) return 'Informe seu nome completo.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Informe um e-mail válido.';
  if (phone.replace(/\D/g, '').length < 8) return 'Informe um telefone válido com DDD.';
  if (notes.length > PUBLIC_BOOKING_NOTES_MAX) {
    return `As notas devem ter no máximo ${PUBLIC_BOOKING_NOTES_MAX} caracteres.`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDateKey)) return 'Escolha uma data válida.';
  const [y, mo, d] = cleanDateKey.split('-').map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return 'Escolha uma data válida.';
  }
  if (cleanDateKey < cleanTodayKey) return 'Não é possível agendar em data passada.';
  if (cleanDateKey > maxBookingDateKey(cleanTodayKey)) {
    return `Agendamentos só com até ${PUBLIC_BOOKING_MAX_ADVANCE_DAYS} dias de antecedência.`;
  }
  const weekday = probe.getUTCDay();
  if (weekday === 0 || weekday === 6) return 'Agendamentos só em dias úteis (segunda a sexta).';
  return null;
}

/**
 * Snapshot cliente de booking com artefato de cópia (FIX-AGENDA-55): a
 * validação do formulário foi limpa na frente 54 e o servidor na 49, mas
 * o modal de links e a página pública seguiam comparando/exibindo crus o
 * snapshot recebido — slug colado em largura total era apagado pelo
 * replace do input antes de validar, link/host/título legados em
 * variante saíam incasáveis e só-invisível vencia fallback, o mesmo
 * link/slot nas duas grafias duplicava, a seleção de horário resetava
 * quando o slot vinha em variante e a tela de sucesso mostrava
 * "Invalid Date" com link de reunião fantasma só-invisível.
 */
export function normalizeBookingSlugInput(value: string): string {
  return cleanCalendarLabel(value)
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function cleanBookingNumber(value: number | string): number {
  const parsed = typeof value === 'number' ? value : Number(cleanCalendarLabel(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

function cleanBookingBoolean(value: boolean | string): boolean {
  if (typeof value === 'boolean') return value;
  return cleanCalendarLabel(value).toLowerCase() === 'true';
}

export interface BookingLinkSnapshot {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  durationMin: number;
  active: boolean;
  createdAt: string;
}

export function normalizeBookingLinkSnapshot(link: BookingLinkSnapshot): BookingLinkSnapshot {
  return {
    // Id só-invisível preserva a grafia gravada como identidade (não some
    // nem colide), como no restante da pilha.
    id: cleanCalendarLabel(link.id) || link.id,
    slug: normalizeBookingSlugInput(link.slug),
    title: cleanCalendarLabel(link.title) || 'Link sem título',
    description: cleanCalendarObservations(link.description) || null,
    durationMin: cleanBookingNumber(link.durationMin),
    active: cleanBookingBoolean(link.active),
    createdAt: cleanCalendarLabel(link.createdAt),
  };
}

export function normalizeBookingLinksSnapshot(links: BookingLinkSnapshot[]): BookingLinkSnapshot[] {
  const seen = new Set<string>();
  const normalized: BookingLinkSnapshot[] = [];
  for (const link of links) {
    const clean = normalizeBookingLinkSnapshot(link);
    if (seen.has(clean.id)) continue;
    seen.add(clean.id);
    normalized.push(clean);
  }
  return normalized;
}

export function normalizeBookingSlots(slots: string[] | null | undefined): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const slot of slots ?? []) {
    const clean = cleanCalendarLabel(slot);
    if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    normalized.push(clean);
  }
  return normalized;
}

/** Mantém o horário escolhido quando ele volta em outra grafia. */
export function pickBookingSlot(slots: string[], current: string): string {
  const normalized = normalizeBookingSlots(slots);
  const cleanCurrent = cleanCalendarLabel(current);
  return normalized.includes(cleanCurrent) ? cleanCurrent : (normalized[0] ?? '');
}

export interface PublicBookingSnapshot {
  id: string;
  slug: string;
  title: string;
  description?: string | null;
  durationMin: number;
  host: { name: string; role: string; organization: string };
  availableSlots: string[];
}

export function normalizePublicBookingSnapshot(data: PublicBookingSnapshot): PublicBookingSnapshot {
  return {
    id: cleanCalendarLabel(data.id) || data.id,
    slug: normalizeBookingSlugInput(data.slug),
    title: cleanCalendarLabel(data.title) || 'Reunião',
    description: cleanCalendarObservations(data.description) || null,
    durationMin: cleanBookingNumber(data.durationMin),
    host: {
      name: cleanCalendarLabel(data.host?.name) || 'Consultor',
      role: cleanCalendarLabel(data.host?.role) || 'Consultor',
      organization: cleanCalendarLabel(data.host?.organization),
    },
    availableSlots: normalizeBookingSlots(data.availableSlots),
  };
}

export interface BookingSuccessSnapshot {
  host: string;
  title: string;
  date: string;
  time: string;
  meetUrl: string | null;
  emailSent?: boolean;
}

export function normalizeBookingSuccessSnapshot(
  data: BookingSuccessSnapshot,
): BookingSuccessSnapshot {
  return {
    host: cleanCalendarLabel(data.host) || 'Consultor',
    title: cleanCalendarLabel(data.title) || 'Reunião',
    date: cleanCalendarLabel(data.date),
    time: cleanCalendarLabel(data.time),
    meetUrl: cleanCalendarLabel(data.meetUrl) || null,
    emailSent: cleanBookingBoolean(data.emailSent ?? false),
  };
}

/** Rótulo da data de sucesso; data em variante casa e inválida não vira "Invalid Date". */
export function bookingSuccessDateLabel(dateKey: string): string {
  const clean = cleanCalendarLabel(dateKey);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 'Data a confirmar';
  const [y, mo, d] = clean.split('-').map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    return 'Data a confirmar';
  }
  return new Date(`${clean}T12:00:00`).toLocaleDateString('pt-BR', { dateStyle: 'full' });
}
