import type { z } from 'zod';
import { activitySchema } from '../../../lib/zod.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { ActivityListFilters, ActivityRepository } from '../domain/Activity.js';
import {
  ACTIVITY_DEFAULT_TIME_ZONE,
  civilDateInZone,
  wallTimeInZoneToUtcIso,
} from '../domain/activityDate.js';
import {
  cleanActivityId,
  cleanActivityListFilter,
  cleanActivityOrganizationId,
  cleanActivityStatus,
} from '../domain/activityListFilter.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';
import { assertRealOwner, normalizeOwnerKey } from '../domain/ownerGuard.js';
import { expandRecurrenceDates } from '../domain/recurrence.js';

/**
 * `owner` é texto livre (nome do usuário ou e-mail de fallback), copiado do
 * dono do lead na criação por IA/importação: a comparação usa a mesma
 * `normalizeOwnerKey` do guard de placeholder (caixa/acento/espaçamento e
 * artefato de cópia invisível/fullwidth) — comparação exata fazia
 * lembretes e feed iCal do próprio dono voltarem vazios em silêncio.
 */
const ownerKey = normalizeOwnerKey;

/**
 * Linha legada/importada pode ter `time` fora do formato ("99:99", "9h"):
 * create/update validam hoje, mas a leitura não pode derrubar lembretes e
 * feed iCal inteiros por uma atividade — horário inválido vale como
 * ausente (mesmo fallback de time null em cada leitura).
 */
function validWallTime(time: string | null | undefined): string | undefined {
  // Linha legada/importada também pode trazer artefato de cópia no `time`
  // (fullwidth/invisível): é horário real, não ausente — sem limpar,
  // lembrete caía para 23:59 e iCal para meia-noite (FIX-AGENDA-39;
  // escrita já limpa na FIX-AGENDA-35).
  const cleaned = String(time ?? '')
    .normalize('NFKC')
    .replace(/[\u00ad\u200b-\u200d\ufeff]/g, '')
    .trim();
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(cleaned);
  if (!match) return undefined;
  const [, hh, mm, ss] = match;
  if (Number(hh) > 23 || Number(mm) > 59 || Number(ss ?? '0') > 59) return undefined;
  return `${hh}:${mm}`;
}

export class ActivityUseCases {
  constructor(private activityRepository: ActivityRepository) {}

  async findActivities(rawOrganizationId: string, dateStr?: string) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // Data de cópia fullwidth/invisível limpa antes do recorte; só-
    // invisível é 400, não listagem sem recorte (FIX-AGENDA-36).
    const cleaned = cleanActivityListFilter(dateStr);
    if (dateStr && !cleaned) throw new AppError('Data inválida.', 400);
    return this.activityRepository.findAllWithFilters(organizationId, cleaned || undefined);
  }

  async findActivitiesPaginated(
    rawOrganizationId: string,
    dateStr?: string,
    page?: number,
    limit?: number,
    filters?: ActivityListFilters,
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const cleaned = cleanActivityListFilter(dateStr);
    if (dateStr && !cleaned) throw new AppError('Data inválida.', 400);
    return this.activityRepository.findAllPaginated(
      organizationId,
      cleaned || undefined,
      page,
      limit,
      filters,
    );
  }

  async findActivitiesRange(
    rawOrganizationId: string,
    fromStr: string,
    toStr: string,
    filters?: ActivityListFilters,
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const from = new Date(cleanActivityListFilter(fromStr) ?? '');
    const to = new Date(cleanActivityListFilter(toStr) ?? '');
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
      throw new AppError('Intervalo de datas inválido.', 400);
    }
    if (from >= to) throw new AppError('A data inicial deve ser anterior à final.', 400);
    // Teto de janela: a grade do calendário pede ~42 dias; sem teto, um range de anos
    // materializava a agenda inteira do tenant (com lead/company/contact) numa resposta.
    const MAX_RANGE_MS = 92 * 24 * 60 * 60 * 1000;
    if (to.getTime() - from.getTime() > MAX_RANGE_MS) {
      throw new AppError('Intervalo máximo de agenda é de 92 dias.', 400);
    }
    return this.activityRepository.findRange(organizationId, from, to, filters);
  }

  async createActivity(rawOrganizationId: string, data: z.infer<typeof activitySchema>) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    const validated = activitySchema.parse(data);
    assertRealOwner(validated.owner);
    const { recurrence, ...base } = validated;
    if (!recurrence) {
      return this.activityRepository.createWithTimeline(
        organizationId,
        base as Parameters<ActivityRepository['createWithTimeline']>[1],
      );
    }
    // Todas as datas são validadas/expandidas ANTES de gravar a primeira
    // ocorrência; falha no meio propaga erro (nunca sucesso parcial silencioso).
    const dates = expandRecurrenceDates(base.date, recurrence);
    let first: Awaited<ReturnType<ActivityRepository['createWithTimeline']>> | undefined;
    for (const date of dates) {
      const created = await this.activityRepository.createWithTimeline(organizationId, {
        ...base,
        date,
      } as Parameters<ActivityRepository['createWithTimeline']>[1]);
      first ??= created;
    }
    return { ...first, recurrenceOccurrences: dates.length };
  }

  async updateActivity(
    rawOrganizationId: string,
    id: string,
    data: Partial<z.infer<typeof activitySchema>>,
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // A rota valida com zod, mas chamador interno/IA chega direto aqui —
    // sem parse, owner só-espaços gravava dono em branco (some de
    // lembretes/iCal), time "99:99" derrubava o feed e status/type
    // inválidos iam crus ao enum do Prisma. Mesmo schema do PUT, como o
    // create já fazia com o schema de criação.
    // Recorrência só existe na criação (materializada em ocorrências). No
    // update ela caía na allowlist do repositório e era descartada em
    // silêncio, respondendo sucesso sem repetir nada — falso sucesso.
    // Antes do parse: recorrência malformada também é esse 400, não erro
    // de schema do campo que nem deveria vir no update.
    if (data.recurrence) {
      throw new AppError('Recorrência só pode ser definida na criação da atividade.', 400);
    }
    const validated = activityUpdateSchema.parse(data);
    if (validated.owner) assertRealOwner(validated.owner);
    if (Object.keys(validated).length === 0) {
      throw new AppError('Nenhum campo para atualizar.', 400);
    }
    return this.activityRepository.updateWithTimeline(
      organizationId,
      cleanActivityId(id),
      validated as Parameters<ActivityRepository['updateWithTimeline']>[2],
    );
  }

  async deleteActivity(rawOrganizationId: string, id: string) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    return this.activityRepository.delete?.(organizationId, cleanActivityId(id));
  }

  async snoozeActivity(
    rawOrganizationId: string,
    id: string,
    duration: '2h' | 'tomorrow' | 'next_week',
  ) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // Fuso do produto, nunca o do servidor: o código anterior usava
    // getHours/setDate locais (UTC em produção) e desalinhava dia/horário de parede.
    // Duração desconhecida é erro do cliente — antes caía num default silencioso
    // (hoje 09:00) e respondia sucesso sem fazer o que foi pedido.
    // Chamador interno/IA direto aqui (fora do schema da rota) com duração
    // de cópia fullwidth/invisível virava 400 falso (FIX-AGENDA-44; rota já
    // limpa na FIX-AGENDA-35). Variante casa a forma limpa; só-invisível/
    // desconhecida segue no 400 abaixo, sem adiar.
    const cleanedDuration = cleanActivityListFilter(duration) ?? '';
    const now = new Date();
    let targetInstant: Date;
    let targetTime: string;

    if (cleanedDuration === '2h') {
      targetInstant = new Date(now.getTime() + 2 * 60 * 60 * 1000);
      targetTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: ACTIVITY_DEFAULT_TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(targetInstant);
    } else if (cleanedDuration === 'tomorrow' || cleanedDuration === 'next_week') {
      const days = cleanedDuration === 'tomorrow' ? 1 : 7;
      const civilToday = civilDateInZone(now, ACTIVITY_DEFAULT_TIME_ZONE);
      const [y, m, d] = civilToday.split('-').map(Number);
      const targetDay = new Date(Date.UTC(y, m - 1, d + days));
      const civilTarget = `${targetDay.getUTCFullYear()}-${String(targetDay.getUTCMonth() + 1).padStart(2, '0')}-${String(targetDay.getUTCDate()).padStart(2, '0')}`;
      targetTime = '09:00';
      targetInstant = new Date(
        wallTimeInZoneToUtcIso(civilTarget, targetTime, ACTIVITY_DEFAULT_TIME_ZONE),
      );
    } else {
      throw new AppError('Duração de snooze inválida. Use 2h, tomorrow ou next_week.', 400);
    }

    // Snooze só em atividade pendente: adiar concluída/cancelada a ressuscitava
    // para Pendente sem trilha. Inexistente/cross-tenant é 404.
    const activityId = cleanActivityId(id);
    const current = await this.activityRepository.findById?.(organizationId, activityId);
    if (current === null) throw new AppError('Activity not found', 404);
    if (current && cleanActivityStatus(current.status) !== 'Pendente') {
      throw new AppError('Só é possível adiar atividade pendente.', 409);
    }

    // `date` guarda o dia civil (meia-noite no fuso do produto) e `time` o horário
    // de parede — mesma convenção da criação e do feed iCal.
    const civilTargetDay = civilDateInZone(targetInstant, ACTIVITY_DEFAULT_TIME_ZONE);
    const targetDate = new Date(
      wallTimeInZoneToUtcIso(civilTargetDay, null, ACTIVITY_DEFAULT_TIME_ZONE),
    );

    return this.activityRepository.updateWithTimeline(organizationId, activityId, {
      date: targetDate,
      time: targetTime,
      status: 'Pendente',
    });
  }

  /**
   * Lembretes do próprio usuário: pendentes vencidas ou vencendo na janela.
   * O vencimento é dia civil + horário de parede em São Paulo (sem time =
   * fim do dia civil). Sem modelo reminderAt/remindedAt, isto é leitura
   * derivada — não marca como lembrado nem dispara push (ver MOD-04).
   */
  async findDueReminders(rawOrganizationId: string, owner: string, withinHours = 24) {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // Owner só-espaços casava com nada e devolvia lista vazia em silêncio,
    // fingindo "sem lembretes" para usuário sem identidade resolvida.
    if (!ownerKey(owner)) throw new AppError('Usuário sem nome/e-mail para lembretes.', 400);
    if (!Number.isFinite(withinHours) || withinHours < 1 || withinHours > 168) {
      throw new AppError('withinHours deve estar entre 1 e 168.', 400);
    }
    const now = new Date();
    const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const to = new Date(now.getTime() + (withinHours + 24) * 60 * 60 * 1000);
    const activities = await this.activityRepository.findRange(organizationId, from, to);
    const horizon = now.getTime() + withinHours * 60 * 60 * 1000;
    return activities
      .filter(
        (a) =>
          ownerKey(a.owner) === ownerKey(owner) && cleanActivityStatus(a.status) === 'Pendente',
      )
      .map((a) => {
        const civilDay = civilDateInZone(new Date(a.date), ACTIVITY_DEFAULT_TIME_ZONE);
        const dueAt = new Date(
          wallTimeInZoneToUtcIso(
            civilDay,
            validWallTime(a.time) ?? '23:59',
            ACTIVITY_DEFAULT_TIME_ZONE,
          ),
        );
        return {
          activity: a,
          dueAt: dueAt.toISOString(),
          overdue: dueAt.getTime() < now.getTime(),
          minutesUntilDue: Math.round((dueAt.getTime() - now.getTime()) / 60_000),
        };
      })
      .filter((r) => new Date(r.dueAt).getTime() <= horizon)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .slice(0, 100);
  }

  getFollowUpTemplates() {
    return [
      {
        id: 'pos-demo',
        title: 'Follow-up Pós-Demo',
        type: 'Reunião',
        defaultTime: '10:00',
        description:
          'Revisão dos pontos discutidos na demonstração de telemetria/rastreamento e alinhamento do piloto.',
        suggestedOffsetDays: 1,
      },
      {
        id: 'alinhamento-proposta',
        title: 'Apresentação de Proposta',
        type: 'Reunião',
        defaultTime: '14:30',
        description:
          'Apresentação do ROI, dimensionamento de frota e validação com o decisor financeiro.',
        suggestedOffsetDays: 2,
      },
      {
        id: 'decisao-fechamento',
        title: 'Checagem de Decisão',
        type: 'Ligação',
        defaultTime: '11:00',
        description:
          'Contato direto para esclarecimento de dúvidas contratuais e data de assinatura.',
        suggestedOffsetDays: 3,
      },
      {
        id: 'diagnostico-frota',
        title: 'Diagnóstico Operacional de Frota',
        type: 'Visita',
        defaultTime: '09:00',
        description:
          'Mapeamento in-loco dos gargalos de telemetria, consumo de combustível e riscos de carga.',
        suggestedOffsetDays: 4,
      },
    ];
  }

  async generateIcalFeed(rawOrganizationId: string, owner?: string): Promise<string> {
    const organizationId = cleanActivityOrganizationId(rawOrganizationId);
    // Owner informado mas só-espaços: feed vazio silencioso. Ausente (undefined)
    // segue sendo a agenda da equipe; presente em branco é erro do chamador.
    if (owner !== undefined && !ownerKey(owner)) {
      throw new AppError('Usuário sem nome/e-mail para gerar a agenda.', 400);
    }
    const from = new Date();
    from.setDate(from.getDate() - 30);
    const to = new Date();
    to.setDate(to.getDate() + 90);

    const activities = await this.activityRepository.findRange(organizationId, from, to);
    const filtered = activities.filter(
      (a) =>
        cleanActivityStatus(a.status) !== 'Cancelada' &&
        (!owner || ownerKey(a.owner) === ownerKey(owner)),
    );

    const formatIcsDate = (d: Date) => {
      return `${d.toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;
    };
    // Escape RFC 5545: sem isto, vírgula/ponto-e-vírgula/CRLF em observação ou nome
    // quebrava (ou injetava linhas n)o .ics do assinante.
    const escapeIcsText = (value: string) =>
      value
        .replace(/\\/g, '\\\\')
        .replace(/\r\n|\r|\n/g, '\\n')
        .replace(/;/g, '\\;')
        .replace(/,/g, '\\,');

    // Linha legada/importada e chamador com artefato de cópia: rótulo/id/
    // owner fullwidth/invisível saíam crus no feed (SUMMARY/UID/CALNAME
    // incasáveis no cliente do assinante) e nome só-invisível (truthy)
    // vencia o fallback razão social/contato/título (FIX-AGENDA-47;
    // status/time legados já limpos nas FIX-AGENDA-39/41). Observação é
    // texto livre: grafia preservada, só o invisível sai (FIX-AGENDA-38).
    const cleanLabel = (value: string | null | undefined) =>
      cleanActivityListFilter(value ?? undefined) ?? '';

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Birth Hub 360//Central de Inteligencia Comercial//PT',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeIcsText(`Agenda Birth Hub 360 - ${cleanLabel(owner) || 'Equipe'}`)}`,
    ];

    for (const act of filtered) {
      // Bug de fuso (handoff 45, item 1): `act.date` é um instante e `act.time` é horário de
      // parede. O código anterior fazia `startDate.setHours(hh,mm)` no fuso DO SERVIDOR (UTC em
      // produção) e exportava com sufixo `Z` — o evento aparecia 3h adiantado/errado no
      // calendário do assinante. Correto: reconstruir o dia civil no fuso do produto + o
      // horário de parede e converter para o instante UTC real.
      const actInstant = new Date(act.date);
      const civilDay = civilDateInZone(actInstant, ACTIVITY_DEFAULT_TIME_ZONE);
      const startDate = new Date(
        wallTimeInZoneToUtcIso(civilDay, validWallTime(act.time), ACTIVITY_DEFAULT_TIME_ZONE),
      );
      const endDate = new Date(startDate.getTime() + 45 * 60 * 1000);

      const leadObj = (
        act as {
          lead?: {
            company?: { tradeName?: string; legalName?: string };
            contact?: { name?: string };
            title?: string;
          };
        }
      ).lead;
      const clientName =
        cleanLabel(leadObj?.company?.tradeName) ||
        cleanLabel(leadObj?.company?.legalName) ||
        cleanLabel(leadObj?.contact?.name) ||
        cleanLabel(leadObj?.title) ||
        'Cliente';
      const cleanType = cleanLabel(act.type);
      const summary = cleanType ? `[${cleanType}] ${clientName}` : clientName;
      const desc = escapeIcsText(
        (act.observations || '').replace(/[\u00ad\u200b-\u200d\ufeff]/g, '').trim(),
      );

      lines.push(
        'BEGIN:VEVENT',
        `UID:${cleanLabel(act.id)}@birthhub360.com.br`,
        `DTSTAMP:${formatIcsDate(new Date())}`,
        `DTSTART:${formatIcsDate(startDate)}`,
        ...((act as { updatedAt?: Date | string }).updatedAt
          ? [
              `LAST-MODIFIED:${formatIcsDate(new Date((act as { updatedAt: Date | string }).updatedAt))}`,
            ]
          : []),
        `DTEND:${formatIcsDate(endDate)}`,
        `SUMMARY:${escapeIcsText(summary)}`,
        `DESCRIPTION:${desc}`,
        `STATUS:${cleanActivityStatus(act.status) === 'Concluída' ? 'CONFIRMED' : 'TENTATIVE'}`,
        // Lembrete no cliente de calendário do assinante (15 min antes). Lembrete
        // in-app/push continua inexistente — exige modelo próprio (ver MOD-04).
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcsText(summary)}`,
        'TRIGGER:-PT15M',
        'END:VALARM',
        'END:VEVENT',
      );
    }

    lines.push('END:VCALENDAR');
    return lines.join('\r\n');
  }
}
