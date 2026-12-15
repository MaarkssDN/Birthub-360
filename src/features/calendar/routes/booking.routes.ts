import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { env } from '../../../config/env.js';
import { requestContext } from '../../../lib/async-context.js';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import { MailerNotConfiguredError, sendEmail } from '../../../lib/email/mailer.js';
import { buildMeetingInviteEmail } from '../../../lib/email/meetingInvite.js';
import { logger } from '../../../lib/logger.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import { container } from '../../../shared/di/container.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import {
  type AuthRequest,
  authenticateToken,
} from '../../../shared/middlewares/authenticateToken.js';
import { requireTenant } from '../../../shared/middlewares/authorization.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import {
  BOOKING_BUFFER_MIN,
  BOOKING_TIMEZONE,
  bookingWallTimeToUtc,
  computeAvailableSlots,
  computeBookingReminderPlan,
  validateBookingSlot,
  type BookingSlotRejection,
  type BusyInterval,
} from '../booking-availability.js';
import { planBookingReminders } from '../booking-reminders.js';
import { publicBookingIdempotency } from '../booking-idempotency.js';
import { bookingLockKey } from '../booking-lock.js';
import { issueBookingManageToken, verifyBookingManageToken } from '../booking-manage-token.js';
import { publicBookingGetLimiter, publicBookingPostLimiter } from '../booking-rate-limit.js';
import { publicBookingPath, resolveBookingSlug } from '../booking-slug.js';

// Estrutural, não importado de src/features/integrations/** (no-cross-feature-imports) — espelha
// só o método que este router consome de `google.service.ts`, resolvido via DI container
// (registrado em src/shared/di/setup.ts). Mesmo padrão já usado por agent.routes.ts.
interface GoogleCalendarServiceContract {
  createCalendarEvent(
    organizationId: string,
    input: { summary: string; start: Date; end: Date; attendees?: string[] },
  ): Promise<{ googleEventId: string; meetUrl: string | null; iCalUID: string | null }>;
}

const DEFAULT_BOOKING_TIMEZONE = BOOKING_TIMEZONE;

// Schema para criação/atualização de link de agendamento
const bookingLinkSchema = z.object({
  slug: z
    .string()
    .min(3)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Slug deve conter apenas letras minúsculas, números e hifens'),
  title: z.string().min(3).max(100),
  description: z.string().max(500).optional(),
  durationMin: z.number().int().min(15).max(120).default(30),
  active: z.boolean().default(true),
});

// Schema para alternar ativo/inativo de um link já existente
const bookingLinkActiveSchema = z.object({
  active: z.boolean(),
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
  return prisma.publicBookingLink.update({
    where: { id: link.id },
    data: { active },
  });
}

// Schema para realização pública de agendamento
const publicBookSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().min(2, 'Nome é obrigatório').max(120)),
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  phone: z
    .string()
    .transform((value) => {
      const digits = value.replace(/\D/g, '');
      // BR sem DDI: 10/11 dígitos ganham +55; já com DDI fica como está.
      return digits.length === 10 || digits.length === 11 ? `+55${digits}` : `+${digits}`;
    })
    .refine((value) => value.length >= 12, 'Telefone é obrigatório'),
  company: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(z.string().max(120))
    .optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Horário deve estar no formato HH:mm'),
  notes: z.string().max(500).optional(),
  // Honeypot anti-spam: campo invisível p/ humanos; bot que preenche é recusado.
  website: z.string().max(200).optional(),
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
      // publicPath escopado: o modal copia/exibe a URL canônica, não a legada.
      res.json({
        success: true,
        data: links.map((link) => ({
          ...link,
          publicPath: publicBookingPath(link.organizationId, link.slug),
        })),
      });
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

      // Unicidade composta (organizationId, slug): o mesmo slug em outra
      // organização coexiste sem sufixo nem vazamento; 409 só na própria org.
      const resolution = await resolveBookingSlug(
        parsed.slug,
        organizationId,
        (orgId, slug) =>
          prisma.publicBookingLink.findUnique({
            where: { organizationId_slug: { organizationId: orgId, slug } },
            select: { id: true },
          }),
      );
      if (resolution.kind === 'conflict-own-org') {
        throw new AppError(
          `O link personalizado "${publicBookingPath(organizationId, parsed.slug)}" já está em uso na sua organização. Escolha outro slug.`,
          409,
        );
      }

      const link = await prisma.publicBookingLink.create({
        data: {
          ...parsed,
          slug: resolution.slug,
          userId,
          organizationId,
        },
      });
      res
        .status(201)
        .json({ success: true, data: { ...link, slugAdjusted: resolution.slugAdjusted, publicPath: publicBookingPath(organizationId, link.slug) } });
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
        routeParam(req.params.id, 'id'),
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
      await prisma.publicBookingLink.deleteMany({
        where: { id: routeParam(req.params.id, 'id'), organizationId, userId },
      });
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
async function findPublicBookingLinkBySlug(slug: string, organizationId?: string) {
  return requestContext.run({ bypassRls: true }, async () => {
    if (organizationId) {
      // URL canônica escopada: resolve só dentro da organização da URL.
      return prisma.publicBookingLink.findUnique({
        where: { organizationId_slug: { organizationId, slug } },
      });
    }
    // Rota legada /book/:slug: só resolve se o slug for inequívoco. Com o
    // mesmo slug em duas orgs, devolve null (404) em vez de escolher uma
    // organização arbitrariamente ou vazar a existência das outras.
    const matches = await prisma.publicBookingLink.findMany({
      where: { slug },
      take: 2,
    });
    return matches.length === 1 ? matches[0] : null;
  });
}

function bookingLinkParams(req: Request): { slug: string; organizationId?: string } {
  return {
    slug: routeParam(req.params.slug, 'slug'),
    organizationId:
      typeof req.params.organizationId === 'string' ? req.params.organizationId : undefined,
  };
}

const SLOT_REJECTION_MESSAGES: Record<BookingSlotRejection, string> = {
  invalid_date: 'Data inválida.',
  weekend: 'Não há horários disponíveis em fins de semana.',
  outside_window: 'Horário fora da janela de atendimento (seg–sex, 09:00–12:00 e 14:00–18:00).',
  too_soon: 'Escolha um horário com pelo menos 2 horas de antecedência.',
  too_far: 'Escolha um horário dentro dos próximos 60 dias.',
  conflict: 'Este horário acabou de ser reservado por outra pessoa. Escolha outro horário.',
};

/**
 * Intervalos ocupados do host no dia (Activity não cancelada). O fim é
 * inferido do durationMin do link — Activity não persiste duração/fim
 * (dívida R5 da spec; persistir exige schema do dono de schema).
 */
async function loadHostBusyIntervals(
  client: Pick<typeof prisma, 'activity'>,
  organizationId: string,
  hostName: string,
  date: string,
  durationMin: number,
  excludeActivityId?: string,
): Promise<BusyInterval[]> {
  const dayStart = bookingWallTimeToUtc(date, '00:00');
  const dayEnd = new Date(dayStart.getTime() + 24 * 60 * 60_000);
  const activities = await client.activity.findMany({
    where: {
      organizationId,
      owner: hostName,
      date: { gte: dayStart, lt: dayEnd },
      status: { not: 'Cancelada' },
    },
    select: { id: true, date: true, time: true },
  });
  return activities
    .filter((activity) => activity.id !== excludeActivityId)
    .map((activity) => {
      const start = activity.time
        ? bookingWallTimeToUtc(date, activity.time)
        : new Date(activity.date);
      return { start, end: new Date(start.getTime() + durationMin * 60_000) };
    });
}

// Consulta dados do link público e horários disponíveis
publicBookingRouter.get(
  ['/:slug', '/org/:organizationId/:slug'],
  publicBookingGetLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { slug: linkSlug, organizationId: linkOrgId } = bookingLinkParams(req);
      const link = await findPublicBookingLinkBySlug(linkSlug, linkOrgId);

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

      // Disponibilidade real do dia pedido (Fatia 1): seg–sex 09–12/14–18
      // America/Sao_Paulo, antecedência 2h–60d, buffer de 15min e agenda do
      // host consultada — substitui a lista fixa que ignorava a agenda real.
      const requestedDate =
        typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
          ? req.query.date
          : new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIMEZONE }).format(new Date());
      const busy = await requestContext.run({ tenantId: link.organizationId }, () =>
        loadHostBusyIntervals(
          prisma,
          link.organizationId,
          user.name,
          requestedDate,
          link.durationMin,
        ),
      );
      const availableSlots = computeAvailableSlots({
        date: requestedDate,
        durationMin: link.durationMin,
        busy,
      });

      res.json({
        success: true,
        data: {
          id: link.id,
          slug: link.slug,
          publicPath: publicBookingPath(link.organizationId, link.slug),
          title: link.title,
          description: link.description,
          durationMin: link.durationMin,
          date: requestedDate,
          timeZone: BOOKING_TIMEZONE,
          bufferMin: BOOKING_BUFFER_MIN,
          host: {
            name: user.name,
            role: user.role,
            organization: organization.name,
          },
          availableSlots,
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);

// Realiza o agendamento público pelo cliente
publicBookingRouter.post(
  ['/:slug', '/org/:organizationId/:slug'],
  publicBookingPostLimiter,
  publicBookingIdempotency,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { slug: linkSlug, organizationId: linkOrgId } = bookingLinkParams(req);
      const link = await findPublicBookingLinkBySlug(linkSlug, linkOrgId);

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
      if (body.website?.trim()) {
        throw new AppError('Não foi possível concluir o agendamento.', 400);
      }

      // Todo o restante roda dentro do tenant real do link (`link.organizationId`, descoberto
      // pelo slug opaco acima — mesmo modelo de confiança do lookup de `BitrixConnection`/
      // `CrmCommercialDocument` por token) — nunca com bypass. `Company`/`Contact`/`Lead`/
      // `Activity` são `tenantModels` (ver `src/lib/prisma.ts`): a extensão do Prisma já injeta
      // `organizationId: link.organizationId` sozinha em cada `create`/`upsert` aqui dentro.
      const activityDate = bookingWallTimeToUtc(body.date, body.time);
      const { lead, activity } = await requestContext.run(
        { tenantId: link.organizationId },
        // Transação + advisory lock por host+dia (R4): dois POSTs simultâneos
        // no mesmo slot serializam aqui; o segundo revalida e recebe 409, sem
        // criar Company/Contact/Lead órfãos.
        () =>
          runInTransaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bookingLockKey(link.organizationId, link.userId, body.date)}))`;
            const busy = await loadHostBusyIntervals(
              tx,
              link.organizationId,
              hostUser.name,
              body.date,
              link.durationMin,
            );
            const rejection = validateBookingSlot({
              date: body.date,
              time: body.time,
              durationMin: link.durationMin,
              busy,
            });
            if (rejection) {
              throw new AppError(
                SLOT_REJECTION_MESSAGES[rejection],
                rejection === 'conflict' ? 409 : 400,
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
            const companySlugSource = (body.company?.trim() || body.name)
              .toLowerCase()
              .replace(/\s+/g, '-');
            const company = await tx.company.upsert({
              where: { id: `auto-${link.organizationId}-${companySlugSource}` },
              update: {},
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

            // Cria o contato. Erro aqui não é mais engolido em silêncio (ver AGENTS.md > "erros
            // relevantes ficam visíveis/observáveis") — o agendamento em si ainda não falha por
            // causa disso (o cliente já confirmou o horário), mas fica registrado para
            // investigação real.
            // Dedup de contato (deliberação Fatia 1): mesmo e-mail na mesma org
            // reaproveita o Contact existente em vez de duplicar a cada booking.
            const existingContact = await tx.contact.findFirst({
              where: {
                organizationId: link.organizationId,
                email: { equals: body.email, mode: 'insensitive' },
              },
            });
            const contact =
              existingContact ??
              (await tx.contact
                .create({
                  data: {
                    name: body.name,
                    email: body.email,
                    phone: body.phone,
                    organizationId: link.organizationId,
                    status: 'Ativo',
                    companyId,
                  },
                })
                .catch((err) => {
                  logger.error(
                    { err, slug: routeParam(req.params.slug, 'slug') },
                    'Falha ao criar contato via agendamento público',
                  );
                  return null;
                }));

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
            // Dedup de lead: lead aberto do mesmo contato com o mesmo host é
            // reaproveitado (sem Deal automático — deliberação Fatia 1; Deal
            // condicional é evolução futura).
            const existingLead = contact
              ? await tx.lead.findFirst({
                  where: {
                    organizationId: link.organizationId,
                    contactId: contact.id,
                    owner: link.userId,
                    status: 'Reuniao_Agendada',
                    closedAt: null,
                  },
                })
              : null;
            const lead =
              existingLead ??
              (await tx.lead.create({
                data: {
                  organizationId: link.organizationId,
                  status: 'Reuniao_Agendada',
                  owner: link.userId,
                  companyId,
                  contactId: contact?.id,
                  title: `Reunião: ${body.company || body.name}`,
                  customFields: { tags: ['Agendamento Calendly'] },
                },
              }));

            // 2. Cria a Atividade na Agenda do Vendedor. Ao contrário de `Lead.owner` acima,
            // `Activity.owner` é texto livre por convenção real do produto (nome de exibição,
            // não FK — ver `ActivityList.tsx`/`ownerGuard.ts`: filtro "minhas atividades",
            // exibição na lista e o feed iCal já comparam/mostram por nome), então aqui o nome é
            // o valor correto.
            const activity = await tx.activity.create({
              data: {
                type: 'Reuniao',
                owner: hostUser.name,
                date: activityDate,
                time: body.time,
                status: 'Pendente',
                observations: `Reunião agendada via link público (${link.title})\nCliente: ${body.name} (${body.email} / ${body.phone})\nNotas: ${body.notes || 'Sem observações'}`,
                leadId: lead.id,
                organizationId: link.organizationId,
              },
            });

            // Auditoria do fluxo na timeline do lead (mesma transação):
            // quem agendou, p/ quando e com qual host — sem e-mail/telefone.
            await tx.timelineEvent.create({
              data: {
                type: 'activity',
                description: `Reunião agendada via link público "${link.title}" para ${body.date} às ${body.time} (${DEFAULT_BOOKING_TIMEZONE}) com ${hostUser.name}.`,
                leadId: lead.id,
              },
            });

            return { lead, activity };
          }),
      );

      // Cria o evento no Google Calendar (com Meet, quando possível) e envia a confirmação por
      // e-mail ao cliente — best-effort de propósito: a organização pode não ter conectado o
      // Google, ou o SMTP pode não estar configurado, e nenhum dos dois deveria impedir o
      // agendamento em si (o registro no CRM já está feito). ACHADO REAL: até esta mudança, a
      // mensagem de sucesso abaixo já prometia "você receberá os detalhes em seu e-mail" sem que
      // nada fosse enviado de verdade.
      const meetingStart = activityDate;
      const meetingEnd = new Date(meetingStart.getTime() + link.durationMin * 60_000);
      let meetUrl: string | null = null;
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
        });
        meetUrl = event.meetUrl;
        googleEventId = event.googleEventId;
        iCalUID = event.iCalUID;
        if (meetUrl) {
          await requestContext.run({ tenantId: link.organizationId }, () =>
            prisma.activity.update({
              where: { id: activity.id },
              data: { observations: `${activity.observations}\nGoogle Meet: ${meetUrl}` },
            }),
          );
        }
      } catch (err: any) {
        logger.error(
          { err, linkId: link.id, bookingId: activity.id },
          'Falha ao criar evento no Google Calendar do agendamento público (confirmação segue por e-mail/ICS).',
        );
      }

      const manageToken = issueBookingManageToken(
        activity.id,
        meetingStart,
        env.BETTER_AUTH_SECRET,
      );
      const manageUrl = manageToken
        ? `${req.protocol}://${req.get('host')}${publicBookingPath(link.organizationId, link.slug)}?manage=${encodeURIComponent(manageToken.token)}`
        : null;

      // Confirmação desacoplada do Google (R6): ICS próprio com UID estável
      // (compatível Google/Outlook) sai mesmo se o Google falhar.
      try {
        const organizerEmail = env.SMTP_FROM || env.SMTP_USER;
        if (organizerEmail) {
          const invite = buildMeetingInviteEmail({
            uid: iCalUID || googleEventId || `booking-${activity.id}@birthhub360`,
            title: link.title,
            notes: [
              body.notes || '',
              manageUrl ? `Gerenciar (cancelar/reagendar): ${manageUrl}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            start: meetingStart,
            end: meetingEnd,
            timeZone: DEFAULT_BOOKING_TIMEZONE,
            organizerEmail,
            attendeeEmails: [body.email],
            meetUrl,
          });
          await sendEmail({
            to: body.email,
            subject: invite.subject,
            text: invite.text,
            html: invite.html,
            icalEvent: invite.icalEvent,
          });
        }
      } catch (err: any) {
        if (!(err instanceof MailerNotConfiguredError)) {
          logger.error(
            { err, linkId: link.id, bookingId: activity.id },
            'Falha ao enviar confirmação por e-mail do agendamento público.',
          );
        }
      }

      // ACH-17-04 / Entrega 4: vincula auto-agendamento público (LeadSchedulingLinkClick)
      // ao CadenceRun ativo do lead (se houver), encerrando a cadência para evitar toques redundantes.
      try {
        await requestContext.run({ tenantId: link.organizationId }, async () => {
          const activeRun = await prisma.cadenceRun.findFirst({
            where: {
              organizationId: link.organizationId,
              status: 'Active',
              OR: [
                { leadId: lead.id },
                { lead: { contact: { email: body.email } } },
                { lead: { contact: { phone: body.phone } } },
                { lead: { contact: { whatsapp: body.phone } } },
              ],
            },
          });

          if (activeRun) {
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
              where: { id: activeRun.id },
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
          timeZone: BOOKING_TIMEZONE,
          reminderPlan: planBookingReminders({
            bookingId: activity.id,
            start: meetingStart,
            recipientEmail: body.email,
          }),
          manageToken,
          message: 'Reunião confirmada com sucesso! Você receberá os detalhes em seu e-mail.',
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);

const bookingCancelSchema = z.object({ token: z.string().min(10).max(500) });

// Cancelamento público pelo token assinado emitido na confirmação (R7).
publicBookingRouter.post(
  ['/:slug/cancel', '/org/:organizationId/:slug/cancel'],
  publicBookingPostLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { token } = bookingCancelSchema.parse(req.body);
      const verified = verifyBookingManageToken(token, env.BETTER_AUTH_SECRET);
      if (!verified) {
        throw new AppError('Link de cancelamento inválido ou expirado.', 400);
      }
      const { slug: linkSlug, organizationId: linkOrgId } = bookingLinkParams(req);
      const link = await findPublicBookingLinkBySlug(linkSlug, linkOrgId);
      if (!link?.active) {
        throw new AppError('Link de agendamento não encontrado ou inativo.', 404);
      }
      const cancelled = await requestContext.run({ tenantId: link.organizationId }, async () => {
        const activity = await prisma.activity.findFirst({
          where: { id: verified.activityId, organizationId: link.organizationId },
        });
        if (!activity || activity.status === 'Cancelada') return null;
        const updated = await prisma.activity.update({
          where: { id: activity.id },
          data: { status: 'Cancelada' },
        });
        if (activity.leadId) {
          await prisma.timelineEvent.create({
            data: {
              type: 'activity',
              description: `Reunião do link público "${link.title}" cancelada pelo visitante.`,
              leadId: activity.leadId,
            },
          });
        }
        return updated;
      });
      if (!cancelled) {
        throw new AppError('Agendamento não encontrado ou já cancelado.', 404);
      }
      res.json({ success: true, data: { cancelled: true, bookingId: cancelled.id } });
    } catch (err: any) {
      next(err);
    }
  },
);

const bookingRescheduleSchema = z.object({
  token: z.string().min(10).max(500),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Horário deve estar no formato HH:mm'),
});

// Reagendamento público pelo token assinado: revalida janela/conflito com
// lock do novo dia, exclui a própria Activity do conflito e recalcula
// lembretes/token p/ o novo início.
publicBookingRouter.post(
  ['/:slug/reschedule', '/org/:organizationId/:slug/reschedule'],
  publicBookingPostLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = bookingRescheduleSchema.parse(req.body);
      const verified = verifyBookingManageToken(body.token, env.BETTER_AUTH_SECRET);
      if (!verified) {
        throw new AppError('Link de reagendamento inválido ou expirado.', 400);
      }
      const { slug: linkSlug, organizationId: linkOrgId } = bookingLinkParams(req);
      const link = await findPublicBookingLinkBySlug(linkSlug, linkOrgId);
      if (!link?.active) {
        throw new AppError('Link de agendamento não encontrado ou inativo.', 404);
      }
      const hostUser = await requestContext.run({ bypassRls: true }, () =>
        prisma.user.findUnique({
          where: { id: link.userId },
          select: { name: true, email: true, image: true, role: true },
        }),
      );
      if (!hostUser) throw new AppError('Anfitrião não encontrado.', 404);

      const updated = await requestContext.run({ tenantId: link.organizationId }, () =>
        runInTransaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${bookingLockKey(link.organizationId, link.userId, body.date)}))`;
          const activity = await tx.activity.findFirst({
            where: { id: verified.activityId, organizationId: link.organizationId },
          });
          if (!activity || activity.status === 'Cancelada') return null;
          const busy = await loadHostBusyIntervals(
            tx,
            link.organizationId,
            hostUser.name,
            body.date,
            link.durationMin,
            activity.id,
          );
          const rejection = validateBookingSlot({
            date: body.date,
            time: body.time,
            durationMin: link.durationMin,
            busy,
          });
          if (rejection) {
            throw new AppError(
              SLOT_REJECTION_MESSAGES[rejection],
              rejection === 'conflict' ? 409 : 400,
            );
          }
          const moved = await tx.activity.update({
            where: { id: activity.id },
            data: { date: bookingWallTimeToUtc(body.date, body.time), time: body.time },
          });
          if (activity.leadId) {
            await tx.timelineEvent.create({
              data: {
                type: 'activity',
                description: `Reunião do link público "${link.title}" reagendada pelo visitante para ${body.date} às ${body.time} (${BOOKING_TIMEZONE}).`,
                leadId: activity.leadId,
              },
            });
          }
          return moved;
        }),
      );
      if (!updated) {
        throw new AppError('Agendamento não encontrado ou já cancelado.', 404);
      }
      const meetingStart = bookingWallTimeToUtc(body.date, body.time);
      res.json({
        success: true,
        data: {
          rescheduled: true,
          bookingId: updated.id,
          date: body.date,
          time: body.time,
          timeZone: BOOKING_TIMEZONE,
          reminderPlan: computeBookingReminderPlan(meetingStart),
          manageToken: issueBookingManageToken(updated.id, meetingStart, env.BETTER_AUTH_SECRET),
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);

// Leitura do agendamento pelo token (link do e-mail de confirmação).
publicBookingRouter.get(
  ['/:slug/manage', '/org/:organizationId/:slug/manage'],
  publicBookingGetLimiter,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const token = typeof req.query.token === 'string' ? req.query.token : '';
      const verified = verifyBookingManageToken(token, env.BETTER_AUTH_SECRET);
      if (!verified) {
        throw new AppError('Link de gerenciamento inválido ou expirado.', 400);
      }
      const { slug: linkSlug, organizationId: linkOrgId } = bookingLinkParams(req);
      const link = await findPublicBookingLinkBySlug(linkSlug, linkOrgId);
      if (!link?.active) {
        throw new AppError('Link de agendamento não encontrado ou inativo.', 404);
      }
      const hostUser = await requestContext.run({ bypassRls: true }, () =>
        prisma.user.findUnique({
          where: { id: link.userId },
          select: { name: true, email: true, image: true, role: true },
        }),
      );
      const activity = await requestContext.run({ tenantId: link.organizationId }, () =>
        prisma.activity.findFirst({
          where: { id: verified.activityId, organizationId: link.organizationId },
        }),
      );
      if (!activity) throw new AppError('Agendamento não encontrado.', 404);
      const start = new Date(activity.date);
      res.json({
        success: true,
        data: {
          bookingId: activity.id,
          host: hostUser?.name ?? '',
          title: link.title,
          date: new Intl.DateTimeFormat('en-CA', { timeZone: BOOKING_TIMEZONE }).format(start),
          time: activity.time ?? '',
          status: activity.status,
          timeZone: BOOKING_TIMEZONE,
          reminderPlan: computeBookingReminderPlan(start),
          manageToken: { token, expiresAt: start.toISOString() },
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);
