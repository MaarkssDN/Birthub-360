/**
 * Rotas da importação CSV nativa — etapa 1 (Agente 28 — Milo).
 * Montadas em `/api/import/csv` (authenticateToken + requireTenant no bootstrap).
 *
 * - POST /              importa lote mapeado (ADMIN/GESTOR/CLOSER/SDR)
 * - GET  /history       histórico/relatórios (inclui VISUALIZADOR)
 * - POST /:batchId/revert  reversão controlada do que o lote criou
 *
 * Tenant vem só do usuário autenticado — payload com organizationId é
 * rejeitado pelo schema fechado. Kill switch: CSV_IMPORT_ENABLED=false.
 */
import { Router } from 'express';
import { z } from 'zod';
import { auditAccessMiddleware } from '../../../lib/security/auditLog.middleware.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import { CSV_IMPORT_MAX_ROWS } from './csvImport.contract.js';
import { prismaCsvImportPort } from './csvImport.prisma.js';
import {
  canImportCsv,
  canViewCsvImportReports,
  importCsvBatch,
  revertCsvImportBatch,
} from './csvImport.service.js';

const rowSchema = z
  .object({
    name: z.string().max(200).optional(),
    email: z.string().max(320).optional(),
    phone: z.string().max(32).optional(),
    whatsapp: z.string().max(32).optional(),
    role: z.string().max(120).optional(),
    companyName: z.string().max(200).optional(),
    companyCnpj: z.string().max(32).optional(),
    city: z.string().max(120).optional(),
    state: z.string().max(2).optional(),
    source: z.string().max(120).optional(),
    observations: z.string().max(2000).optional(),
  })
  .strict();

const importBodySchema = z
  .object({
    batchId: z.string().uuid(),
    target: z.enum(['lead', 'contact']),
    duplicatePolicy: z.enum(['ignore', 'update', 'manual_review']).default('ignore'),
    rows: z.array(rowSchema).min(1).max(CSV_IMPORT_MAX_ROWS),
  })
  .strict();

function actorOf(req: AuthRequest) {
  return { id: req.user.id, role: req.user.role, organizationId: req.user.organizationId };
}

function assertEnabled(): void {
  if (process.env.CSV_IMPORT_ENABLED === 'false') {
    throw new AppError('Importação CSV temporariamente desativada.', 503);
  }
}

const router = Router();

// Sem auditAccessMiddleware nos POSTs: o serviço grava o AuditLog do lote
// (contagens + IDs criados); o middleware duplicaria sem entityId.
router.post('/', validateRequest(importBodySchema), async (req, res, next) => {
  try {
    assertEnabled();
    const authReq = req as unknown as AuthRequest;
    if (!canImportCsv(authReq.user.role)) {
      throw new AppError('Seu perfil não pode importar planilhas.', 403);
    }
    const result = await importCsvBatch(prismaCsvImportPort, actorOf(authReq), req.body);
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

router.get(
  '/history',
  auditAccessMiddleware('CsvImportBatch', 'EXPORT'),
  async (req, res, next) => {
    try {
      const authReq = req as unknown as AuthRequest;
      if (!canViewCsvImportReports(authReq.user.role)) {
        throw new AppError('Seu perfil não pode ver relatórios de importação.', 403);
      }
      const limit = Number.parseInt(String(req.query.limit ?? '20'), 10);
      const history = await prismaCsvImportPort.listBatchAudits(
        authReq.user.organizationId,
        Number.isNaN(limit) ? 20 : limit,
      );
      res.json({ success: true, data: history });
    } catch (error) {
      next(error);
    }
  },
);

router.post('/:batchId/revert', async (req, res, next) => {
  try {
    assertEnabled();
    const authReq = req as unknown as AuthRequest;
    if (!canImportCsv(authReq.user.role)) {
      throw new AppError('Seu perfil não pode reverter importações.', 403);
    }
    const batchId = String(req.params.batchId ?? '');
    if (!z.string().uuid().safeParse(batchId).success) {
      throw new AppError('Lote de importação não encontrado.', 404);
    }
    const result = await revertCsvImportBatch(prismaCsvImportPort, actorOf(authReq), batchId);
    if (!result.ok) {
      if (result.reason === 'forbidden') {
        throw new AppError('Você só pode reverter lotes importados por você.', 403);
      }
      if (result.reason === 'already_reverted') {
        throw new AppError('Este lote já foi revertido.', 409);
      }
      throw new AppError('Lote de importação não encontrado.', 404);
    }
    res.json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
});

export const csvImportRoutes = router;
