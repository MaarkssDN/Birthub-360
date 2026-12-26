import type { NextFunction, Request, Response } from 'express';
import {
  ACTIVITY_STATUS,
  ACTIVITY_TYPE,
  type ActivityStatus,
  type ActivityType,
} from '../../../lib/zod.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type { ActivityUseCases } from '../application/ActivityUseCases.js';
import { cleanActivityListFilter } from '../domain/activityListFilter.js';

const MAX_ACTIVITY_PAGE = 1_000_000;

export class ActivityController {
  constructor(private activityUseCases: ActivityUseCases) {}

  getActivities = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      // Parâmetro repetido (`?leadId=a&leadId=b`) chega como array e o cast
      // escondia: leadId array ia ao Prisma (500) e page array era coagido
      // em silêncio. Presente mas vazio (`?status=`) era falsy e o filtro
      // sumia, devolvendo a agenda inteira como se o recorte valesse.
      // Presente exige valor único não-vazio; ausente continua ausente.
      const queryParam = (name: string): string | undefined => {
        const value = (req.query as Record<string, unknown>)[name];
        if (value === undefined) return undefined;
        if (typeof value !== 'string' || value.trim() === '') {
          throw new AppError(`Parâmetro ${name} deve ter um único valor não-vazio.`, 400);
        }
        return value;
      };
      // Datas/paginação também são campo máquina de cópia: fullwidth/
      // invisível em date/from/to virava 400 falso e em page/limit não
      // casava com o número real (FIX-AGENDA-36; leadId/status/type na
      // FIX-AGENDA-34). Só-invisível limpa para vazio e rejeita.
      const cleanParam = (name: string): string | undefined => {
        const value = cleanActivityListFilter(queryParam(name));
        if (value !== undefined && !value) {
          throw new AppError(`Parâmetro ${name} deve ter um único valor não-vazio.`, 400);
        }
        return value;
      };
      const from = cleanParam('from');
      const to = cleanParam('to');
      const date = cleanParam('date');
      const page = cleanParam('page');
      const limit = cleanParam('limit');
      // Bordas e artefato de cópia invisível/fullwidth (colar de
      // planilha/PDF) caíam no guard de enum e viravam 400 falso, e
      // leadId copiado nunca casava — limpar antes de validar/consultar
      // (FIX-AGENDA-30/34). Só-invisível limpa para vazio e rejeita.
      const leadId = cleanActivityListFilter(queryParam('leadId'));
      if (leadId !== undefined && !leadId) {
        throw new AppError('leadId de atividade inválido.', 400);
      }
      const status = cleanActivityListFilter(queryParam('status'));
      const type = cleanActivityListFilter(queryParam('type'));

      // `from`/`to` alimentam a grade do Calendário (um mês por requisição, sem paginação —
      // volume já é limitado pela janela de datas); os demais parâmetros servem a lista de
      // Agenda paginada.
      // from sem to (ou vice-versa) era ignorado em silêncio e a resposta
      // vinha paginada sem o recorte pedido — falso sucesso de filtro.
      if ((from && !to) || (!from && to)) {
        throw new AppError('Informe from e to juntos para o intervalo da agenda.', 400);
      }
      if (status !== undefined && !(ACTIVITY_STATUS as readonly string[]).includes(status)) {
        throw new AppError(`status inválido. Use: ${ACTIVITY_STATUS.join(', ')}.`, 400);
      }
      if (type !== undefined && !(ACTIVITY_TYPE as readonly string[]).includes(type)) {
        throw new AppError(`type inválido. Use: ${ACTIVITY_TYPE.join(', ')}.`, 400);
      }
      if (from && to) {
        // `date`/`page`/`limit` pertencem à listagem paginada; combinados com o
        // intervalo eram descartados em silêncio (resposta sem o recorte pedido).
        if (date || page || limit) {
          throw new AppError(
            'date/page/limit não combinam com from/to; use só o intervalo ou só a listagem paginada.',
            400,
          );
        }
        // leadId/status/type valem também no intervalo — antes eram validados e
        // depois ignorados, devolvendo a agenda inteira do período.
        const activities = await this.activityUseCases.findActivitiesRange(orgId, from, to, {
          leadId,
          status: status as ActivityStatus | undefined,
          type: type as ActivityType | undefined,
        });
        res.json({ success: true, data: activities });
        return;
      }

      // parseInt coage prefixo: `page=2abc`/`limit=1.9` viravam 2/1 em
      // silêncio. Formato inteiro estrito ou 400 (≤ 0 segue saneado abaixo).
      if ((page && !/^-?\d+$/.test(page.trim())) || (limit && !/^-?\d+$/.test(limit.trim()))) {
        throw new AppError('page/limit devem ser números inteiros.', 400);
      }
      const pageNum = page ? Number.parseInt(page, 10) : undefined;
      const limitNum = limit ? Number.parseInt(limit, 10) : undefined;
      // `page` gigante (ex.: 4,2e21) estourava o `skip` do Prisma (500). Valores ≤ 0 continuam
      // saneados para o padrão; acima do teto (ou não-inteiro seguro) é erro do cliente → 400.
      if (
        pageNum !== undefined &&
        Number.isFinite(pageNum) &&
        (!Number.isSafeInteger(pageNum) || pageNum > MAX_ACTIVITY_PAGE)
      ) {
        throw new AppError(`page deve ser um inteiro até ${MAX_ACTIVITY_PAGE}.`, 400);
      }
      if (limitNum !== undefined && Number.isFinite(limitNum) && !Number.isSafeInteger(limitNum)) {
        throw new AppError('limit inválido.', 400);
      }

      const result = await this.activityUseCases.findActivitiesPaginated(
        orgId,
        date,
        pageNum !== undefined && Number.isFinite(pageNum) && pageNum > 0 ? pageNum : undefined,
        limitNum !== undefined && Number.isFinite(limitNum) && limitNum > 0 ? limitNum : undefined,
        {
          leadId,
          status: status as ActivityStatus | undefined,
          type: type as ActivityType | undefined,
        },
      );

      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  createActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const activity = await this.activityUseCases.createActivity(orgId, req.body);
      res.status(201).json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  updateActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const activity = await this.activityUseCases.updateActivity(
        orgId,
        routeParam(req.params.id, 'id'),
        req.body,
      );
      res.json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  deleteActivity = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.activityUseCases.deleteActivity(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  snoozeActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      // Sem `duration || 'tomorrow'`: ausência é erro do cliente (400 no
      // schema da rota; defesa em profundidade, o use case também rejeita
      // duração desconhecida). Default silencioso adiava sem o cliente pedir.
      const { duration } = (req.body ?? {}) as {
        duration: '2h' | 'tomorrow' | 'next_week';
      };
      const activity = await this.activityUseCases.snoozeActivity(
        orgId,
        routeParam(req.params.id, 'id'),
        duration,
      );
      res.json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  getReminders = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as AuthRequest).user;
      // Sempre o próprio usuário autenticado — sem parâmetro de owner (cross-user).
      // Nome só-espaços/só-invisível é ausência: sem limpar ele vencia o
      // fallback de e-mail e lembretes do próprio dono voltavam vazios em
      // silêncio (FIX-AGENDA-42; trim não remove zero-width/BOM).
      const owner =
        cleanActivityListFilter((user as unknown as { name?: string }).name) ||
        cleanActivityListFilter(user.email);
      if (!owner) throw new AppError('Usuário sem nome/e-mail para lembretes.', 400);
      const raw = (req.query as Record<string, unknown>).withinHours;
      if (raw !== undefined && typeof raw !== 'string') {
        throw new AppError('Parâmetro withinHours deve ter um único valor. ', 400);
      }
      // withinHours copiado em largura total/com invisível não casava
      // com o número real e virava 400 falso (FIX-AGENDA-36).
      const withinHours =
        raw === undefined ? 24 : Number(cleanActivityListFilter(raw) || Number.NaN);
      const reminders = await this.activityUseCases.findDueReminders(
        user.organizationId,
        owner,
        withinHours,
      );
      res.json({ success: true, data: reminders });
    } catch (error: any) {
      next(error);
    }
  };

  getTemplates = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const templates = this.activityUseCases.getFollowUpTemplates();
      res.json({ success: true, data: templates });
    } catch (error: any) {
      next(error);
    }
  };

  getIcalFeed = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as AuthRequest).user;
      const orgId = user.organizationId;
      const userName =
        cleanActivityListFilter((user as unknown as { name?: string }).name) ||
        cleanActivityListFilter(user.email);
      // `?owner=` era string livre: qualquer autenticado exportava a agenda de qualquer colega
      // (vazamento cross-user, handoff 45 item 4). O feed passa a ser sempre a agenda do
      // próprio usuário autenticado — parâmetro ignorado de propósito.
      if (!userName) {
        res
          .status(400)
          .json({ success: false, error: 'Usuário sem nome/e-mail para gerar a agenda.' });
        return;
      }
      const ics = await this.activityUseCases.generateIcalFeed(orgId, userName);
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="agenda.ics"');
      res.send(ics);
    } catch (error: any) {
      next(error);
    }
  };
}
