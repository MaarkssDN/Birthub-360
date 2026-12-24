import type { NextFunction, Request, Response } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type { UsageUseCases } from '../application/UsageUseCases.js';

const MIN_DAYS = 7;
const MAX_DAYS = 90;
const DEFAULT_DAYS = 30;

function parseDays(raw: unknown): number {
  // Cópia traz dígito fullwidth/invisível ('７\u200b'): limpa antes de parsear,
  // senão o período pedido caía no padrão em silêncio.
  const cleaned = String(raw ?? '')
    .normalize('NFKC')
    .replace(/[\u200b-\u200d\ufeff\u00ad\s]/g, '');
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isFinite(parsed)) return DEFAULT_DAYS;
  return Math.min(Math.max(parsed, MIN_DAYS), MAX_DAYS);
}

export class UsageController {
  constructor(private usageUseCases: UsageUseCases) {}

  /** GET /api/usage?days=30 — consumo de IA da organização. */
  getSummary = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId } = (req as AuthRequest).user;
      const data = await this.usageUseCases.summary(organizationId, parseDays(req.query.days));
      res.json({ success: true, data });
    } catch (error: any) {
      next(error);
    }
  };
}
