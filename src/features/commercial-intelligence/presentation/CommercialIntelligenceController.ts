import type { NextFunction, Request, Response } from 'express';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import {
  type CommercialIntelligenceUseCases,
  currentPeriod,
} from '../application/CommercialIntelligenceUseCases.js';
import { detectDealRisks } from '../application/dealRiskDetection.service.js';
import { METRICS_DICTIONARY } from '../application/metricsDictionary.js';
import type {
  CommercialIntelligenceFilter,
  DealDrillDownQuery,
  ExportFormat,
  ForecastTier,
} from '../domain/CommercialIntelligence.js';
import type { CommercialIntelligenceAiService } from '../infra/CommercialIntelligenceAiService.js';

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export function parseMonth(raw: unknown): string {
  if (typeof raw === 'string' && MONTH_RE.test(raw)) return raw;
  return currentPeriod();
}

export function parseOwner(raw: unknown): string | undefined {
  return typeof raw === 'string' && raw.trim() ? raw.trim() : undefined;
}

/**
 * Lê o filtro de `req.query` (rotas GET) com fallback para `req.body` (rotas POST de IA — ver
 * `postAiExecutiveSummary`/`postAiMentorPlaybook` — o client posta o filtro como JSON body, nunca
 * como query string; sem este fallback, todo endpoint de IA ignorava silenciosamente o mês/
 * vendedor/produto/origem/ICP selecionado na tela e sempre respondia pelo mês atual).
 */
function pick(req: Request, key: string): unknown {
  return (
    (req.query as Record<string, unknown>)[key] ??
    (req.body as Record<string, unknown> | undefined)?.[key]
  );
}

export function parseFilter(req: Request): CommercialIntelligenceFilter {
  return {
    month: parseMonth(pick(req, 'month')),
    owner: parseOwner(pick(req, 'owner')),
    product:
      typeof pick(req, 'product') === 'string'
        ? (pick(req, 'product') as string).trim()
        : undefined,
    source:
      typeof pick(req, 'source') === 'string' ? (pick(req, 'source') as string).trim() : undefined,
    icp: typeof pick(req, 'icp') === 'string' ? (pick(req, 'icp') as string).trim() : undefined,
    company:
      typeof pick(req, 'company') === 'string'
        ? (pick(req, 'company') as string).trim()
        : undefined,
  };
}

const VALID_TIERS: ForecastTier[] = ['Commit', 'BestCase', 'Pipeline', 'Upside'];

/** Teto de Decimal(14,2) — acima disso o Postgres rejeitaria/overflowaria a meta. */
export const GOAL_AMOUNT_MAX = 999_999_999_999.99;

/**
 * Valida o corpo de PUT /goals contra o contrato de armazenamento (Decimal(14,2) + ISO 4217):
 * amount finito, > 0, no máximo 2 casas decimais (nunca arredondar silenciosamente o que o
 * gestor digitou) e dentro do teto; currency código de 3 letras. Retorna erro legível ou o
 * input normalizado — puro e testável (controllerParsing.unit.test.ts).
 */
export function parseGoalInput(body: unknown):
  | { ok: true; period: string; amount: number; currency: string }
  | { ok: false; error: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'amount precisa ser um número maior que zero' };
  }
  if (amount > GOAL_AMOUNT_MAX) {
    return { ok: false, error: 'amount excede o máximo suportado (Decimal(14,2))' };
  }
  if (Math.abs(Math.round(amount * 100) / 100 - amount) > 1e-9) {
    return { ok: false, error: 'amount precisa ter no máximo 2 casas decimais' };
  }
  const currency =
    typeof b.currency === 'string' && b.currency.trim() ? b.currency.trim().toUpperCase() : 'BRL';
  if (!/^[A-Z]{3}$/.test(currency)) {
    return { ok: false, error: 'currency precisa ser um código ISO 4217 de 3 letras' };
  }
  return { ok: true, period: parseMonth(b.period), amount, currency };
}
const VALID_EXPORT_FORMATS: ExportFormat[] = ['csv', 'json', 'html'];

export class CommercialIntelligenceController {
  constructor(
    private useCases: CommercialIntelligenceUseCases,
    private aiService: CommercialIntelligenceAiService,
  ) {}

  /** Item 5 de "IA Agêntica de Vendas": dispara uma rodada de detecção de deal em risco
   * (silêncio/tom negativo/concorrente mencionado) e alerta os gestores reais da organização.
   * Disparo manual nesta primeira versão — agendamento 24/7 automático é um follow-up que
   * precisa de coordenação com o dono de `src/lib/queue/**` (Agente 07), fora deste escopo. */
  scanDealRisks = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const result = await detectDealRisks(organizationId);
      res.json({ success: true, data: result });
    } catch (error: any) {
      next(error);
    }
  };

  getOverview = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.executiveOverview(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getPipelineCreation = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.pipelineCreation(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getPerformance = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.performance(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getAging = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.aging(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getLosses = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.losses(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getLeadingIndicators = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.leadingIndicators(organizationId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getAlerts = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.alerts(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getCrmQuality = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.crmQuality(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  /** F4 (handoff 00→04): endpoint dedicado do relatório "Saúde da Sincronização Bitrix24" —
   * antes só existia composto em `crmQuality.bitrixSync`, sem rota própria (o 9º dos 17
   * relatórios do Documento Mestre estava "Parcial" no inventário). Mesma fórmula já
   * documentada em `metricsDictionary.ts` (`bitrix_sincronizacao`), sem filtro comercial —
   * saúde de sincronização é operacional (ver `CommercialIntelligenceUseCases.bitrixSyncHealth`). */
  getBitrixSyncHealth = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.bitrixSyncHealth(organizationId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getDeals = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const tierRaw = req.query.tier;
      const tier =
        typeof tierRaw === 'string' && VALID_TIERS.includes(tierRaw as ForecastTier)
          ? (tierRaw as ForecastTier)
          : undefined;
      const sort = req.query.sort === 'riskImpact' ? 'riskImpact' : undefined;
      const idsRaw = req.query.ids;
      const ids =
        typeof idsRaw === 'string' && idsRaw.trim()
          ? idsRaw
              .split(',')
              .map((v) => v.trim())
              .filter(Boolean)
          : undefined;
      const query: DealDrillDownQuery = {
        month: parseMonth(req.query.month),
        owner: parseOwner(req.query.owner),
        tier,
        stageId: typeof req.query.stageId === 'string' ? req.query.stageId : undefined,
        agingCritical: req.query.agingCritical === 'true',
        missingNextAction: req.query.missingNextAction === 'true',
        ids,
        limit: Number.isFinite(Number(req.query.limit)) ? Number(req.query.limit) : undefined,
        offset: Number.isFinite(Number(req.query.offset)) ? Number(req.query.offset) : undefined,
        sort,
      };
      const data = await this.useCases.dealsDrillDown(organizationId, query);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getForecastExplain = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.forecastExplain(
        organizationId,
        routeParam(req.params.leadId, 'leadId'),
      );
      if (!data) {
        res.status(404).json({ success: false, error: 'Negócio não encontrado' });
        return;
      }
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getMetricsDictionary = (_req: Request, res: Response) => {
    res.json({ success: true, data: METRICS_DICTIONARY });
  };

  getFilterOptions = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.filterOptions(organizationId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  // Devolve o CONTEÚDO cru (csv/json/html), com Content-Type/Content-Disposition explícitos —
  // não o envelope `{success,data}` do resto deste controller. Mesmo padrão já usado por
  // `LeadController.exportCsv` (`/api/leads/export/csv`), consumido no front por um `fetch` bruto
  // + `Blob`/`URL.createObjectURL` (ver `commercialIntelligenceApi.downloadExecutiveExport`),
  // nunca pelo `apiFetch`/`api.get` que assume corpo JSON `{success,data}`.
  getExport = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const formatRaw = typeof req.query.format === 'string' ? req.query.format : '';
      const format: ExportFormat = VALID_EXPORT_FORMATS.includes(formatRaw as ExportFormat)
        ? (formatRaw as ExportFormat)
        : 'json';
      const filter = parseFilter(req);
      const { content, mimeType, fileExtension } = await this.useCases.executiveExport(
        organizationId,
        filter,
        format,
      );
      const filename = `comercial-inteligente_${filter.month}_${new Date().toISOString().slice(0, 10)}.${fileExtension}`;
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(content);
    } catch (error: any) {
      next(error);
    }
  };

  getHealthScore = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.healthScore(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getForecastAccuracy = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.forecastAccuracy(organizationId);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getForecastCalibration = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.forecastCalibration(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getFunnelBottlenecks = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.funnelBottlenecks(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getSellerBenchmark = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.sellerBenchmark(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getChannelAttribution = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.channelAttribution(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getHiringScenario = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const additionalReps = Number(req.query.additionalReps);
      const data = await this.useCases.hiringScenario(
        organizationId,
        parseFilter(req),
        additionalReps,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getCloseDateIntelligence = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.closeDateIntelligence(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getJourney = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.journey(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getHistoricalTrends = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.useCases.historicalTrends(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  getGoal = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const month = parseMonth(req.query.month);
      const data = await this.useCases.getGoal(organizationId, month);
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  postAiExecutiveSummary = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.aiService.generateExecutiveSummary(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  postAiLossReasonAnalysis = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const leadId = typeof req.body?.leadId === 'string' ? req.body.leadId : '';
      if (!leadId) {
        res.status(400).json({ success: false, error: 'leadId é obrigatório.' });
        return;
      }
      const data = await this.aiService.analyzeLossReason(organizationId, leadId);
      if (!data) {
        res.status(404).json({ success: false, error: 'Negócio não encontrado' });
        return;
      }
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  postAiMentorPlaybook = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.aiService.generateMentorPlaybook(organizationId, parseFilter(req));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  postAiBitrixNote = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const leadId = typeof req.body?.leadId === 'string' ? req.body.leadId : '';
      if (!leadId) {
        res.status(400).json({ success: false, error: 'leadId é obrigatório.' });
        return;
      }
      const data = await this.aiService.draftBitrixRiskNote(organizationId, leadId);
      if (!data) {
        res.status(404).json({ success: false, error: 'Negócio não encontrado' });
        return;
      }
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };

  putGoal = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId, id: userId } = (req as AuthRequest).user;
      const parsed = parseGoalInput(req.body);
      if (!parsed.ok) {
        res.status(400).json({ success: false, error: parsed.error });
        return;
      }
      const data = await this.useCases.setGoal(
        organizationId,
        parsed.period,
        parsed.amount,
        userId,
        parsed.currency,
      );
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };
}
