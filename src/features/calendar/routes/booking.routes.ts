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
    input: { summary: string; start: Date; end: Date; attendees?: string[] },
  ): Promise<{ googleEventId: string; meetUrl: string | null; iCalUID: string | null }>;
}

const DEFAULT_BOOKING_TIMEZONE = 'America/Sao_Paulo';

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
  name: z.string().min(2, 'Nome é obrigatório'),
  email: z.string().email('E-mail inválido'),
  phone: z.string().min(8, 'Telefone é obrigatório'),
  company: z.string().optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data deve estar no formato YYYY-MM-DD'),
  time: z.string().regex(/^\d{2}:\d{2}$/, 'Horário deve estar no formato HH:mm'),
  notes: z.string().max(500).optional(),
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
 * CORRIGIDO (Onda 2, Agente 04, achado real): na época `PublicBookingLink` ainda não tinha RLS
 * (passou a ter na migration `20260908090000_public_booking_link_create_and_rls` — ver
 * `findPublicBookingLinkBySlug` abaixo), mas `User`/`Organization` já tinham FORCE ROW LEVEL
 * SECURITY (`prisma/migrations/20260722020322_enable_rls`) e a policy exige `app.current_tenant_id`
 * OU `app.bypass_rls` setados. As duas rotas públicas abaixo faziam `include: { user: ...,
 * organization: ... }` numa query SEM NENHUM `requestContext.run` — sem tenant conhecido (é
 * exatamente esse o ponto de uma rota pública) e sem bypass, a policy de RLS bloqueia a visão da
 * relação, `link.user`/`link.organization` chegam como algo que não sustenta `.name` e o handler
 * lança (`Cannot read properties of null`), capturado só pelo `catch(err){next(err)}` genérico —
 * ou seja, TODO agendamento público (GET e POST) devolvia erro 500 em produção, sempre, sem
 * nenhum log específico apontando a causa. Mesma classe de bug já documentada e corrigida em
 * `followUp.worker.ts`/`syncRules.ts` para descoberta cross-tenant pré-tenant. ATENÇÃO (correção
 * categoria E, 13 Nilo, 2026-12-14): o slug NÃO é credencial opaca nem não-adivinhável — é
 * escolhido pelo usuário (`bookingLinkSchema`: 3–50 chars `[a-z0-9-]`), ou seja, é um endereço
 * público enumerável por desenho, diferente do `publicToken` uuid de `CrmCommercialDocument`.
 * O bypass aqui não se apoia em segredo do slug: apoia-se em `User`/`Organization` estarem em
 * `BYPASS_RLS_ALLOWED_MODELS` (`src/lib/prisma-interceptors.ts`) para este bootstrap, em os ids
 * virem do link já resolvido (nunca do payload público) e no `select` estreito
 * (name/email/image/role + name), do qual a resposta pública expõe só name/role/organization.
 * Risco residual de enumeração de slug registrado no plano Semgrep PR-C (categoria E).
 * Corrigido carregando `user`/`organization` como consultas próprias
 * sob bypass (nunca via `include` na mesma chamada de `PublicBookingLink`, cujo model não está no
 * allowlist e não propagaria o bypass para o JOIN em produção).
 */
async function loadBookingHost(userId: string, organizationId: string) {
  // nosemgrep: birthub.no-bypass-rls-outside-allowlist -- categoria E | models User+Organization (BYPASS_RLS_ALLOWED_MODELS) | rota publica pre-tenant: ids vindos do link resolvido, select estreito, resposta expoe so name/role/organization | dono 13 Nilo + 99 Vito | revisao 2027-01-13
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
 * ter RLS real (ver `BYPASS_RLS_ALLOWED_MODELS` em `src/lib/prisma-interceptors.ts` e a migration
 * `20260908090000_public_booking_link_create_and_rls`). Mesmo padrão de `loadBookingHost` acima —
 * o lookup pelo slug roda ANTES de qualquer tenant conhecido (é exatamente esse o ponto de
 * uma rota pública), então precisa do mesmo bypass; o restante do fluxo de cada rota já escopa por
 * `link.organizationId` normalmente. O slug é endereço público escolhido pelo usuário
 * (`bookingLinkSchema`), NÃO credencial opaca: quem conhece/adivinha o slug vê a página pública
 * de agendamento (host/organização/horários) e pode agendar — exposição intencional do produto,
 * com risco residual de enumeração/spam registrado no plano Semgrep PR-C (categoria E); nenhuma
 * escrita roda sob este bypass.
 */
async function findPublicBookingLinkBySlug(slug: string) {
  // nosemgrep: birthub.no-bypass-rls-outside-allowlist -- categoria E | model PublicBookingLink (BYPASS_RLS_ALLOWED_MODELS) | rota publica pre-tenant: lookup unico por slug publico (endereco enumeravel, nao credencial), sem escrita sob bypass, restante escopado por link.organizationId | dono 13 Nilo + 99 Vito | revisao 2027-01-13
  return requestContext.run({ bypassRls: true }, () =>
    prisma.publicBookingLink.findUnique({ where: { slug } }),
  );
}

// Consulta dados do link público e horários disponíveis
publicBookingRouter.get(
  '/:slug',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const link = await findPublicBookingLinkBySlug(routeParam(req.params.slug, 'slug'));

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

      // Horários de atendimento padrão (09:00 às 18:00 de segunda a sexta)
      const standardSlots = [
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
      ];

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
          availableSlots: standardSlots,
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
      const link = await findPublicBookingLinkBySlug(routeParam(req.params.slug, 'slug'));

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
          const activityDate = new Date(`${body.date}T${body.time}:00`);
          const conflict = await prisma.activity.findFirst({
            where: {
              organizationId: link.organizationId,
              owner: hostUser.name,
              date: activityDate,
              time: body.time,
              status: { not: 'Cancelada' },
            },
          });
          if (conflict) {
            throw new AppError(
              'Este horário acabou de ser reservado por outra pessoa. Escolha outro horário.',
              409,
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
          const company = await prisma.company.upsert({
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
          const contact = await prisma.contact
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
          const lead = await prisma.lead.create({
            data: {
              organizationId: link.organizationId,
              status: 'Reuniao_Agendada',
              owner: link.userId,
              companyId,
              contactId: contact?.id,
              title: `Reunião: ${body.company || body.name}`,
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
              owner: hostUser.name,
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
      const meetingStart = new Date(`${body.date}T${body.time}:00`);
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
        }

        if (meetUrl) {
          await requestContext.run({ tenantId: link.organizationId }, () =>
            prisma.activity.update({
              where: { id: activity.id },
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
          message: 'Reunião confirmada com sucesso! Você receberá os detalhes em seu e-mail.',
        },
      });
    } catch (err: any) {
      next(err);
    }
  },
);
