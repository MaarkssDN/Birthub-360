import { type NextFunction, type Request, type Response, Router } from 'express';
import { AuditService } from '../../lib/audit/audit.service.js';
import { prisma } from '../../lib/prisma.js';
import { requestContext } from '../../lib/async-context.js';
import { suggestPrivacySlug, validatePrivacySlug } from './privacySlug.js';
import { clampQueryLimit } from '../../shared/http/queryLimit.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { lgpdService } from './lgpd.service.js';

export const lgpdRouter = Router();

// Bypass escopado só no lookup de colisão de slug (B2 Pietro): a policy de
// Organization só enxerga a própria linha; select mínimo, sem revelar a dona.
async function findOrganizationIdByPrivacySlug(slug: string): Promise<{ id: string } | null> {
  return requestContext.run({ bypassRls: true }, () =>
    prisma.organization.findUnique({ where: { privacySlug: slug }, select: { id: true } }),
  );
}

// Exclusão / Anonimização de Titular (LGPD Art. 18) — irreversível, por isso exige um papel
// mínimo (ADMIN/GESTOR), mesmo padrão de src/features/commercial-intelligence/routes/
// commercialIntelligence.routes.ts. Este router é montado em server.ts com
// `authenticateToken, requireTenant`, então `req.user` sempre existe aqui.
lgpdRouter.delete(
  '/titular/:contactId',
  requireRole(['ADMIN', 'GESTOR']),
  (req: Request, res: Response, next: NextFunction): void => {
    (async () => {
      // organizationId vem exclusivamente do usuário autenticado (req.user, populado por
      // authenticateToken a partir da sessão) — nunca de um header controlado pelo cliente.
      // Um fallback para `x-organization-id` aqui permitiria que qualquer requisição forjasse
      // esse header e apagasse/anonimizasse dados de OUTRO tenant.
      const { organizationId, id: actorId } = (req as AuthRequest).user;
      const contactId = routeParam(req.params.contactId, 'contactId');
      const result = await lgpdService.eraseContact(organizationId, contactId, actorId);

      // Registro explícito, além do UPDATE genérico de Contact que a extensão de auditoria do
      // Prisma já grava (src/lib/prisma.ts) — este identifica claramente, para quem lê a trilha em
      // AuditLogs.tsx, que a ação foi um exercício do direito de exclusão/anonimização (LGPD art.
      // 18), não uma edição de cadastro comum.
      await AuditService.log({
        action: 'DELETE',
        entity: 'LGPD_TITULAR',
        entityId: contactId,
        actorId,
        tenantId: organizationId,
        ipAddress: req.ip,
        afterState: { ...result },
      });

      res.json({
        message: 'Dados do titular anonimizados com sucesso.',
        result,
      });
    })().catch(next);
  },
);

// Exportação / Portabilidade de Titular (LGPD Art. 18 V) — mesmo papel mínimo da exclusão acima:
// os dados exportados aqui (nome, e-mail, telefone, WhatsApp, LinkedIn, observações) são o PII
// completo do titular; sem essa checagem, qualquer usuário autenticado do tenant (ex.: SDR)
// conseguia baixar o dossiê completo de qualquer contato, não só ADMIN/GESTOR.
lgpdRouter.get(
  '/titular/:contactId/export',
  requireRole(['ADMIN', 'GESTOR']),
  (req: Request, res: Response, next: NextFunction): void => {
    (async () => {
      // Mesmo raciocínio da rota de exclusão acima: organizationId só do usuário autenticado.
      const { organizationId, id: actorId } = (req as AuthRequest).user;
      const contactId = routeParam(req.params.contactId, 'contactId');
      // Senha de transporte OPCIONAL via header dedicado (nunca query string — vazaria em logs
      // de acesso/proxy). Se ausente ou < 8 chars, o serviço devolve apenas o pacote em claro.
      const exportPasswordHeader = req.headers['x-lgpd-export-password'];
      const encryptionPassword =
        typeof exportPasswordHeader === 'string' && exportPasswordHeader.trim().length >= 8
          ? exportPasswordHeader.trim()
          : undefined;
      const data = await lgpdService.exportContactData(organizationId, contactId, {
        requestedByUserId: actorId,
        encryptionPassword,
      });

      // Rota só de leitura — não passa pela extensão de auditoria do Prisma (que só cobre
      // create/update/delete, ver src/lib/prisma.ts), então sem este registro explícito o
      // download completo de PII de um titular não deixava nenhum rastro em AuditLog.
      await AuditService.log({
        action: 'EXPORT',
        entity: 'LGPD_TITULAR',
        entityId: contactId,
        actorId,
        tenantId: organizationId,
        ipAddress: req.ip,
      });

      res.json(data);
    })().catch(next);
  },
);

// Listagem de Logs de Auditoria de Segurança & LGPD
lgpdRouter.get(
  '/audit-logs',
  requireRole(['ADMIN', 'GESTOR']),
  (req: Request, res: Response, next: NextFunction): void => {
    (async () => {
      const { organizationId } = (req as AuthRequest).user;
      const limit = Math.min(clampQueryLimit(req.query.limit), 100);
      const { prisma } = await import('../../lib/prisma.js');

      const logs = await prisma.auditLog.findMany({
        where: {
          tenantId: organizationId,
        },
        orderBy: {
          timestamp: 'desc',
        },
        take: limit,
      });

      // ACHADO REAL (Piloto 025): a resposta trazia `logs` na raiz em vez de `data` — o cliente
      // HTTP genérico (`src/lib/api.ts`) sempre desembrulha `data.data`, então
      // `api.get('/api/lgpd/audit-logs')` sempre devolvia `undefined` pra qualquer chamador. A
      // aba "Auditoria & LGPD" nunca mostrou nenhum log, pra nenhum usuário, desde sempre.
      res.json({
        success: true,
        data: { logs },
      });
    })().catch(next);
  },
);

// Consulta de Status de Opt-Out por Contato e Canal (B-13 e §27)
lgpdRouter.get('/opt-out/:contactId', (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId } = (req as AuthRequest).user;
    const contactId = routeParam(req.params.contactId, 'contactId');
    const channel = (req.query.channel as string) || 'global';
    const status = await lgpdService.checkOptOut(contactId, channel, organizationId);
    res.json({ success: true, data: status });
  })().catch(next);
});

const OPT_OUT_CHANNELS = ['email', 'whatsapp', 'voice', 'global'];
const OPT_OUT_ORIGINS = ['email', 'whatsapp', 'voice', 'manual', 'import'];

function validateOptOutBody(b: Record<string, unknown>): string | null {
  if ((b.contactId as string).length > 128) return 'contactId inválido.';
  if (b.channel !== undefined && !OPT_OUT_CHANNELS.includes(String(b.channel).toLowerCase())) {
    return `channel deve ser um de: ${OPT_OUT_CHANNELS.join(', ')}.`;
  }
  if (b.scope !== undefined && !OPT_OUT_CHANNELS.includes(b.scope as string)) {
    return `scope deve ser um de: ${OPT_OUT_CHANNELS.join(', ')}.`;
  }
  if (b.originChannel !== undefined && !OPT_OUT_ORIGINS.includes(b.originChannel as string)) {
    return `originChannel deve ser um de: ${OPT_OUT_ORIGINS.join(', ')}.`;
  }
  for (const field of ['reason', 'evidence'] as const) {
    const v = b[field];
    if (v !== undefined && (typeof v !== 'string' || v.length > 5000)) {
      return `${field} deve ser texto de até 5000 caracteres.`;
    }
  }
  return null;
}

// Registro de Opt-Out Manual / Expresso de Contato
lgpdRouter.post(
  '/opt-out',
  requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']),
  (req: Request, res: Response, next: NextFunction): void => {
    (async () => {
      const { organizationId, id: actorId } = (req as AuthRequest).user;
      const { contactId, channel, scope, originChannel, reason, evidence } = req.body ?? {};
      if (!contactId || typeof contactId !== 'string') {
        res.status(400).json({ success: false, error: 'contactId é obrigatório.' });
        return;
      }
      // Corpo JSON não é tipado em runtime: scope vazio/desconhecido ou `evidence: {}` chegavam ao
      // Prisma (enum/String) e viravam 500 — valida na borda.
      const invalid = validateOptOutBody({
        contactId,
        channel,
        scope,
        originChannel,
        reason,
        evidence,
      });
      if (invalid) {
        res.status(400).json({ success: false, error: invalid });
        return;
      }

      await lgpdService.recordOptOut({
        organizationId,
        contactId,
        channel,
        scope,
        originChannel: originChannel ?? 'manual',
        reason,
        evidence,
        actorUserId: actorId,
      });

      await AuditService.log({
        action: 'UPDATE',
        entity: 'LGPD_OPTOUT',
        entityId: contactId,
        actorId,
        tenantId: organizationId,
        ipAddress: req.ip,
        afterState: { channel, scope, reason },
      });

      res.status(201).json({
        success: true,
        message: 'Opt-out registrado com sucesso.',
      });
    })().catch(next);
  },
);

// Dossiê do próprio operador autenticado (DSR Fatia 1): sessão já prova a
// identidade; devolve só os dados de conta do próprio usuário, escopados à
// org da sessão. Id de outro usuário/org nunca é aceito do cliente.
lgpdRouter.get('/me', (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId, id: actorId } = (req as AuthRequest).user;
    const me = await prisma.user.findFirst({
      where: { id: actorId, organizationId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        emailVerified: true,
        createdAt: true,
        updatedAt: true,
        organization: { select: { id: true, name: true, privacySlug: true } },
      },
    });
    if (!me) {
      res.status(404).json({ success: false, error: 'not_found' });
      return;
    }
    await AuditService.log({
      action: 'READ',
      entity: 'LGPD_OPERATOR_SELF',
      entityId: actorId,
      actorId,
      tenantId: organizationId,
      ipAddress: req.ip,
    });
    res.json({ success: true, data: me });
  })().catch(next);
});

// ADMIN define o slug público de privacidade da própria org (Fatia 1).
// Imutável após o primeiro pedido DSR da org; colisão com outra org = 409.
lgpdRouter.patch('/privacy-slug', requireRole(['ADMIN']), (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId, id: actorId } = (req as AuthRequest).user;
    const validated = validatePrivacySlug((req.body as { slug?: unknown })?.slug);
    if (!validated.ok) {
      res.status(400).json({ success: false, error: 'invalid_slug', reason: validated.reason });
      return;
    }
    const existingRequests = await prisma.dataSubjectRequest.count({ where: { organizationId } });
    if (existingRequests > 0) {
      res.status(409).json({ success: false, error: 'slug_immutable_after_first_request' });
      return;
    }
    const taken = await findOrganizationIdByPrivacySlug(validated.slug);
    if (taken && taken.id !== organizationId) {
      res.status(409).json({ success: false, error: 'slug_taken' });
      return;
    }
    let org;
    try {
      org = await prisma.organization.update({
        where: { id: organizationId },
        data: { privacySlug: validated.slug },
        select: { id: true, privacySlug: true },
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        res.status(409).json({ success: false, error: 'slug_taken' });
        return;
      }
      throw error;
    }
    await AuditService.log({
      action: 'UPDATE',
      entity: 'LGPD_PRIVACY_SLUG',
      entityId: organizationId,
      actorId,
      tenantId: organizationId,
      ipAddress: req.ip,
      afterState: { privacySlug: org.privacySlug },
    });
    res.json({ success: true, data: org });
  })().catch(next);
});

// Leitura do slug da própria org para ADMIN/GESTOR, com flag de imutabilidade.
lgpdRouter.get('/privacy-slug', requireRole(['ADMIN', 'GESTOR']), (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId } = (req as AuthRequest).user;
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, privacySlug: true },
    });
    if (!org) {
      res.status(404).json({ success: false, error: 'not_found' });
      return;
    }
    const requests = await prisma.dataSubjectRequest.count({ where: { organizationId } });
    res.json({ success: true, data: { ...org, immutable: requests > 0 } });
  })().catch(next);
});

// Checagem de disponibilidade do slug para ADMIN, sem revelar a org dona.
lgpdRouter.post('/privacy-slug/check', requireRole(['ADMIN']), (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId } = (req as AuthRequest).user;
    const validated = validatePrivacySlug((req.body as { slug?: unknown })?.slug);
    if (!validated.ok) {
      res.json({ success: true, data: { available: false, reason: validated.reason } });
      return;
    }
    const taken = await findOrganizationIdByPrivacySlug(validated.slug);
    res.json({
      success: true,
      data: { slug: validated.slug, available: !taken || taken.id === organizationId },
    });
  })().catch(next);
});

// Sugestão de slug a partir do nome da própria org, para ADMIN.
lgpdRouter.get('/privacy-slug/suggest', requireRole(['ADMIN']), (req: Request, res: Response, next: NextFunction): void => {
  (async () => {
    const { organizationId } = (req as AuthRequest).user;
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      select: { name: true, privacySlug: true },
    });
    res.json({ success: true, data: { suggestion: org ? suggestPrivacySlug(org.name) : null, current: org?.privacySlug ?? null } });
  })().catch(next);
});
