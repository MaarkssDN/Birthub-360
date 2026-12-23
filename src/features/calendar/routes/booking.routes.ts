import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { env } from '../../../config/env.js';
import { requestContext } from '../../../lib/async-context.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { MailerNotConfiguredError, sendEmail } from '../../../lib/email/mailer.js';
import { buildMeetingInviteEmail } from '../../../lib/email/meetingInvite.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { container } from '../../../shared/di/container.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import {
  type AuthRequest,
  authenticateToken,
} from '../../../shared/middlewares/authenticateToken.js';
import { requireTenant } from '../../../shared/middlewares/authorization.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';

// Estrutural, não importado de src/features/integrations/** (no-cross-feature-imports) — espelha
// só o método que este router consome de `google.service.ts`, resolvido via DI container
// (registrado em src/shared/di/setup.ts). Mesmo padrão já usado por agent.routes.ts.
interface GoogleCalendarServiceContract {
  createCalendarEvent(
    organizationId: string,
    input: {
      summary: string;
      start: Date;
      end: Date;
      attendees?: string[];
      timeZone?: string;
      idempotencyKey?: string;
    },
  ): Promise<{
    googleEventId: string;
    meetUrl: string | null;
    meetStatus?: 'ready' | 'pending';
    iCalUID: string | null;
  }>;
  getCalendarEvent?(
    organizationId: string,
    googleEventId: string,
  ): Promise<{ meetUrl: string | null; iCalUID: string | null }>;
  checkCalendarFreeBusy?(
    organizationId: string,
    input: { start: Date; end: Date; timeZone?: string },
  ): Promise<{ busy: { start: string; end: string }[]; hasConflict: boolean }>;
}

const DEFAULT_BOOKING_TIMEZONE = 'America/Sao_Paulo';

/**
 * FIX-AGENDA-49: cópia de PDF/planilha/página traz slug/data/identidade em
 * largura total ou com zero-width. Rótulo/identificador casa a forma limpa
 * (NFKC dobra fullwidth/NBSP, invisível sai); texto livre preserva a grafia.
 */
const INVISIBLE_COPY_CHARS = /[\u200b-\u200d\ufeff\u00ad]/g;
function cleanCopyText(value: string): string {
  return value.normalize('NFKC').replace(INVISIBLE_COPY_CHARS, '').trim();
}
function cleanFreeText(value: string): string {
  return value.replace(INVISIBLE_COPY_CHARS, '').trim();
}
const copyString = z.string().transform(cleanCopyText);
/**
 * FIX-AGENDA-62: slug só existe gravado em minúsculas (regex da criação),
 * mas caixa alta de cópia/digitação (`Joao-Vendas`, fullwidth maiúsculo)
 * não casava no lookup público nem na criação — 404/400 falsos para o
 * mesmo link. Slug casa sempre na forma limpa em minúsculas.
 */
function cleanBookingSlug(value: string): string {
  return cleanCopyText(value).toLowerCase();
}
/**
 * FIX-AGENDA-64: o id determinístico da Company automática só fazia
 * lowercase + espaços→hífen — "Açaí & Filhos! LTDA" e "acai filhos ltda"
 * geravam ids diferentes e a mesma empresa duplicava a cada agendamento
 * (contato/lead partidos), e nome só-pontuação gerava id genérico que
 * colidia entre clientes. Slug canônico: sem acento/pontuação, hífens
 * únicos, teto de tamanho; vazio cai no próximo candidato (nome→e-mail).
 * Nome gravado preserva a grafia informada.
 */
function autoCompanySlug(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const slug = cleanCopyText(candidate)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)
      .replace(/-+$/g, '');
    if (slug) return slug;
  }
  return 'contato';
}
/**
 * FIX-AGENDA-66: telefone gravava como informado e o encerramento de
 * cadência casava a grafia crua — "(11) 99999-8888", "+55 11 99999-8888" e
 * "11999998888" são o mesmo número, mas nunca casavam, e a cadência seguia
 * tocando quem já agendou (residual da FIX-AGENDA-65). Forma canônica:
 * só dígitos, sem DDI 55; a busca cobre as grafias legadas comuns.
 * Só pontuação/letra não é telefone.
 */
function canonicalBookingPhone(value: string): string {
  const digits = cleanCopyText(value).replace(/\D/g, '');
  return (digits.length === 12 || digits.length === 13) && digits.startsWith('55')
    ? digits.slice(2)
    : digits;
}
function bookingPhoneVariants(canonical: string): string[] {
  const variants = new Set([canonical, `55${canonical}`, `+55${canonical}`]);
  if (canonical.length === 11) {
    variants.add(`(${canonical.slice(0, 2)}) ${canonical.slice(2, 7)}-${canonical.slice(7)}`);
  } else if (canonical.length === 10) {
    variants.add(`(${canonical.slice(0, 2)}) ${canonical.slice(2, 6)}-${canonical.slice(6)}`);
  }
  return [...variants];
}
const optionalCopyString = z
  .string()
  .transform((v) => cleanCopyText(v) || undefined)
  .optional();
const optionalFreeString = z
  .string()
  .transform((v) => cleanFreeText(v) || undefined)
  .optional();

/**
 * FIX-AGENDA-61: `durationMin`/`active` do link seguiam crus no servidor —
 * duração textual fullwidth e ativo textual em variante (cópia/IA) viravam
 * 400 falso. Textual limpo casa o valor; só-invisível/inválido rejeita,
 * nunca vira default nem truthy (`'false'` textual desativa).
 */
const bookingDurationMin = z
  .union([z.number(), z.string()])
  .transform((v) => (typeof v === 'number' ? v : Number(cleanCopyText(v) || Number.NaN)))
  .pipe(z.number().int().min(15).max(120));
const bookingActive = z.union([z.boolean(), z.string()]).transform((v, ctx) => {
  if (typeof v === 'boolean') return v;
  const cleaned = cleanCopyText(v).toLowerCase();
  if (cleaned === 'true') return true;
  if (cleaned === 'false') return false;
  ctx.addIssue({ code: 'custom', message: 'active deve ser true ou false.' });
  return z.NEVER;
});

const STANDARD_BOOKING_SLOTS = [
  '09:00',
  '09:30',
  '10:00',
  '10:30',
  '11:00',
  '11:30',
  '14:00',
  '14:30',
  '15:00',
  '15:30',
  '16:00',
  '16:30',
  '17:00',
] as const;

/**
 * Converte data civil + horário de parede em America/Sao_Paulo para o instante UTC.
 * Antes o booking fazia `new Date('YYYY-MM-DDTHH:mm:00')` no fuso DO SERVIDOR
 * (UTC em produção): reunião das 09:00 caía às 06:00 no fuso do produto.
 */
function bookingWallTimeToUtc(date: string, time: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wallAsUtc = Date.UTC(y, mo - 1, d, h, mi);
  const offsetMs = (instant: Date) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: DEFAULT_BOOKING_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(instant);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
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

/** Valida e resolve o instante do agendamento público; erro do cliente vira 400, nunca 500. */
function resolvePublicBookingInstant(date: string, time: string, durationMin: number): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) {
    throw new AppError('Data de agendamento inexistente.', 400);
  }
  if (!(STANDARD_BOOKING_SLOTS as readonly string[]).includes(time)) {
    throw new AppError('Horário fora da grade de agendamento.', 400);
  }
  const weekday = probe.getUTCDay();
  if (weekday === 0 || weekday === 6) {
    throw new AppError('Agendamentos só em dias úteis (segunda a sexta).', 400);
  }
  const [h, mi] = time.split(':').map(Number);
  if (h * 60 + mi + durationMin > 18 * 60) {
    throw new AppError('Horário não comporta a duração da reunião até as 18:00.', 400);
  }
  const instant = bookingWallTimeToUtc(date, time);
  const now = Date.now();
  if (instant.getTime() <= now) {
    throw new AppError('Não é possível agendar em horário passado.', 400);
  }
  if (instant.getTime() > now + 90 * 24 * 60 * 60 * 1000) {
    throw new AppError('Agendamentos só com até 90 dias de antecedência.', 400);
  }
  return instant;
}

/** Duração assumida de atividade existente sem endsAt/duration no schema (mesma do iCal). */
const EXISTING_ACTIVITY_DURATION_MIN = 45;

function civilDateInBookingZone(instant: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: DEFAULT_BOOKING_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Instante de início de uma atividade existente: dia civil (em São Paulo) do
 * `date` gravado + horário de parede `time`. Cobre as duas representações
 * reais (booking grava o instante da reunião; criação manual grava meia-noite
 * civil + time). Sem `time` válido não há intervalo para conflitar.
 */
function existingActivityStartUtc(activity: { date: Date; time: string | null }): Date | null {
  const time = activity.time ? cleanCopyText(activity.time) : '';
  if (!/^([01]\d|2[0-3]):[0-5]\d/.test(time)) return null;
  return bookingWallTimeToUtc(civilDateInBookingZone(activity.date), time.slice(0, 5));
}

function intervalsOverlap(aStart: Date, aDurationMin: number, bStart: Date, bDurationMin: number) {
  const aEnd = aStart.getTime() + aDurationMin * 60_000;
  const bEnd = bStart.getTime() + bDurationMin * 60_000;
  return aStart.getTime() < bEnd && bStart.getTime() < aEnd;
}

/** Atividades do host no dia civil pedido, para conflito por intervalo (não só horário exato). */
async function loadHostDayActivities(organizationId: string, ownerName: string, date: string) {
  const dayStart = bookingWallTimeToUtc(date, '00:00');
  const activities = await requestContext.run({ tenantId: organizationId }, () =>
    prisma.activity.findMany({
      where: {
        organizationId,
        deletedAt: null,
        // Janela larga o bastante para as duas representações de `date`; o
        // filtro fino é o dia civil em São Paulo, abaixo.
        date: {
          gte: new Date(dayStart.getTime() - 12 * 60 * 60 * 1000),
          lt: new Date(dayStart.getTime() + 36 * 60 * 60 * 1000),
        },
      },
      select: { date: true, time: true, owner: true, status: true },
    }),
  );
  // Owner/status legados gravados na variante de cópia não casam filtro cru:
  // owner em variante escapava do conflito (duplo agendamento) e status
  // 'Cancelada' em variante bloqueava slot livre. Filtro fino na forma limpa,
  // sobre a janela de um dia do tenant.
  const host = cleanCopyText(ownerName);
  return activities.filter(
    (a) =>
      civilDateInBookingZone(a.date) === date &&
      cleanCopyText(a.owner ?? '') === host &&
      !['Cancelada', 'Concluída'].includes(cleanCopyText(a.status ?? '')),
  );
}

function hasIntervalConflict(
  activities: Array<{ date: Date; time: string | null }>,
  start: Date,
  durationMin: number,
): boolean {
  return activities.some((activity) => {
    const existingStart = existingActivityStartUtc(activity);
    return (
      existingStart !== null &&
      intervalsOverlap(start, durationMin, existingStart, EXISTING_ACTIVITY_DURATION_MIN)
    );
  });
}

// Schema para criação/atualização de link de agendamento
const bookingLinkSchema = z.object({
  slug: z
    .string()
    .transform(cleanBookingSlug)
    .pipe(
      z
        .string()
        .min(3)
        .max(50)
        .regex(/^[a-z0-9-]+$/, 'Slug deve conter apenas letras minúsculas, números e hifens'),
    ),
  slug: copyString.pipe(
    z
      .string()
      .min(3)
      .max(50)
      .regex(/^[a-z0-9-]+$/, 'Slug deve conter apenas letras minúsculas, números e hifens'),
  ),
  title: copyString.pipe(z.string().min(3).max(100)),
  description: optionalFreeString.pipe(z.string().max(500).optional()),
  durationMin: bookingDurationMin.default(30),
  active: bookingActive.default(true),
});

// Schema para alternar ativo/inativo de um link já existente
const bookingLinkActiveSchema = z.object({
  active: bookingActive,
});

/**
 * Ativa/desativa um link de agendamento já existente. Mesmo padrão de "dono OU gestão" já usado
 * em `requireLeadOwnership.ts` (`src/lib/auth/authorization.ts`, `ROLE_HIERARCHY`): ADMIN/GESTOR
 * gerenciam qualquer link da organização; CLOSER/SDR/VISUALIZADOR só o próprio (`userId`). Método
 * dedicado (não um `prisma.update` cru dentro do handler) para manter a checagem de posse e o
 * update juntos e testáveis isoladamente do roteamento HTTP.
 */
async function setBookingLinkActive(
  organizationId: string,
  userId: string,
  role: string,
  linkId: string,
  active: boolean,
) {
  const isManager = hasRequiredRole(role, ['ADMIN', 'GESTOR']);
  const link = await prisma.publicBookingLink.findFirst({
    where: {
      id: linkId,
      organizationId,
      ...(isManager ? {} : { userId }),
    },
  });
  if (!link) {
    throw new AppError(
      'Link de agendamento não encontrado ou você não tem permissão para alterá-lo.',
      404,
    );
  }
  const { count } = await prisma.publicBookingLink.updateMany({
    where: { id: link.id, organizationId, ...(isManager ? {} : { userId }) },
    data: { active },
  });
  if (count === 0) {
    throw new AppError(
      'Link de agendamento não encontrado ou você não tem permissão para alterá-lo.',
      404,
    );
  }
  return { ...link, active };
}

// Schema para realização pública de agendamento
const publicBookSchema = z.object({
  name: copyString.pipe(z.string().min(2, 'Nome é obrigatório')),
  // FIX-AGENDA-65: e-mail é a identidade do contato — caixa alta/fullwidth
  // de cópia casa e grava na forma canônica em minúsculas.
  email: z
    .string()
    .transform((v) => cleanCopyText(v).toLowerCase())
    .pipe(z.string().email('E-mail inválido')),
  phone: z
    .string()
    .transform(canonicalBookingPhone)
    .pipe(z.string().regex(/^\d{10,15}$/, 'Telefone é obrigatório')),
  email: copyString.pipe(z.string().email('E-mail inválido')),
  phone: copyString.pipe(z.string().min(8, 'Telefone é obrigatório')),
  company: optionalCopyString,
  date: copyString.pipe(
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  ),
  time: copyString.pipe(z.string().regex(/^\d{2}:\d{2}$/, 'Horário deve estar no formato HH:mm')),
  notes: optionalFreeString.pipe(z.string().max(500).optional()),
});

// ── Rotas Autenticadas (Gerenciamento de Links pelo Vendedor) ──────────────────

export const privateBookingRouter = Router();
privateBookingRouter.use(authenticateToken, requireTenant);

// Lista links de agendamento do usuário logado
privateBookingRouter.get(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const links = await prisma.publicBookingLink.findMany({
        where: { organizationId, userId },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ success: true, data: links });
    } catch (err: any) {
      next(err);
    }
  },
);

// Cria um novo link de agendamento
privateBookingRouter.post(
  '/',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const parsed = bookingLinkSchema.parse(req.body);

      // Verifica se o slug já existe
      const existing = await prisma.publicBookingLink.findUnique({
        where: { slug: parsed.slug },
      });
      if (existing) {
        throw new AppError(
          `O link personalizado "/book/${parsed.slug}" já está em uso. Escolha outro slug.`,
          409,
        );
      }

      const link = await prisma.publicBookingLink.create({
        data: {
          ...parsed,
          userId,
          organizationId,
        },
      });
      res.status(201).json({ success: true, data: link });
    } catch (err: any) {
      next(err);
    }
  },
);

// Ativa/desativa um link de agendamento (achado do Piloto 020: `PublicBookingLink.active` já
// existia no schema, mas não havia rota nenhuma para alterá-lo depois da criação).
privateBookingRouter.patch(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId, role } = (req as AuthRequest).user;
      const { active } = bookingLinkActiveSchema.parse(req.body);
      const link = await setBookingLinkActive(
        organizationId,
        userId,
        role,
        cleanCopyText(routeParam(req.params.id, 'id')),
        active,
      );
      res.json({ success: true, data: link });
    } catch (err: any) {
      next(err);
    }
  },
);

// Deleta um link de agendamento
privateBookingRouter.delete(
  '/:id',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const { count } = await prisma.publicBookingLink.deleteMany({
        where: { id: cleanCopyText(routeParam(req.params.id, 'id')), organizationId, userId },
      });
      // 204 sem apagar nada era falso sucesso (link de outro dono/tenant).
      if (count === 0) {
        throw new AppError('Link de agendamento não encontrado.', 404);
      }
      res.status(204).send();
    } catch (err: any) {
      next(err);
    }
  },
);

// ── Rotas Públicas (Acesso pelo Cliente / Agendamento) ─────────────────────────

export const publicBookingRouter = Router();

/**
 * CORRIGIDO (Onda 2, Agente 04, achado real): `PublicBookingLink` não tem RLS (não está em
 * nenhuma migration `ENABLE ROW LEVEL SECURITY`), mas `User`/`Organization` têm FORCE ROW LEVEL
 * SECURITY (`prisma/migrations/20260722020322_enable_rls`) e a policy exige `app.current_tenant_id`
 * OU `app.bypass_rls` setados. As duas rotas públicas abaixo faziam `include: { user: ...,
 * organization: ... }` numa query SEM NENHUM `requestContext.run` — sem tenant conhecido (é
 * exatamente esse o ponto de uma rota pública) e sem bypass, a policy de RLS bloqueia a visão da
 * relação, `link.user`/`link.organization` chegam como algo que não sustenta `.name` e o handler
 * lança (`Cannot read properties of null`), capturado só pelo `catch(err){next(err)}` genérico —
 * ou seja, TODO agendamento público (GET e POST) devolvia erro 500 em produção, sempre, sem
 * nenhum log específico apontando a causa. Mesma classe de bug já documentada e corrigida em
 * `followUp.worker.ts`/`syncRules.ts` para descoberta cross-tenant via credencial opaca (slug não
 * adivinhável, mesmo modelo de confiança do `BitrixConnection`/`CrmCommercialDocument` — ver
 * `BYPASS_RLS_ALLOWED_MODELS` em `src/lib/prisma.ts`, que já inclui `User`/`Organization` para
 * exatamente este bootstrap). Corrigido carregando `user`/`organization` como consultas próprias
 * sob bypass (nunca via `include` na mesma chamada de `PublicBookingLink`, cujo model não está no
 * allowlist e não propagaria o bypass para o JOIN em produção).
 */
async function loadBookingHost(userId: string, organizationId: string) {
  return requestContext.run({ bypassRls: true }, async () => {
    const [user, organization] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { name: true, email: true, image: true, role: true },
      }),
      prisma.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
    ]);
    return { user, organization };
  });
}

/**
 * Achado real (auditoria de release-readiness, database-integrity): `PublicBookingLink` passou a
 * ter RLS real (ver `BYPASS_RLS_ALLOWED_MODELS` em `src/lib/prisma.ts` e a migration
 * `20260908090000_public_booking_link_create_and_rls`). Mesmo padrão de `loadBookingHost` acima —
 * o lookup pelo slug opaco roda ANTES de qualquer tenant conhecido (é exatamente esse o ponto de
 * uma rota pública), então precisa do mesmo bypass; o restante do fluxo de cada rota já escopa por
 * `link.organizationId` normalmente.
 */
async function findPublicBookingLinkBySlug(slug: string) {
  return requestContext.run({ bypassRls: true }, () =>
    prisma.publicBookingLink.findUnique({ where: { slug } }),
  );
}

// Consulta dados do link público e horários disponíveis
publicBookingRouter.get(
  '/:slug',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const link = await findPublicBookingLinkBySlug(
        cleanBookingSlug(routeParam(req.params.slug, 'slug')),
        cleanCopyText(routeParam(req.params.slug, 'slug')),
      );

      if (!link?.active) {
        res
          .status(404)
          .json({ success: false, error: 'Link de agendamento não encontrado ou inativo.' });
        return;
      }

      const { user, organization } = await loadBookingHost(link.userId, link.organizationId);
      if (!user || !organization) {
        logger.error(
          { slug: routeParam(req.params.slug, 'slug'), linkId: link.id },
          'Link de agendamento aponta para usuário/organização inexistente',
        );
        res
          .status(404)
          .json({ success: false, error: 'Link de agendamento não encontrado ou inativo.' });
        return;
      }

      // Com ?date=YYYY-MM-DD os slots são REAIS para aquele dia civil em
      // São Paulo: fora passado/fim de semana e qualquer slot que sobreponha
      // atividade existente do host (intervalo, não só início exato). Sem
      // date, mantém a grade padrão (compatibilidade).
      // `?date=` repetido chega como array e era ignorado em silêncio:
      // a grade padrão voltava como se fosse disponibilidade do dia
      // pedido (FIX-AGENDA-62). Presente exige valor único.
      if (req.query.date !== undefined && typeof req.query.date !== 'string') {
        throw new AppError('Data de disponibilidade inválida.', 400);
      }
      const requestedDate =
        typeof req.query.date === 'string' ? cleanCopyText(req.query.date) : undefined;
      let availableSlots: string[] = [...STANDARD_BOOKING_SLOTS];
      if (requestedDate !== undefined) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) {
          throw new AppError('Data de disponibilidade inválida.', 400);
        }
        const [y, mo, d] = requestedDate.split('-').map(Number);
        const probe = new Date(Date.UTC(y, mo - 1, d));
        if (
          probe.getUTCFullYear() !== y ||
          probe.getUTCMonth() !== mo - 1 ||
          probe.getUTCDate() !== d
        ) {
          throw new AppError('Data de disponibilidade inexistente.', 400);
        }
        if (probe.getUTCDay() === 0 || probe.getUTCDay() === 6) {
          availableSlots = [];
        } else {
          const dayActivities = await loadHostDayActivities(
            link.organizationId,
            user.name,
            requestedDate,
          );
          availableSlots = STANDARD_BOOKING_SLOTS.filter((slot) => {
            const start = bookingWallTimeToUtc(requestedDate, slot);
            const [h, mi] = slot.split(':').map(Number);
            return (
              start.getTime() > Date.now() &&
              h * 60 + mi + link.durationMin <= 18 * 60 &&
              !hasIntervalConflict(dayActivities, start, link.durationMin)
            );
          });
        }
      }

      res.json({
        success: true,
        data: {
          id: link.id,
          slug: link.slug,
          title: link.title,
          description: link.description,
          durationMin: link.durationMin,
          host: {
            name: user.name,
            role: user.role,
            organization: organization.name,
          },
          availableSlots,
          date: requestedDate ?? null,
          timeZone: DEFAULT_BOOKING_TIMEZONE,
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);

// Realiza o agendamento público pelo cliente
publicBookingRouter.post(
  '/:slug',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const link = await findPublicBookingLinkBySlug(
        cleanBookingSlug(routeParam(req.params.slug, 'slug')),
        cleanCopyText(routeParam(req.params.slug, 'slug')),
      );

      if (!link?.active) {
        res
          .status(404)
          .json({ success: false, error: 'Link de agendamento não encontrado ou inativo.' });
        return;
      }

      const { user: hostUser } = await loadBookingHost(link.userId, link.organizationId);
      if (!hostUser) {
        logger.error(
          { slug: routeParam(req.params.slug, 'slug'), linkId: link.id },
          'Link de agendamento aponta para usuário inexistente',
        );
        res
          .status(404)
          .json({ success: false, error: 'Link de agendamento não encontrado ou inativo.' });
        return;
      }

      const body = publicBookSchema.parse(req.body);
      const meetingStart = resolvePublicBookingInstant(body.date, body.time, link.durationMin);

      // Todo o restante roda dentro do tenant real do link (`link.organizationId`, descoberto
      // pelo slug opaco acima — mesmo modelo de confiança do lookup de `BitrixConnection`/
      // `CrmCommercialDocument` por token) — nunca com bypass. `Company`/`Contact`/`Lead`/
      // `Activity` são `tenantModels` (ver `src/lib/prisma.ts`): a extensão do Prisma já injeta
      // `organizationId: link.organizationId` sozinha em cada `create`/`upsert` aqui dentro.
      const { lead, activity } = await requestContext.run(
        { tenantId: link.organizationId },
        async () => {
          // ACHADO REAL (Piloto 020): `standardSlots` (GET acima) é uma lista fixa que nunca
          // consulta a agenda real do vendedor — nada impedia dois leads diferentes de agendar o
          // mesmo horário com o mesmo host. Checagem de conflito antes de criar qualquer registro
          // (Company/Contact/Lead seriam órfãos se a Activity final falhasse depois).
          const activityDate = meetingStart;
          // Conflito por INTERVALO: o check antigo comparava só date+time
          // exatos — reunião de 60min às 10:00 não bloqueava 10:30, e
          // atividade manual das 09:45 (45min) não bloqueava 10:00.
          const dayActivities = await loadHostDayActivities(
            link.organizationId,
            hostUser.name,
            body.date,
          );
          if (hasIntervalConflict(dayActivities, meetingStart, link.durationMin)) {
            throw new AppError(
              'Este horário acabou de ser reservado por outra pessoa. Escolha outro horário.',
              409,
            );
          }

          // FIX-CALENDARIO-REUNIOES-7: conflito também contra a agenda real do Google
          // (freebusy) — reunião criada direto no Google não aparecia no Activity local.
          // Fail-open com log: Google não conectado/indisponível não bloqueia o booking.
          try {
            const googleCalendar =
              container.resolve<GoogleCalendarServiceContract>('GoogleCalendarService');
            if (googleCalendar.checkCalendarFreeBusy) {
              const start = new Date(`${body.date}T${body.time}:00`);
              const { hasConflict } = await googleCalendar.checkCalendarFreeBusy(
                link.organizationId,
                {
                  start,
                  end: new Date(start.getTime() + link.durationMin * 60_000),
                  timeZone: DEFAULT_BOOKING_TIMEZONE,
                },
              );
              if (hasConflict) {
                throw new AppError(
                  'Este horário está ocupado na agenda do anfitrião. Escolha outro horário.',
                  409,
                );
              }
            }
          } catch (err) {
            if (err instanceof AppError && err.statusCode === 409) throw err;
            logger.warn(
              { err, organizationId: link.organizationId },
              'Freebusy do Google indisponível no booking público; seguindo só com conflito local.',
            );
          }

          // 1. Cria ou encontra a Empresa. `Contact.companyId` é obrigatório e é FK real para
          // `Company` (@relation, onDelete: Cascade) — CORRIGIDO (Onda 2, Agente 04): quando o
          // formulário público não pedia nome de empresa (`body.company` opcional), o código
          // anterior deixava `companyId` undefined e caía no fallback
          // `companyId || link.organizationId` logo abaixo — gravando o ID da ORGANIZATION
          // (tabela completamente diferente) como se fosse um Company.id. Isso viola a
          // constraint de FK do Postgres e SEMPRE lançava; o `.catch(() => null)` engolia esse
          // erro silenciosamente, então toda reunião agendada sem nome de empresa perdia o
          // Contact inteiro (nome/e-mail/telefone reais do cliente) — a única sobra era o texto
          // livre em `Activity.observations`. Agora sempre existe uma Company real por trás do
          // Contact, com nome de empresa quando informado, ou um rótulo derivado do nome da
          // pessoa quando não.
          const companyLabel = body.company?.trim() || `Contato via agendamento — ${body.name}`;
          const companySlugSource = autoCompanySlug(body.company, body.name, body.email);
          const company = await prisma.company.upsert({
            where: { id: `auto-${link.organizationId}-${companySlugSource}` },
            // FIX-AGENDA-68: company automática excluída (soft-delete)
            // mantinha `deletedAt` no `update: {}` e o agendamento novo
            // apontava para empresa invisível. Agendar de novo revive o
            // registro automático determinístico (sem reescrever o resto).
            update: { deletedAt: null },
            create: {
              id: `auto-${link.organizationId}-${companySlugSource}`,
              legalName: companyLabel,
              tradeName: companyLabel,
              organizationId: link.organizationId,
              status: 'Ativo',
              phones: [body.phone],
              emails: [body.email],
              tags: ['Agendamento Público'],
            },
          });
          const companyId = company.id;

          // FIX-AGENDA-65: a Company automática já deduplicava (FIX-AGENDA-64),
          // mas o Contact era criado a cada agendamento — a mesma pessoa
          // agendando de novo duplicava o cadastro e partia o histórico.
          // Identidade é o e-mail canônico dentro do tenant: existe,
          // reutiliza (sem reescrever nome/telefone/company do cadastro);
          // não existe, cria. Busca/criação seguem best-effort com erro
          // registrado (ver AGENTS.md > "erros relevantes ficam
          // visíveis/observáveis") — o agendamento em si não falha por isso,
          // o cliente já confirmou o horário.
          const contact = await prisma.contact
            .findFirst({
              where: {
                organizationId: link.organizationId,
                // FIX-AGENDA-68: contato excluído (soft-delete) era
                // reutilizado e o lead novo nascia vinculado a cadastro
                // invisível. Excluído não reutiliza: cria um novo.
                deletedAt: null,
                email: { equals: body.email, mode: 'insensitive' },
              },
              select: { id: true },
            })
            .catch((err) => {
              logger.error(
                { err, slug: routeParam(req.params.slug, 'slug') },
                'Falha ao buscar contato existente via agendamento público',
              );
              return null;
            })
            .then(
              (existing) =>
                existing ??
                prisma.contact.create({
                  data: {
                    name: body.name,
                    email: body.email,
                    phone: body.phone,
                    organizationId: link.organizationId,
                    status: 'Ativo',
                    companyId,
                  },
                }),
            )
            .catch((err) => {
              logger.error(
                { err, slug: routeParam(req.params.slug, 'slug') },
                'Falha ao criar contato via agendamento público',
              );
              return null;
            });

          // Cria o Lead no CRM
          //
          // CORRIGIDO (Onda 2, Agente 04): `owner` gravava `link.user.name` (nome de exibição),
          // não `link.userId` (o `User.id` real). `Lead.owner` é o identificador usado por toda
          // a atribuição de posse/RBAC do CRM (round-robin em `assignment.service.ts`,
          // checagem de posse em `requireLeadOwnership.ts`, agregação "por vendedor" em
          // `AnalyticsUseCases`/`commercial-intelligence`) — gravar um nome em vez do id é a
          // mesma classe de bug já documentada para importações Bitrix
          // (`.agents/handoffs/onda-7/04-para-06-owner-bitrix-nome-nao-id.md`): o vendedor real
          // dono do link público nunca via essa reunião como sua em nenhuma tela filtrada por
          // `owner === meuUserId`, e relatórios "por vendedor" ganhavam um grupo estranho,
          // chave por nome em vez de id.
          // FIX-AGENDA-69: Company (64) e Contact (65) já deduplicavam, mas o
          // Lead era criado a cada agendamento — remarcar/segunda reunião da
          // mesma pessoa com o mesmo vendedor duplicava o cadastro e partia
          // histórico/atividades entre leads gêmeos. Lead vivo do mesmo
          // contato/dono/empresa ainda em `Reuniao_Agendada` é reutilizado
          // (sem reescrever título/status); outro status/empresa/dono cria
          // novo, como antes. `nextAction` aponta para a reunião marcada
          // nos dois casos (mesa de tratamento lê esse campo).
          const existingLead = contact
            ? await prisma.lead.findFirst({
                where: {
                  organizationId: link.organizationId,
                  contactId: contact.id,
                  companyId,
                  owner: link.userId,
                  status: 'Reuniao_Agendada',
                  deletedAt: null,
                },
                orderBy: { createdAt: 'asc' },
                select: { id: true },
              })
            : null;
          const lead = existingLead
            ? await prisma.lead.update({
                where: { id: existingLead.id, organizationId: link.organizationId },
                data: { nextAction: meetingStart, lastInteraction: new Date() },
              })
            : await prisma.lead.create({
                data: {
                  organizationId: link.organizationId,
                  status: 'Reuniao_Agendada',
                  owner: link.userId,
                  companyId,
                  contactId: contact?.id,
                  title: `Reunião: ${body.company || body.name}`,
                  nextAction: meetingStart,
                  lastInteraction: new Date(),
                  customFields: { tags: ['Agendamento Calendly'] },
                },
              });

          // 2. Cria a Atividade na Agenda do Vendedor. Ao contrário de `Lead.owner` acima,
          // `Activity.owner` é texto livre por convenção real do produto (nome de exibição,
          // não FK — ver `ActivityList.tsx`/`ownerGuard.ts`: filtro "minhas atividades",
          // exibição na lista e o feed iCal já comparam/mostram por nome), então aqui o nome é
          // o valor correto.
          const activity = await prisma.activity.create({
            data: {
              type: 'Reuniao',
              owner: cleanCopyText(hostUser.name),
              date: activityDate,
              time: body.time,
              status: 'Pendente',
              observations: `Reunião agendada via link público (${link.title})\nCliente: ${body.name} (${body.email} / ${body.phone})\nNotas: ${body.notes || 'Sem observações'}`,
              leadId: lead.id,
              organizationId: link.organizationId,
            },
          });

          return { lead, activity };
        },
      );

      // Cria o evento no Google Calendar (com Meet, quando possível) e envia a confirmação por
      // e-mail ao cliente — best-effort de propósito: a organização pode não ter conectado o
      // Google, ou o SMTP pode não estar configurado, e nenhum dos dois deveria impedir o
      // agendamento em si (o registro no CRM já está feito). ACHADO REAL: até esta mudança, a
      // mensagem de sucesso abaixo já prometia "você receberá os detalhes em seu e-mail" sem que
      // nada fosse enviado de verdade.
      const meetingEnd = new Date(meetingStart.getTime() + link.durationMin * 60_000);
      let meetUrl: string | null = null;
      let emailSent = false;
      let googleEventId: string | null = null;
      let iCalUID: string | null = null;
      try {
        const googleCalendar =
          container.resolve<GoogleCalendarServiceContract>('GoogleCalendarService');
        const event = await googleCalendar.createCalendarEvent(link.organizationId, {
          summary: link.title,
          start: meetingStart,
          end: meetingEnd,
          attendees: [body.email, hostUser.email].filter(
            (e): e is string => !!e && e.trim() !== '',
          ),
          timeZone: DEFAULT_BOOKING_TIMEZONE,
          idempotencyKey: `booking:${activity.id}`,
        });
        meetUrl = event.meetUrl;
        googleEventId = event.googleEventId;
        iCalUID = event.iCalUID;
        // FIX-CALENDARIO-10: Meet ainda provisionando — reconsulta uma vez antes do convite
        // para o cliente não receber "link em breve" quando o link já existe segundos depois.
        if (event.meetStatus === 'pending' && googleCalendar.getCalendarEvent) {
          try {
            const refreshed = await googleCalendar.getCalendarEvent(
              link.organizationId,
              googleEventId,
            );
            meetUrl = refreshed.meetUrl ?? meetUrl;
            iCalUID = refreshed.iCalUID ?? iCalUID;
          } catch {
            // Segue pending: convite sai sem link fabricado.
          }
        }

        const organizerEmail = env.SMTP_FROM || env.SMTP_USER;
        if (organizerEmail) {
          const invite = buildMeetingInviteEmail({
            uid: event.iCalUID || event.googleEventId,
            title: link.title,
            notes: body.notes || '',
            start: meetingStart,
            end: meetingEnd,
            timeZone: DEFAULT_BOOKING_TIMEZONE,
            organizerEmail,
            attendeeEmails: [body.email],
            meetUrl: event.meetUrl,
          });
          await sendEmail({
            to: body.email,
            subject: invite.subject,
            text: invite.text,
            html: invite.html,
            icalEvent: invite.icalEvent,
          });
          emailSent = true;
        }

        if (meetUrl) {
          await requestContext.run({ tenantId: link.organizationId }, () =>
            prisma.activity.update({
              where: { id: activity.id, organizationId: link.organizationId },
              data: { observations: `${activity.observations}\nGoogle Meet: ${meetUrl}` },
            }),
          );
        }
      } catch (err: any) {
        if (!(err instanceof MailerNotConfiguredError)) {
          logger.error(
            { err, linkId: link.id, bookingId: activity.id },
            'Falha ao criar evento no Google Calendar ou enviar confirmação de agendamento público.',
          );
        }
      }

      // ACH-17-04 / Entrega 4: vincula auto-agendamento público (LeadSchedulingLinkClick)
      // ao CadenceRun ativo do lead (se houver), encerrando a cadência para evitar toques redundantes.
      try {
        await requestContext.run({ tenantId: link.organizationId }, async () => {
          // FIX-AGENDA-67: `findFirst` encerrava só o primeiro run ativo — quem
          // estava em duas cadências (ou com leads duplicados do mesmo
          // e-mail/telefone) seguia recebendo toques das demais depois de
          // agendar. Todos os runs ativos casados encerram.
          const activeRuns = await prisma.cadenceRun.findMany({
            where: {
              organizationId: link.organizationId,
              status: 'Active',
              OR: [
                { leadId: lead.id },
                // E-mail legado gravado com caixa não casava o canônico e a
                // cadência seguia tocando quem já agendou (FIX-AGENDA-65).
                { lead: { contact: { email: { equals: body.email, mode: 'insensitive' } } } },
                // Telefone legado em outra grafia (formatado/DDI) não casava
                // o canônico e a cadência seguia tocando (FIX-AGENDA-66).
                ...bookingPhoneVariants(body.phone).flatMap((variant) => [
                  { lead: { contact: { phone: variant } } },
                  { lead: { contact: { whatsapp: variant } } },
                ]),
              ],
            },
          });

          for (const activeRun of activeRuns) {
            // Falha num run não impede encerrar os demais nem o agendamento.
            try {
              await prisma.cadenceCalendarEvent.create({
                data: {
                  organizationId: link.organizationId,
                  leadId: activeRun.leadId,
                  cadenceRunId: activeRun.id,
                  // ONDA-021 P0-03: sem evento real no Google, grava null — nunca um ID fabricado.
                  googleEventId: googleEventId ?? null,
                  meetUrl,
                  iCalUID,
                  confirmationEvidenceType: 'LeadSchedulingLinkClick',
                  confirmationEvidenceRef: link.id,
                  scheduledStart: meetingStart,
                  scheduledEnd: meetingEnd,
                  ownerUserId: link.userId,
                },
              });

              await prisma.cadenceRun.update({
                where: { id: activeRun.id, organizationId: link.organizationId },
                data: {
                  status: 'Completed',
                  stopReason: 'LeadReply',
                  stoppedAt: new Date(),
                },
              });
            await prisma.cadenceRun.update({
              where: { id: activeRun.id, organizationId: link.organizationId },
              data: {
                status: 'Completed',
                stopReason: 'LeadReply',
                stoppedAt: new Date(),
              },
            });

              logger.info(
                { runId: activeRun.id, leadId: activeRun.leadId, linkId: link.id },
                '[ACH-17-04] CadenceRun ativo encerrado por auto-agendamento público (LeadSchedulingLinkClick).',
              );
            } catch (runErr: any) {
              logger.warn(
                { err: runErr, linkId: link.id, runId: activeRun.id },
                '[ACH-17-04] Falha ao encerrar um CadenceRun no agendamento público; demais seguem.',
              );
            }
          }
        });
      } catch (cadenceErr: any) {
        logger.warn(
          { err: cadenceErr, linkId: link.id, leadId: lead.id },
          '[ACH-17-04] Falha ao verificar/encerrar CadenceRun ativo no agendamento público.',
        );
      }

      res.status(201).json({
        success: true,
        data: {
          bookingId: activity.id,
          leadId: lead.id,
          date: body.date,
          time: body.time,
          host: hostUser.name,
          title: link.title,
          meetUrl,
          emailSent,
          timeZone: DEFAULT_BOOKING_TIMEZONE,
          // Sem falso sucesso: só promete e-mail quando ele foi realmente enviado.
          message: emailSent
            ? 'Reunião confirmada com sucesso! Você receberá os detalhes em seu e-mail.'
            : 'Reunião confirmada com sucesso! Não foi possível enviar o e-mail de confirmação; guarde os dados desta tela.',
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);
