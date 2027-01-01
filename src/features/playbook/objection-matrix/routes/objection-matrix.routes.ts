import { Router } from 'express';
import { container } from '../../../../shared/di/container.js';
import { requireRole } from '../../../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../../../shared/middlewares/validateRequest.js';
import { cleanMatrixBodyCopyMiddleware } from '../../brandFilter.js';
import { objectionMatrixItemSchema } from '../../playbook.schema.js';
import type { ObjectionMatrixController } from '../presentation/ObjectionMatrixController.js';

const router = Router();
const writeRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

router.get('/', (req, res, next) =>
  container.resolve<ObjectionMatrixController>('ObjectionMatrixController').list(req, res, next),
);

// Caminho literal antes de qualquer rota com :id no mesmo router (mesmo cuidado de lead.routes.ts
// com /export/csv e /batch-update) — aqui não há colisão real (nenhum POST/:id existe), mas
// mantém a convenção do repo.
router.post('/generate-suggestions', writeRoles, (req, res, next) =>
  container
    .resolve<ObjectionMatrixController>('ObjectionMatrixController')
    .generateSuggestions(req, res, next),
);

// Limpeza de cópia antes da validação (FIX-PLAYBOOKS-35): brand/segmento/persona
// fullwidth ou com invisível casam a forma limpa; texto livre só perde o invisível.
const cleanBodyCopy = cleanMatrixBodyCopyMiddleware(
  ['brand', 'segment', 'persona'],
  ['objectionTitle', 'objectionText', 'responseScript', 'keyDifferentiator'],
);

router.post(
  '/',
  writeRoles,
  cleanBodyCopy,
  validateRequest(objectionMatrixItemSchema),
  (req, res, next) =>
    container
      .resolve<ObjectionMatrixController>('ObjectionMatrixController')
      .create(req, res, next),
);

router.put(
  '/:id',
  writeRoles,
  cleanBodyCopy,
  validateRequest(objectionMatrixItemSchema.partial()),
  (req, res, next) =>
    container
      .resolve<ObjectionMatrixController>('ObjectionMatrixController')
      .update(req, res, next),
);

// Apenas ADMIN e GESTOR podem excluir itens da matriz — mesma restrição de contacts.delete.
router.delete('/:id', requireRole(['ADMIN', 'GESTOR']), (req, res, next) =>
  container.resolve<ObjectionMatrixController>('ObjectionMatrixController').remove(req, res, next),
);

export const objectionMatrixRoutes = router;
