import express from 'express';
import { requireTenant } from '../middlewares/rbac.js';
import {
  listSessionsHandler,
  createSessionHandler,
  updateSessionHandler,
  deleteSessionHandler,
} from '../controllers/session.controller.js';

const router = express.Router();

export function validateSessionIdParam(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction,
): void {
  const id = String(req.params.id ?? '');
  if (!id.trim() || id.length > 200) {
    res.status(400).json({ error: 'INVALID_SESSION_ID' });
    return;
  }
  next();
}

router.get('/sessions', requireTenant, listSessionsHandler);
router.post('/sessions', requireTenant, createSessionHandler);
router.put('/sessions/:id', requireTenant, validateSessionIdParam, updateSessionHandler);
router.delete('/sessions/:id', requireTenant, validateSessionIdParam, deleteSessionHandler);

export default router;
