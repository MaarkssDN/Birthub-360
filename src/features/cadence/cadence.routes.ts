import { randomUUID } from 'node:crypto';
import { type NextFunction, type Request, type Response, Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { prismaOptOutRepository } from '../../shared/infra/PrismaOptOutRepository.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../shared/middlewares/errorHandler.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../shared/middlewares/validateRequest.js';
import {
  checkOptOutStatus,
  recordContactOptOut,
} from '../../shared/services/optOutCheck.service.js';
import { recordOptOut } from '../../shared/services/optOutService.js';
import { checkCadenceStartEligibility } from './application/cadenceEligibility.js';
import {
  leadPreconditionError,
  meetingPreconditionError,
  requiredLeadVariables,
  requiredMeetingVariables,
} from './application/meetingPrecondition.js';
import { resumeCadenceRunGuarded } from './application/resumeCadenceRun.js';
import { scheduleVerifiedMeeting } from './application/scheduleMeeting.js';
import { deactivateCadenceSequence } from './application/sequenceService.js';
import {
  type CadenceRunStatus,
  pauseCadenceRun,
  startCadenceRun,
  stopCadenceManually,
  validateSequence,
} from './domain/cadence.js';
import { hasLeadReplied } from './infra/hasLeadReplied.js';
import { prismaCadenceRunRepository } from './infra/PrismaCadenceRunRepository.js';
import { prismaCadenceSequenceRepository } from './infra/PrismaCadenceSequenceRepository.js';
import { prismaCalendarSchedulerPort } from './infra/PrismaCalendarSchedulerPort.js';
import { prismaLeadSubjectResolver } from './infra/PrismaLeadSubjectResolver.js';
import { prismaMeetingConfirmationNotePort } from './infra/PrismaMeetingConfirmationNotePort.js';
import { redisCadenceRunLock } from './infra/RedisCadenceRunLock.js';
import { parseCadenceSequenceDefinition } from './jobs/cadenceRun.worker.js';

/**
 * Router de cadência multicanal e opt-out unificado. Leitura (opt-outs/runs) desde a Onda 10;
 * escrita (criar sequência, iniciar run para um lead) adicionada nesta rodada — pré-requisito para
 * o runtime construído na onda 19 (`cadenceRun.worker.ts`) ter algum efeito prático: antes desta
 * rota, não existia NENHUMA forma de criar uma `CadenceSequence` ou uma `CadenceRun` fora de teste.
 * Ação de escrita para pausar/retomar/parar um run em andamento ainda não existe — ver CYC-009.
 *
 * Mesmo padrão de autenticação/tenant isolation de todo router deste projeto: `authenticateToken`
 * + `requireTenant` são aplicados na montagem (`server.ts`), nunca aqui — `req.user.organizationId`
 * já vem resolvido e o Prisma já aplica RLS por `requestContext` (ver `src/lib/prisma.ts`). Sem
 * `requireRole`: qualquer papel autenticado (inclusive VISUALIZADOR) pode ver opt-outs e runs de
 * cadência da própria organização — é leitura, não ação de disparo. Ações de escrita (criar
 * sequência, iniciar run) exigem papel de vendas/gestão, mesmo padrão de `agent.routes.ts`.
 */

const router = Router();
const writeRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

const cadenceTouchSchema = z.object({
  order: z.number().int().min(1),
  channel: z.enum(['email', 'whatsapp', 'voice']),
  delayHoursFromPrevious: z
    .number()
    .int()
    .min(0)
    .max(24 * 30),
  maxAttempts: z.number().int().min(1).max(5).optional(),
  // Desvio adaptativo (item 26) e título do passo: sem declarar aqui, o Zod
  // descartava os dois em silêncio e a sequência criada pela API nascia linear
  // (201 de sucesso sem o fallback declarado) — mesmo defeito já corrigido no
  // from-template. A validade do alvo (existe, avança, sem ciclo) é do
  // `validateSequence` logo abaixo, que só enxerga o campo se ele sobreviver.
  fallbackTouchOrder: z.number().int().min(1).max(10).nullable().optional(),
  stepTitle: z.string().trim().min(1).max(160).optional(),
  // Sem sistema de template ainda (ver docs/CADENCE-CYCLE-AUDIT.md) — este campo é o conteúdo
  // final da mensagem em si, não uma referência a template resolvido em outro lugar.
  templateRef: z.string().trim().min(1).max(4_000).optional(),
});

const createSequenceSchema = z.object({
  name: z.string().trim().min(1, 'Nome da sequência é obrigatório.').max(160),
  // Coluna real desde sempre no schema (`CadenceSequence.description`), nunca aceita por esta rota
  // nem preenchível pela UI (achado do Piloto 016) — sem uso hoje, então opcional e sem default.
  description: z.string().trim().max(500).optional(),
  touches: z
    .array(cadenceTouchSchema)
    .min(1, 'A sequência precisa de pelo menos um toque.')
    .max(10),
});

const startRunSchema = z.object({
  leadId: z.string().trim().min(1, 'leadId é obrigatório.'),
  sequenceId: z.string().trim().min(1, 'sequenceId é obrigatório.'),
});

const scheduleMeetingSchema = z.object({
  proposedStart: z.string().datetime({ message: 'proposedStart deve ser uma data/hora ISO 8601.' }),
  proposedEnd: z.string().datetime({ message: 'proposedEnd deve ser uma data/hora ISO 8601.' }),
});

/** Enum Postgres (PascalCase) aceito na query `?status=Active,Paused` — mesma casing de `CadenceRunStatus` no schema, para não obrigar quem chama a API a conhecer a convenção lowercase do domínio interno. */
const STATUS_QUERY_TO_DOMAIN: Record<string, CadenceRunStatus> = {
  Active: 'active',
  Paused: 'paused',
  Stopped: 'stopped',
  Completed: 'completed',
  Failed: 'failed',
};

function parseStatusFilter(raw: unknown): CadenceRunStatus[] | undefined {
  if (raw === undefined) return undefined;
  // Parâmetro repetido (?status=Active&status=Paused) chega como array: antes
  // caía no `typeof !== 'string'` e o filtro sumia em silêncio, devolvendo
  // TODOS os runs como se o recorte valesse. Idem `?status=,,` (só
  // separadores). Presente mas sem valor válido é 400 honesto, nunca listagem
  // inteira disfarçada de filtrada.
  const parts = Array.isArray(raw) ? raw : [raw];
  const values = parts.flatMap((part) =>
    typeof part === 'string'
      ? part
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean)
      : [],
  );
  if (values.length === 0) {
    throw new AppError(
      'Status de cadência inválido: informe Active, Paused, Stopped, Completed e/ou Failed.',
      400,
    );
  }
  const parsed = values.map((v) => {
    // A própria API devolve o status em lowercase (`active`); aceitar as duas
    // casings evita 400 para quem devolve o valor que recebeu.
    const mapped =
      STATUS_QUERY_TO_DOMAIN[v] ??
      STATUS_QUERY_TO_DOMAIN[`${v.charAt(0).toUpperCase()}${v.slice(1).toLowerCase()}`];
    if (!mapped) {
      throw new AppError(
        `Status de cadência inválido: '${v}'. Use Active, Paused, Stopped, Completed e/ou Failed.`,
        400,
      );
    }
    return mapped;
  });
  return [...new Set(parsed)];
}

router.get('/opt-outs', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const records = await prismaOptOutRepository.list(organizationId);
    res.json({ success: true, data: records });
  } catch (error: any) {
    next(error);
  }
});

/**
 * Registro manual/importado copiado de PDF/planilha/página não é outro valor
 * máquina: largura total dobra para ASCII (NFKC, incl. NBSP→espaço) e
 * zero-width/BOM/hífen suave somem antes da validação. Sem isso, escopo/
 * origem/e-mail na variante caíam em 400 e leadId na variante em 404 — o
 * opt-out nunca era gravado e o disparo seguinte contornava o consentimento
 * (R626-2, sem bypass). Só-invisível vale como ausente: escopo ausente cai no
 * padrão `global` (fail-closed) e identificador ausente não registra nada.
 */
function cleanCopyMachineValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = value
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '')
    .trim();
  return cleaned ? cleaned : undefined;
}

function cleanCopyMachineLowerValue(value: unknown): unknown {
  const cleaned = cleanCopyMachineValue(value);
  return typeof cleaned === 'string' ? cleaned.toLowerCase() : cleaned;
}

/** Motivo/evidência são texto livre: grafia preservada, só invisível sai. */
function cleanCopyFreeTextValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const cleaned = value.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '').trim();
  return cleaned ? cleaned : undefined;
}

function cleanCopyIdentifier(value: string | null | undefined): string | undefined {
  const cleaned = cleanCopyMachineValue(value);
  return typeof cleaned === 'string' ? cleaned : undefined;
}

const createOptOutSchema = z
  .object({
    scope: z.preprocess(
      cleanCopyMachineLowerValue,
      z.enum(['email', 'whatsapp', 'voice', 'global']).default('global'),
    ),
    leadId: z.preprocess(cleanCopyMachineValue, z.string().optional()),
    contactId: z.preprocess(cleanCopyMachineValue, z.string().optional()),
    email: z.preprocess(cleanCopyMachineLowerValue, z.string().email().optional()),
    phone: z.preprocess(cleanCopyMachineValue, z.string().optional()),
    originChannel: z.preprocess(
      cleanCopyMachineLowerValue,
      z.enum(['email', 'whatsapp', 'voice', 'manual', 'import']).default('manual'),
    ),
    reason: z.preprocess(cleanCopyFreeTextValue, z.string().max(500).optional()),
    evidence: z.preprocess(cleanCopyFreeTextValue, z.string().max(1000).optional()),
  })
  // Sem nenhum identificador não há o que bloquear: antes a rota respondia 201
  // "registrado" sem gravar nada (sucesso falso em obrigação LGPD — mesmo defeito
  // já corrigido no caminho contactId de recordContactOptOut).
  .refine(
    (body) =>
      [body.leadId, body.contactId, body.email, body.phone].some(
        (value) => value !== undefined && value.length > 0,
      ),
    {
      message: 'Informe ao menos um identificador do opt-out (leadId, contactId, email ou phone).',
    },
  );

router.post(
  '/opt-outs',
  writeRoles,
  validateRequest(createOptOutSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authUser = (req as AuthRequest).user;
      const organizationId = cleanCopyIdentifier(authUser.organizationId);
      const userId = cleanCopyIdentifier(authUser.id);
      if (!organizationId) {
        throw new AppError('Organização inválida para registrar opt-out.', 400);
      }
      const { scope, leadId, contactId, email, phone, originChannel, reason, evidence } = req.body;

      if (contactId) {
        await recordContactOptOut({
          organizationId,
          contactId,
          channel: scope === 'global' ? undefined : scope,
          scope,
          originChannel,
          reason,
          evidence,
          actorUserId: userId,
        });
      } else {
        // leadId de outra organização (ou inexistente) não pode virar registro neste
        // tenant: a FK aceitaria o id e o opt-out poluiria o isolamento — 404, mesmo
        // critério do caminho contactId.
        if (leadId) {
          const lead = await prisma.lead.findFirst({
            where: { id: leadId, organizationId },
            select: { id: true },
          });
          if (!lead) throw new AppError('Lead não encontrado nesta organização.', 404);
        }
        const created = await recordOptOut(prismaOptOutRepository, {
          organizationId,
          scope,
          subject: { leadId: leadId ?? null, email: email ?? null, phoneE164: phone ?? null },
          originChannel,
          reason: reason ?? null,
          evidence: evidence ?? null,
          requestedBy: userId,
        });
        // recordOptOut devolve null quando nenhum identificador normaliza (ex.:
        // telefone implausível como único dado) — nada foi bloqueado, então nada de
        // 201: erro honesto para o operador corrigir o dado e registrar de verdade.
        if (!created) {
          throw new AppError(
            'Opt-out não registrado: nenhum identificador válido (verifique leadId, email ou telefone).',
            400,
          );
        }
      }

      res.status(201).json({ success: true, message: 'Opt-out registrado com sucesso.' });
    } catch (error: any) {
      next(error);
    }
  },
);

router.get('/runs', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const status = parseStatusFilter(req.query.status);
    const runs = await prismaCadenceRunRepository.listByOrganization(
      organizationId,
      status ? { status } : undefined,
    );
    res.json({ success: true, data: runs });
  } catch (error: any) {
    next(error);
  }
});

import { routeParam } from '../../shared/http/routeParams.js';
import {
  CADENCE_JOURNEY_TEMPLATES,
  type CadenceJourneyTemplate,
  DEFAULT_PLAYBOOK_TEMPLATES,
} from './domain/cadenceTemplates.js';

/**
 * Único mapeamento template → sequência persistida, usado pelo seed de playbooks
 * e pelo from-template. Antes cada rota montava o objeto à mão e o from-template
 * descartava `description`, `stepTitle` e `fallbackTouchOrder` — a sequência
 * criada a partir do modelo perdia o desvio adaptativo declarado no template
 * (ex.: inbound speed lead pulando voice → email) e os títulos dos passos.
 */
function sequenceDataFromTemplate(
  template: CadenceJourneyTemplate,
  organizationId: string,
  userId: string,
) {
  return {
    organizationId,
    name: template.name,
    description: template.description,
    touches: template.touches.map((t) => ({
      order: t.order,
      channel: t.channel,
      delayHoursFromPrevious: t.delayHoursFromPrevious,
      templateRef: t.templateRef,
      stepTitle: t.stepTitle,
      maxAttempts: t.maxAttempts || 1,
      fallbackTouchOrder: t.fallbackTouchOrder,
    })),
    createdBy: userId,
  };
}

router.get('/templates', (_req: Request, res: Response): void => {
  res.json({ success: true, data: CADENCE_JOURNEY_TEMPLATES });
});

const handleSeedDefaultPlaybooks = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const existing = await prisma.cadenceSequence.findMany({
      where: {
        organizationId,
        active: true,
        deletedAt: null,
      },
      select: { name: true },
    });
    const existingNames = new Set(existing.map((s) => s.name));

    const toCreate = DEFAULT_PLAYBOOK_TEMPLATES.filter((tpl) => !existingNames.has(tpl.name));

    const createdSequences = [];
    for (const template of toCreate) {
      const seq = await prisma.cadenceSequence.create({
        data: sequenceDataFromTemplate(template, organizationId, userId),
      });
      createdSequences.push(seq);
    }

    res.status(201).json({
      success: true,
      message: `${createdSequences.length} playbook(s) padrão carregado(s) com sucesso.`,
      count: createdSequences.length,
      data: createdSequences,
    });
  } catch (error: any) {
    next(error);
  }
};

router.post('/templates/seed-defaults', writeRoles, handleSeedDefaultPlaybooks);
router.post('/playbooks/load-defaults', writeRoles, handleSeedDefaultPlaybooks);

router.post(
  '/sequences/from-template/:templateId',
  writeRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const template = CADENCE_JOURNEY_TEMPLATES.find(
        (t) => t.id === routeParam(req.params.templateId, 'templateId'),
      );
      if (!template) {
        throw new AppError('Modelo de jornada não encontrado.', 404);
      }

      // Idempotente como o seed de playbooks (que pula nomes já existentes): sem
      // esta checagem, cada clique em "usar modelo" criava outra sequência ativa
      // com o mesmo nome na organização, e os runs se dividiam entre cópias
      // idênticas. Sequência desativada/excluída não bloqueia recriar.
      const existing = await prisma.cadenceSequence.findFirst({
        where: { organizationId, name: template.name, active: true, deletedAt: null },
      });
      if (existing) {
        res.status(200).json({ success: true, data: existing });
        return;
      }

      const sequence = await prisma.cadenceSequence.create({
        data: sequenceDataFromTemplate(template, organizationId, userId),
      });
      res.status(201).json({ success: true, data: sequence });
    } catch (error: any) {
      next(error);
    }
  },
);

router.get('/sequences', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const sequences = await prisma.cadenceSequence.findMany({
      where: { organizationId, active: true, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ success: true, data: sequences });
  } catch (error: any) {
    next(error);
  }
});

router.post(
  '/sequences',
  writeRoles,
  validateRequest(createSequenceSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const { name, description, touches } = req.body as z.infer<typeof createSequenceSchema>;

      const errors = validateSequence({ id: 'draft', name, touches });
      if (errors.length > 0) {
        throw new AppError(`Sequência inválida: ${errors.join('; ')}`, 400);
      }

      const sequence = await prisma.cadenceSequence.create({
        data: { organizationId, name, description, touches, createdBy: userId },
      });
      res.status(201).json({ success: true, data: sequence });
    } catch (error: any) {
      next(error);
    }
  },
);

/**
 * Achado "fora de escopo" do Piloto 016 (`.claude/PILOTS.md`): `CadenceSequence.active`/`deletedAt`
 * já existiam no schema e já eram filtrados em toda leitura (`GET /sequences` acima, `POST /runs`
 * abaixo), mas não existia NENHUMA ação de escrita que os usasse — uma sequência criada só podia
 * crescer, nunca ser desligada. Distinto de `POST /runs/:id/stop` (que para uma EXECUÇÃO individual
 * já em andamento): esta rota encerra a SEQUÊNCIA em si, impedindo que ela seja escolhida em novos
 * `POST /runs` dali em diante — não afeta runs já iniciados a partir dela.
 *
 * Reversível (`active: false`), não exclusão física — ver `application/sequenceService.ts` para a
 * justificativa completa. Mesmas `writeRoles` de criar sequência/iniciar run.
 */
router.post(
  '/sequences/:id/deactivate',
  writeRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const sequence = await deactivateCadenceSequence(
        prismaCadenceSequenceRepository,
        organizationId,
        routeParam(req.params.id, 'id'),
      );
      if (!sequence) throw new AppError('Sequência não encontrada nesta organização.', 404);
      res.json({ success: true, data: sequence });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/runs',
  writeRoles,
  validateRequest(startRunSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const { leadId, sequenceId } = req.body as z.infer<typeof startRunSchema>;

      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId, deletedAt: null },
        select: {
          id: true,
          contactId: true,
          contact: { select: { name: true } },
          company: { select: { tradeName: true, legalName: true } },
        },
      });
      if (!lead) throw new AppError('Lead não encontrado nesta organização.', 404);

      const sequenceRow = await prisma.cadenceSequence.findFirst({
        where: { id: sequenceId, organizationId, active: true, deletedAt: null },
        select: { id: true, name: true, touches: true },
      });
      if (!sequenceRow)
        throw new AppError('Sequência não encontrada ou inativa nesta organização.', 404);

      const sequence = parseCadenceSequenceDefinition(sequenceRow);
      if (!sequence)
        throw new AppError(
          'Sequência com dados inválidos — não é possível iniciar um run a partir dela.',
          422,
        );

      // TAREFA-SANEAMENTO-035 / BT360-DT-0080 — filtro prévio de opt-out em LOTE no início da
      // cadência. Antes só o primeiro canal era avaliado e apenas quando o lead tinha
      // `contactId`: leads sem contato entravam na fila do worker sem trava nenhuma, e um
      // opt-out de canal posterior (ex.: `voice` com primeiro toque `email`) só era pego no
      // meio do run — runs condenados desde o início, fila sobrecarregada e relatórios com
      // leads inelegíveis. Agora os DOIS filtros rodam para TODOS os canais distintos da
      // sequência antes de qualquer `CadenceRun` ser criada:
      //   (a) `checkOptOutStatus` por canal — cobre flags em `customFields` do contato/lead e
      //       contato anonimizado (LGPD Art. 18), além do OptOutRecord;
      //   (b) `checkCadenceStartEligibility` — cobre o OptOutRecord unificado por leadId/
      //       e-mail/telefone para leads SEM `contactId` (caso que (a) não alcança).
      const sequenceChannels = [...new Set(sequence.touches.map((t) => t.channel))];

      if (lead.contactId) {
        for (const channel of sequenceChannels) {
          const optOutCheck = await checkOptOutStatus(lead.contactId, channel, organizationId);
          if (optOutCheck.blocked) {
            throw new AppError(
              `Não é possível iniciar cadência: contato em lista de opt-out/supressão (${optOutCheck.code}): ${optOutCheck.reason}`,
              409,
            );
          }
        }
      }

      const eligibility = await checkCadenceStartEligibility(
        { optOutRepo: prismaOptOutRepository, subjectResolver: prismaLeadSubjectResolver },
        organizationId,
        leadId,
        sequenceChannels,
      );
      if (!eligibility.eligible) {
        throw new AppError(`Não é possível iniciar cadência: ${eligibility.reason}`, 409);
      }

      // Pré-condição de variáveis do lead (47 DANTE — playbooks): todos os
      // playbooks padrão usam {{contact_name}}/{{company_name}} sem fallback;
      // lead sem nome de contato ou sem empresa fazia cada toque morrer no
      // render strict com o run já criado. Barra na largada (409).
      const leadError = leadPreconditionError(requiredLeadVariables(sequence.touches), {
        contactName: lead.contact?.name ?? null,
        companyName: lead.company?.tradeName?.trim() || lead.company?.legalName?.trim() || null,
      });
      if (leadError) {
        throw new AppError(leadError, 409);
      }

      // Pré-condição de reunião (47 DANTE — playbooks): sequência que envia
      // {{meeting_url}}/{{meeting_time}} sem fallback (ex.: playbook padrão
      // "Passagem de Bastão SDR/Closer") só inicia com reunião futura do lead
      // nesta organização. Sem a trava, o toque 1 sai prometendo a reunião e
      // os toques de confirmação morrem no render strict do dispatcher.
      const requiredMeeting = requiredMeetingVariables(sequence.touches);
      if (requiredMeeting.length > 0) {
        const meeting = await prisma.cadenceCalendarEvent.findFirst({
          where: {
            organizationId,
            leadId,
            status: 'scheduled',
            scheduledStart: { gte: new Date() },
          },
          orderBy: { scheduledStart: 'asc' },
          select: { meetUrl: true, scheduledStart: true },
        });
        const preconditionError = meetingPreconditionError(requiredMeeting, meeting);
        if (preconditionError) {
          throw new AppError(preconditionError, 409);
        }
      }

      const run = startCadenceRun({
        id: randomUUID(),
        organizationId,
        leadId,
        sequenceId,
        startedAt: new Date(),
        createdBy: userId,
      });

      try {
        await prismaCadenceRunRepository.save(run);
      } catch (err: any) {
        // `CadenceRun_leadId_active_unique` (índice único parcial, status=Active) — este lead já
        // tem uma cadência em andamento. Não é um erro de verdade, é uma regra de negócio real:
        // devolve 409 em vez de deixar o erro de banco cru subir.
        if ((err as { code?: string })?.code === 'P2002') {
          throw new AppError('Este lead já tem uma cadência ativa em andamento.', 409);
        }
        throw err;
      }

      res.status(201).json({ success: true, data: { ...run, sequenceName: sequence.name } });
    } catch (error: any) {
      next(error);
    }
  },
);

/**
 * CYC-009 (onda 29) — pausar/retomar/parar um run em andamento, o único gap real que restava
 * nesta tela (`domain/cadence.ts::pauseCadenceRun`/`resumeCadenceRun`/`stopCadenceManually` já
 * existiam prontos e testados desde uma sprint anterior, só sem nenhuma rota chamando-os). Cada
 * ação é idempotente por construção do próprio domínio: pausar um run que não está `active`, ou
 * retomar um que não está `paused`, devolve o run inalterado em vez de lançar — a rota só decide
 * se o run existe, nunca reimplementa essa regra.
 */
/**
 * Pausar/retomar/parar precisa da MESMA trava do ciclo do worker: sem ela, um ciclo em
 * andamento gravava o estado stale por cima da parada manual e o run voltava a Active —
 * o contato continuava sendo acionado depois do stop. Com a trava ocupada, 409 honesto
 * para tentar de novo em segundos, nunca gravação concorrente silenciosa.
 */
async function withCadenceRunLock<T>(
  organizationId: string,
  runId: string,
  fn: () => Promise<T>,
): Promise<T> {
  // ST101 (Schemathesis): id malformado vindo do cliente nunca chega à trava Redis
  // (que lança Error genérico fail-closed → 500). Mesmo 404 documentado de id
  // válido inexistente/cross-tenant, sem vazar distinção. Teto de 128: id real
  // (CUID/UUID) cabe folgado; id válido gigante sem cap virava chave Redis e
  // consulta ao banco de tamanho arbitrário (residual verify #1414).
  if (runId.length > 128 || !/^[A-Za-z0-9._-]+$/.test(runId)) {
    throw new AppError('Execução de cadência não encontrada nesta organização.', 404);
  }
  const lock = await redisCadenceRunLock.acquire(organizationId, runId);
  if (!lock.acquired) {
    throw new AppError(
      'Execução de cadência em processamento neste momento — tente novamente.',
      409,
    );
  }
  try {
    return await fn();
  } finally {
    await lock.release();
  }
}

async function loadOwnRun(organizationId: string, id: string) {
  const run = await prismaCadenceRunRepository.findById(organizationId, id);
  if (!run) throw new AppError('Execução de cadência não encontrada nesta organização.', 404);
  return run;
}

router.post(
  '/runs/:id/pause',
  writeRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const runId = routeParam(req.params.id, 'id');
      const updated = await withCadenceRunLock(organizationId, runId, async () => {
        const run = await loadOwnRun(organizationId, runId);
        const paused = pauseCadenceRun(run, new Date());
        await prismaCadenceRunRepository.save(paused);
        return paused;
      });
      res.json({ success: true, data: updated });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/runs/:id/resume',
  writeRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const runId = routeParam(req.params.id, 'id');
      const updated = await withCadenceRunLock(organizationId, runId, async () => {
        const run = await loadOwnRun(organizationId, runId);
        // Retomada protegida: opt-out/resposta durante a pausa encerram o run em vez de
        // reativá-lo (precedência do domínio). Sequência ilegível com run pausado é
        // fail-closed (422) — nunca retomar às cegas sem saber os canais a checar.
        let sequenceChannels: Array<'email' | 'whatsapp' | 'voice'> = [];
        let contactOptOutBlocked = false;
        if (run.status === 'paused') {
          const sequenceRow = await prisma.cadenceSequence.findFirst({
            where: { id: run.sequenceId, organizationId },
            select: { id: true, name: true, touches: true },
          });
          const sequence = sequenceRow ? parseCadenceSequenceDefinition(sequenceRow) : null;
          if (!sequence) {
            throw new AppError(
              'Sequência do run inválida/inacessível — retomada bloqueada até regularizar.',
              422,
            );
          }
          sequenceChannels = [...new Set(sequence.touches.map((t) => t.channel))];
          const lead = await prisma.lead.findFirst({
            where: { id: run.leadId, organizationId, deletedAt: null },
            select: { contactId: true },
          });
          if (lead?.contactId) {
            for (const channel of sequenceChannels) {
              const check = await checkOptOutStatus(lead.contactId, channel, organizationId);
              if (check.blocked) contactOptOutBlocked = true;
            }
          }
        }
        const resumed = await resumeCadenceRunGuarded(
          {
            optOutRepo: prismaOptOutRepository,
            subjectResolver: prismaLeadSubjectResolver,
            hasLeadReplied,
            contactOptOutBlocked,
          },
          organizationId,
          run,
          sequenceChannels,
          new Date(),
        );
        try {
          await prismaCadenceRunRepository.save(resumed);
        } catch (err: any) {
          // Run pausado não ocupa o índice único parcial (`status = 'Active'`), então o
          // lead pode ter ganhado OUTRO run ativo enquanto este estava pausado. Retomar
          // colide com `CadenceRun_leadId_active_unique` (P2002) — mesma regra de negócio
          // já tratada no `POST /runs`: 409 honesto para o operador encerrar o ativo
          // antes, nunca o erro de banco cru como 500.
          if ((err as { code?: string })?.code === 'P2002') {
            throw new AppError(
              'Este lead já tem outra cadência ativa em andamento — encerre-a antes de retomar esta.',
              409,
            );
          }
          throw err;
        }
        return resumed;
      });
      res.json({ success: true, data: updated });
    } catch (error: any) {
      next(error);
    }
  },
);

router.post(
  '/runs/:id/stop',
  writeRoles,
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const runId = routeParam(req.params.id, 'id');
      const updated = await withCadenceRunLock(organizationId, runId, async () => {
        const run = await loadOwnRun(organizationId, runId);
        const stopped = stopCadenceManually(run, new Date());
        await prismaCadenceRunRepository.save(stopped);
        return stopped;
      });
      res.json({ success: true, data: updated });
    } catch (error: any) {
      next(error);
    }
  },
);

// CYC-004 (onda 27) — agendamento de reunião com confirmação verificável (ver
// `domain/scheduling.ts` e `application/scheduleMeeting.ts`). Só aceita `evidenceType:
// 'manual-verified'` (vendedor confirmando após contato ao vivo) — os outros dois tipos de
// evidência do domínio (réplica de calendário por e-mail, clique em link de agendamento
// self-service) exigem um transporte que ainda não existe neste produto.
router.post(
  '/leads/:leadId/schedule-meeting',
  writeRoles,
  validateRequest(scheduleMeetingSchema),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId, id: actorUserId, email: actorEmail } = (req as AuthRequest).user;
      const leadId = routeParam(req.params.leadId, 'leadId');
      const { proposedStart, proposedEnd } = req.body as z.infer<typeof scheduleMeetingSchema>;

      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId, deletedAt: null },
        select: { id: true, title: true, contact: { select: { email: true } } },
      });
      if (!lead) throw new AppError('Lead não encontrado nesta organização.', 404);

      const result = await scheduleVerifiedMeeting(
        { notes: prismaMeetingConfirmationNotePort, scheduler: prismaCalendarSchedulerPort },
        {
          organizationId,
          leadId,
          actorUserId,
          proposedStart: new Date(proposedStart),
          proposedEnd: new Date(proposedEnd),
          leadTitle: lead.title || 'Lead sem título',
          leadEmail: lead.contact?.email || '',
          ownerEmail: actorEmail,
        },
        new Date(),
      );

      if (!result.scheduled) {
        throw new AppError(
          'Confirmação de horário não é verificável — informe um horário futuro válido (fim depois do início).',
          422,
        );
      }

      res.status(201).json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  },
);

export const cadenceRoutes = router;
