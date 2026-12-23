import { type NextFunction, type Request, type Response, Router } from 'express';
import { AuditService } from '../../lib/audit/audit.service.js';
import { clampQueryLimit } from '../../shared/http/queryLimit.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { requireRole } from '../../shared/middlewares/requireRole.js';
import { lgpdService } from './lgpd.service.js';

export const lgpdRouter = Router();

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

const OPT_OUT_CHANNELS = ['email', 'whatsapp', 'voice', 'global'];
const OPT_OUT_ORIGINS = ['email', 'whatsapp', 'voice', 'manual', 'import'];
const OPT_OUT_ROLES = ['ADMIN', 'GESTOR', 'CLOSER', 'SDR'];

// Consulta de Status de Opt-Out por Contato e Canal (B-13 e §27). Mesmo papel
// mínimo do POST: sem isso, qualquer usuário autenticado do tenant consultava
// o opt-out de qualquer contato.
lgpdRouter.get(
  '/opt-out/:contactId',
  requireRole(OPT_OUT_ROLES),
  (req: Request, res: Response, next: NextFunction): void => {
    (async () => {
      const { organizationId } = (req as AuthRequest).user;
      const contactId = routeParam(req.params.contactId, 'contactId');
      const channel = String(req.query.channel ?? 'global').toLowerCase();
      if (!OPT_OUT_CHANNELS.includes(channel)) {
        res
          .status(400)
          .json({
            success: false,
            error: `channel deve ser um de: ${OPT_OUT_CHANNELS.join(', ')}.`,
          });
        return;
      }
      const status = await lgpdService.checkOptOut(
        contactId,
        channel as 'email' | 'whatsapp' | 'voice' | 'global',
        organizationId,
      );
      res.json({ success: true, data: status });
    })().catch(next);
  },
);

function validateOptOutBody(b: Record<string, unknown>): string | null {
  if ((b.contactId as string).length > 128) return 'contactId inválido.';
  if (b.channel !== undefined && !OPT_OUT_CHANNELS.includes(String(b.channel).toLowerCase())) {
    return `channel deve ser um de: ${OPT_OUT_CHANNELS.join(', ')}.`;
  }
  if (b.scope !== undefined && !OPT_OUT_CHANNELS.includes(String(b.scope).toLowerCase())) {
    return `scope deve ser um de: ${OPT_OUT_CHANNELS.join(', ')}.`;
  }
  if (
    b.originChannel !== undefined &&
    !OPT_OUT_ORIGINS.includes(String(b.originChannel).toLowerCase())
  ) {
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
  requireRole(OPT_OUT_ROLES),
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

      // Normaliza caixa antes do service/auditoria: a validação aceita
      // 'EMAIL'/'WhatsApp', mas o enum/registro é sempre minúsculo.
      const normalizedChannel = channel !== undefined ? String(channel).toLowerCase() : undefined;
      const normalizedScope = scope !== undefined ? String(scope).toLowerCase() : undefined;
      const normalizedOrigin =
        originChannel !== undefined ? String(originChannel).toLowerCase() : 'manual';

      await lgpdService.recordOptOut({
        organizationId,
        contactId,
        channel: normalizedChannel as 'email' | 'whatsapp' | 'voice' | 'global' | undefined,
        scope: normalizedScope as 'email' | 'whatsapp' | 'voice' | 'global' | undefined,
        originChannel: normalizedOrigin,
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
        afterState: { channel: normalizedChannel, scope: normalizedScope, reason },
      });

      res.status(201).json({
        success: true,
        message: 'Opt-out registrado com sucesso.',
      });
    })().catch(next);
  },
);
