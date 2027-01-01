import { Router } from 'express';
import { container } from '../../../../shared/di/container.js';
import { requireRole } from '../../../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../../../shared/middlewares/validateRequest.js';
import { cleanMatrixBodyCopyMiddleware } from '../../brandFilter.js';
import { qualificationMatrixItemSchema } from '../../playbook.schema.js';
import type { QualificationMatrixController } from '../presentation/QualificationMatrixController.js';

const router = Router();
const writeRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

router.get('/', (req, res, next) =>
  container
    .resolve<QualificationMatrixController>('QualificationMatrixController')
    .list(req, res, next),
);

// Limpeza de cópia antes da validação (FIX-PLAYBOOKS-35): brand/framework/categoria
// fullwidth ou com invisível casam a forma limpa; texto livre só perde o invisível.
const cleanBodyCopy = cleanMatrixBodyCopyMiddleware(
  ['brand', 'segment', 'persona', 'framework', 'questionCategory'],
  ['questionText', 'idealAnswer'],
);

router.post(
  '/',
  writeRoles,
  cleanBodyCopy,
  validateRequest(qualificationMatrixItemSchema),
  (req, res, next) =>
    container
      .resolve<QualificationMatrixController>('QualificationMatrixController')
      .create(req, res, next),
);

router.put(
  '/:id',
  writeRoles,
  cleanBodyCopy,
  validateRequest(qualificationMatrixItemSchema.partial()),
  (req, res, next) =>
    container
      .resolve<QualificationMatrixController>('QualificationMatrixController')
      .update(req, res, next),
);

// Apenas ADMIN e GESTOR podem excluir itens da matriz — mesma restrição de contacts.delete.
router.delete('/:id', requireRole(['ADMIN', 'GESTOR']), (req, res, next) =>
  container
    .resolve<QualificationMatrixController>('QualificationMatrixController')
    .remove(req, res, next),
);

export const qualificationMatrixRoutes = router;
