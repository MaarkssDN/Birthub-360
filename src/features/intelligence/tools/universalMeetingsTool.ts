import { DynamicStructuredTool } from '@langchain/core/tools';
import { z } from 'zod';
import { generateStructuredOutput } from '../../../lib/ai/gateway.js';
import { getTenantId } from '../../../lib/context.js';
import {
  createCalendarEvent,
  getCalendarEvent,
} from '../../integrations/google/google.service.js';
import { integrationSettingsRepository } from '../../../lib/integrations/integrationSettings.repository.js';
import { logger } from '../../../lib/logger.js';
import { prisma } from '../../../lib/prisma.js';
import { assertLeadInTenant } from '../../../lib/tenantFkGuard.js';
import { reconfigurationPayload } from './integrationConfigState.js';

/**
 * Hub Universal de Reuniões e Agenda (Google Calendar/Meet, Microsoft Teams Meetings, Zoom, Calendly e Agendamento nativo).
 */
export const universalMeetingsTool = new DynamicStructuredTool({
  name: 'universal_meetings_hub',
  description:
    'Agenda reuniões, gera links de convite (Google Calendar/Meet, Microsoft Teams, Zoom, Calendly e PublicBookingLink nativo) e sintetiza transcrições de reuniões com extração de próximos passos e tarefas.',
  schema: z.object({
    action: z
      .enum(['schedule_meeting', 'get_booking_links', 'synthesize_transcript', 'list_upcoming'])
      .default('schedule_meeting')
      .describe('Ação de reunião ou calendário.'),
    provider: z
      .enum(['internal', 'google_meet', 'microsoft_teams', 'zoom', 'calendly'])
      .default('google_meet')
      .describe('Provedor de videoconferência/calendário.'),
    title: z.string().optional().describe('Título da reunião.'),
    startTime: z.string().optional().describe('Data/hora de início em ISO 8601.'),
    durationMinutes: z.number().min(10).max(240).default(30).describe('Duração em minutos.'),
    leadId: z.string().optional().describe('ID do lead convidado.'),
    attendeeEmails: z.array(z.string().email()).max(50).optional().describe('E-mails dos participantes.'),
    transcript: z
      .string()
      .optional()
      .describe('Transcrição da reunião para síntese executiva e criação de follow-ups.'),
  }),
  func: async ({
    action,
    provider,
    title,
    startTime,
    durationMinutes,
    leadId,
    attendeeEmails,
    transcript,
  }) => {
    try {
      const organizationId = getTenantId();
      if (!organizationId) {
        return JSON.stringify({ error: 'Contexto de organização (tenant) ausente.' });
      }

      if (action === 'get_booking_links') {
        const [bookingLinks, googleConn, m365Setting, zoomSetting, calendlySetting] =
          await Promise.all([
            prisma.publicBookingLink.findMany({
              where: { organizationId, active: true },
              take: 10,
            }),
            prisma.googleWorkspaceConnection.findFirst({
              where: { organizationId },
              select: { email: true, scope: true },
            }),
            // Só status (booleanos + campos públicos como schedulingUrl): este JSON vai ao LLM.
            integrationSettingsRepository.getStatus(organizationId, 'microsoft365'),
            integrationSettingsRepository.getStatus(organizationId, 'zoom'),
            integrationSettingsRepository.getStatus(organizationId, 'calendly'),
          ]);

        return JSON.stringify(
          {
            success: true,
            provedores: {
              googleCalendarMeet: {
                conectado: Boolean(googleConn),
                email: googleConn?.email ?? null,
              },
              microsoftTeamsCalendar: { conectado: m365Setting.configured },
              zoom: { conectado: zoomSetting.configured },
              calendly: {
                conectado: calendlySetting.configured,
                schedulingUrl: calendlySetting.publicFields.schedulingUrl ?? null,
              },
            },
            publicBookingLinks: bookingLinks.map((b) => ({
              id: b.id,
              slug: b.slug,
              title: b.title,
              durationMinutes: b.durationMin,
            })),
          },
          null,
          2,
        );
      }

      if (action === 'list_upcoming') {
        const meetings = await prisma.activity.findMany({
          where: {
            organizationId,
            type: 'Reuniao',
            ...(leadId ? { leadId } : {}),
            date: { gte: new Date() },
          },
          orderBy: { date: 'asc' },
          take: 15,
        });

        return JSON.stringify(
          { success: true, total: meetings.length, upcomingMeetings: meetings },
          null,
          2,
        );
      }

      if (action === 'synthesize_transcript') {
        // leadId vem dos argumentos da ferramenta e a Note gravada no fim usa FK
        // simples (sem amarra de tenant): conferir antes de gastar LLM e de
        // gravar ata na timeline de lead de outra organização.
        if (leadId) {
          try {
            await assertLeadInTenant(organizationId, leadId);
          } catch {
            return JSON.stringify({ error: 'Lead vinculado não encontrado nesta organização.' });
          }
        }
        if (!transcript || transcript.trim().length < 20) {
          return JSON.stringify({
            error: 'Forneça a transcrição (transcript) da reunião para sintetizar.',
          });
        }

        let synthesis: {
          executiveSummary: string;
          keyDecisions: string[];
          objectionsRaised: string[];
          nextSteps: Array<{ task: string; owner: string; priority: 'high' | 'normal' }>;
          sentiment: 'positive' | 'neutral' | 'negative';
        };

        try {
          synthesis = await generateStructuredOutput<{
            executiveSummary: string;
            keyDecisions: string[];
            objectionsRaised: string[];
            nextSteps: Array<{ task: string; owner: string; priority: 'high' | 'normal' }>;
            sentiment: 'positive' | 'neutral' | 'negative';
          }>({
            organizationId,
            feature: 'meeting_synthesis',
            systemInstruction:
              'Você é um especialista em inteligência de reuniões B2B. Extraia resumo executivo, decisões, objeções e próximos passos acionáveis.',
            prompt: `Analise a transcrição de reunião abaixo:\n\n${transcript.slice(0, 12000)}`,
            schema: {
              type: 'object',
              properties: {
                executiveSummary: { type: 'string' },
                keyDecisions: { type: 'array', items: { type: 'string' } },
                objectionsRaised: { type: 'array', items: { type: 'string' } },
                nextSteps: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      task: { type: 'string' },
                      owner: { type: 'string' },
                      priority: { type: 'string', enum: ['high', 'normal'] },
                    },
                    required: ['task', 'owner', 'priority'],
                  },
                },
                sentiment: { type: 'string', enum: ['positive', 'neutral', 'negative'] },
              },
              required: [
                'executiveSummary',
                'keyDecisions',
                'objectionsRaised',
                'nextSteps',
                'sentiment',
              ],
            },
          });
        } catch {
          synthesis = {
            executiveSummary: transcript.slice(0, 300),
            keyDecisions: [],
            objectionsRaised: [],
            nextSteps: [{ task: 'Enviar follow-up da reunião', owner: 'Closer', priority: 'high' }],
            sentiment: 'neutral',
          };
        }

        // Salvar resumo como Nota e criar tarefas de follow-up.
        // FIX-CALENDARIO-REUNIOES-20261215: lead precisa pertencer ao tenant — sem isto, um
        // leadId de outra organização recebia nota cruzada.
        if (leadId) {
          const lead = await prisma.lead.findFirst({
            where: { id: leadId, organizationId },
            select: { id: true },
          });
          if (!lead) {
            return JSON.stringify({ error: 'Lead não encontrado nesta organização.' });
          }
          await prisma.note.create({
            data: {
              leadId,
              content: `### Ata de Reunião (${provider})\n${synthesis.executiveSummary}\n\n**Decisões:** ${synthesis.keyDecisions.join('; ')}\n**Objeções:** ${synthesis.objectionsRaised.join('; ')}`,
              author: 'Swarm Meeting Intelligence',
            },
          });
        }

        return JSON.stringify(
          {
            success: true,
            provider,
            leadId: leadId ?? null,
            synthesis,
          },
          null,
          2,
        );
      }

      // action === 'schedule_meeting'
      // Mesma guarda, antes de qualquer efeito externo (Google/Teams) e da
      // Activity com FK simples leadId: lead de outro tenant não agenda nada.
      if (leadId) {
        try {
          await assertLeadInTenant(organizationId, leadId);
        } catch {
          return JSON.stringify({ error: 'Lead vinculado não encontrado nesta organização.' });
        }
      // FIX-CALENDARIO-REUNIOES-20261215: validar lead/tenant, provedor e data ANTES de criar
      // qualquer evento externo — antes, evento Google/Teams era criado e só depois o leadId
      // era exigido (evento órfão + duplicação em retry), data inválida virava +48h em silêncio
      // e zoom/calendly retornavam sucesso sem agendar nada.
      if (provider === 'zoom' || provider === 'calendly') {
        return JSON.stringify({
          error: `Provedor ${provider} não implementado para agendamento — nenhum evento foi criado.`,
        });
      }
      if (!leadId) {
        return JSON.stringify({ error: 'leadId é obrigatório para registrar a reunião no CRM.' });
      }
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        select: { id: true },
      });
      if (!lead) {
        return JSON.stringify({ error: 'Lead não encontrado nesta organização.' });
      }
      const meetingTitle = (title || 'Reunião Comercial / Demonstração').trim();
      const start = startTime ? new Date(startTime) : new Date(Date.now() + 48 * 60 * 60 * 1000);
      if (Number.isNaN(start.getTime())) {
        return JSON.stringify({ error: 'startTime inválido (esperado ISO 8601).' });
      }
      if (start.getTime() <= Date.now()) {
        return JSON.stringify({ error: 'startTime deve estar no futuro.' });
      }
      const safeStart = start;
      const end = new Date(safeStart.getTime() + durationMinutes * 60 * 1000);

      let meetingLink: string | null = null;
      let externalEventId: string | null = null;
      let integrationWarning: Record<string, unknown> | null = null;
      let providerStatus: 'created' | 'not_connected' | 'failed' | 'internal' =
        provider === 'internal' ? 'internal' : 'failed';

      if (provider === 'google_meet') {
        // C-10/ONDA-034: delega ao serviço canônico de Google Calendar — trata refresh de
        // token, polling do link do Meet e sanitização de URL (antes: POST direto com
        // accessToken cru e sem refresh).
        const googleConn = await prisma.googleWorkspaceConnection.findFirst({
          where: { organizationId },
          select: { id: true },
        });
        if (!googleConn) {
          providerStatus = 'not_connected';
          integrationWarning = {
            provider,
            message: 'Google Workspace não conectado — reunião registrada só no CRM, sem evento/Meet.',
          };
        }
        if (googleConn) {
          try {
            const event = await createCalendarEvent(organizationId, {
              summary: meetingTitle,
              start: safeStart,
              end,
              attendees: attendeeEmails ?? [],
              idempotencyKey: `universal:${leadId}:${safeStart.toISOString()}`,
            });
            externalEventId = event.googleEventId;
            meetingLink = event.meetUrl;
            providerStatus = 'created';
            if (event.meetStatus === 'pending') {
              // FIX-CALENDARIO-11 (lote 53): reconsulta uma vez antes de avisar pending —
              // mesmo padrão de cadência (9) e booking (10); link pronto não vira aviso falso.
              try {
                const refreshed = await getCalendarEvent(organizationId, event.googleEventId);
                if (refreshed.meetUrl) {
                  meetingLink = refreshed.meetUrl;
                }
              } catch {
                // Segue pending com aviso abaixo.
              }
            }
            if (event.meetStatus === 'pending' && !meetingLink) {
              integrationWarning = {
                provider,
                message:
                  'Evento criado no Google Calendar, mas o link do Meet ainda está provisionando — reconsulte o evento antes de enviar o convite.',
              };
            }
          } catch (err) {
            providerStatus = 'failed';
            integrationWarning = {
              provider,
              message: 'Falha ao criar evento no Google Calendar — reunião registrada só no CRM.',
            };
            logger.warn(
              { err },
              'Falha ao criar evento no Google Calendar via serviço canônico; registrando no CRM.',
            );
          }
        }
      } else if (provider === 'microsoft_teams') {
        // Ilegível ≠ não configurado: sem chamada ao Graph; reunião fica só no CRM + aviso.
        const m365 = await integrationSettingsRepository.lookup(organizationId, 'microsoft365');
        if (m365.state === 'unreadable') {
          integrationWarning = reconfigurationPayload('microsoft365', m365.message);
        }
        const cfg: Record<string, string> = m365.state === 'configured' ? m365.values : {};
        const accessToken = typeof cfg.accessToken === 'string' ? cfg.accessToken.trim() : '';
        // FIX-CALENDARIO-REUNIOES-6: token estático do Graph expira em ~1h sem refresh —
        // detectar pelo claim exp do JWT antes de chamar, com aviso acionável.
        const tokenExpired = (() => {
          if (!accessToken) return false;
          try {
            const payload = JSON.parse(
              Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8'),
            ) as { exp?: number };
            return typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now();
          } catch {
            return false;
          }
        })();
        if (tokenExpired && !integrationWarning) {
          providerStatus = 'not_connected';
          integrationWarning = {
            provider,
            message:
              'Token do Microsoft 365 expirado — reconecte em Integrações; reunião registrada só no CRM, sem evento Teams.',
          };
        }
        if (!accessToken && !integrationWarning) {
          providerStatus = 'not_connected';
          integrationWarning = {
            provider,
            message: 'Microsoft 365 não configurado — reunião registrada só no CRM, sem evento Teams.',
          };
        }
        if (accessToken && !tokenExpired) {
          try {
            const res = await fetch('https://graph.microsoft.com/v1.0/me/events', {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                subject: meetingTitle,
                start: { dateTime: safeStart.toISOString(), timeZone: 'UTC' },
                end: { dateTime: end.toISOString(), timeZone: 'UTC' },
                isOnlineMeeting: true,
                onlineMeetingProvider: 'teamsForBusiness',
                attendees: (attendeeEmails ?? []).map((email) => ({
                  emailAddress: { address: email },
                  type: 'required',
                })),
              }),
              signal: AbortSignal.timeout(10000),
            });
            if (res.ok) {
              const eventData = (await res.json()) as {
                id?: string;
                onlineMeeting?: { joinUrl?: string };
              };
              externalEventId = eventData.id ?? null;
              meetingLink = eventData.onlineMeeting?.joinUrl ?? null;
              providerStatus = 'created';
            } else if (res.status === 401 || res.status === 403) {
              providerStatus = 'not_connected';
              integrationWarning = {
                provider,
                message: `Token do Microsoft 365 recusado (HTTP ${res.status}) — reconecte em Integrações; reunião registrada só no CRM.`,
              };
            } else {
              providerStatus = 'failed';
              integrationWarning = {
                provider,
                message: `Microsoft Graph recusou a criação do evento (HTTP ${res.status}) — reunião registrada só no CRM.`,
              };
            }
          } catch (err) {
            providerStatus = 'failed';
            integrationWarning = {
              provider,
              message: 'Falha ao criar reunião no Microsoft Teams — registrada só no CRM.',
            };
            logger.warn(
              { err },
              'Falha ao criar reunião no Microsoft Teams Graph API; registrando no CRM.',
            );
          }
        }
      }

      const activity = await prisma.activity.create({
        data: {
          organizationId,
          type: 'Reuniao',
          status: 'Pendente',
          owner: 'Swarm Meetings',
          date: safeStart,
          leadId,
          observations: `Título: ${meetingTitle} | Provedor: ${provider} | Duração: ${durationMinutes}min | Participantes: ${(attendeeEmails ?? []).join(', ') || 'N/A'}${meetingLink ? ` | Link: ${meetingLink}` : ''}`,
        },
      });

      return JSON.stringify(
        {
          success: true,
          activityId: activity.id,
          provider,
          title: meetingTitle,
          startTime: safeStart.toISOString(),
          endTime: end.toISOString(),
          meetingLink,
          externalEventId,
          externalEventCreated: providerStatus === 'created',
          providerStatus,
          ...(integrationWarning ? { integrationWarning } : {}),
        },
        null,
        2,
      );
    } catch (error) {
      logger.error({ error, action, provider }, 'Erro em universalMeetingsTool');
      return JSON.stringify({
        error: 'Falha na ferramenta universal de reuniões.',
        details: error instanceof Error ? error.message : String(error),
      });
    }
  },
});
