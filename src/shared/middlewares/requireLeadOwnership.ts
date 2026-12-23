import type { NextFunction, Request, Response } from 'express';
import { hasRequiredRole, UNVERIFIED_ROLE } from '../../lib/auth/authorization.js';
import { prisma } from '../../lib/prisma.js';
import type { AuthRequest } from './authenticateToken.js';

/**
 * CLOSER/SDR só pode editar/excluir/reenriquecer os leads que capturou — GESTOR/ADMIN já são
 * liberados por `requireRole` antes desta checagem e continuam sem restrição de dono (gerenciam
 * qualquer lead da organização).
 *
 * `Lead.owner` guarda, na maioria dos casos, o `User.id` de quem capturou o lead (atribuição
 * manual em LeadUseCases.createLead ou round-robin em assignment.service.ts) — mas leads
 * importados do Bitrix24 (`bitrix/service/leads.ts`/`deals.ts`, via
 * `resolveAtlasUserNameByEmail`) gravam o **nome** (`User.name`) de quem está marcado como
 * responsável lá, não o id. O campo mistura as duas convenções na mesma coluna (ver
 * `.agents/handoffs/onda-7/04-para-06-owner-bitrix-nome-nao-id.md` para o achado completo e o
 * pedido de correção na origem, dono do arquivo é o Agente 06). Até essa correção chegar na
 * origem, comparar só por id bloquearia (403 indevido) um CLOSER/SDR tentando editar um lead que
 * ele mesmo importou/recebeu do Bitrix — por isso o fallback por nome abaixo, restrito ao próprio
 * usuário autenticado (nunca compara contra o nome de outra pessoa).
 */
export function requireLeadOwnership() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as unknown as AuthRequest;

    // FIX-AUTH-95 — defesa em profundidade fail-closed: sem usuário ou com
    // papel fora da forma string (array/objeto/número/branco de contexto
    // parcial ou desserializado), a comparação abaixo tratava o contexto
    // como gestão sem restrição ou lançava TypeError; a sentinela
    // UNVERIFIED do authenticateToken (FIX-AUTH-89) também passava. Só
    // papel string não-vazio e verificado segue para a checagem de posse.
    const user: unknown = authReq.user;
    const role =
      user != null && typeof user === 'object' && !Array.isArray(user)
        ? (user as { role?: unknown }).role
        : undefined;
    if (typeof role !== 'string' || role.trim().length === 0 || role === UNVERIFIED_ROLE) {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
    // Defesa em profundidade: sem authenticateToken/requireTenant antes, authReq.user é
    // undefined e o acesso a .role lançaria TypeError (500 genérico). Não autenticado é 401,
    // autenticado sem tenant é 403 — envelope code/retryable padrão do errorHandler.
    if (!authReq.user) {
      res.status(401).json({
        code: 'UNAUTHORIZED',
        error: 'Autenticação necessária.',
        retryable: false,
      });
      return;
    }
    if (!authReq.user.organizationId) {
        code: 'FORBIDDEN',
        error: 'User is not associated with any tenant/organization.',
        retryable: false,
      });
      return;
    }

    // FIX-AUTH-97 — só gestão canônica (ADMIN/GESTOR exatos, mesma fonte
    // do requireRole) libera sem restrição de dono. Antes, qualquer papel
    // string fora de CLOSER/SDR caía neste ramo: VISUALIZADOR, papel
    // desconhecido e variantes de caixa/espaços ('closer', 'ADMIN ')
    // passavam como gestão se a guarda fosse montada sem o requireRole
    // antes — a defesa em profundidade não negava por si.
    if (hasRequiredRole(role, ['ADMIN', 'GESTOR'])) {
    if (authReq.user.role !== 'CLOSER' && authReq.user.role !== 'SDR') {
      next();
      return;
    }

    if (role !== 'CLOSER' && role !== 'SDR') {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
      });
      return;
    }

    // FIX-AUTH-96 — papel válido não basta: id/organizationId em branco ou
    // fora da forma string iam direto ao Prisma (500 em vez do 403
    // fail-closed) e id em branco casava com owner em branco, liberando
    // lead sem dono real. Só identidade string não-vazia consulta o banco,
    // sem aparar o valor real (mesma semântica das FIX-AUTH-70/88/90).
    const userId = (user as { id?: unknown }).id;
    const organizationId = (user as { organizationId?: unknown }).organizationId;
    if (
      typeof userId !== 'string' ||
      userId.trim().length === 0 ||
      typeof organizationId !== 'string' ||
      organizationId.trim().length === 0
    ) {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
      });
      return;
    }

    // FIX-AUTH-98 — id do lead fora da forma string não-vazia (params
    // ausente, array/número/branco de mount sem a rota canônica) lançava
    // em routeParam/TypeError em vez do 404 de lead inexistente; e a
    // rejeição do Prisma propagava sem resposta controlada da guarda.
    // Id malformado nega 404 sem consultar o banco; falha do banco nega
    // 500 genérico, sem vazar o erro nem liberar a rota.
    const leadId: unknown = (req.params as { id?: unknown } | undefined)?.id;
    if (typeof leadId !== 'string' || leadId.trim().length === 0) {
      res.status(404).json({ success: false, error: 'Lead not found' });
      return;
    }

    let ownsById: boolean;
    let ownsByLegacyName: boolean;
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        select: { owner: true },
      });

      if (!lead) {
        res.status(404).json({ success: false, error: 'Lead not found' });
        return;
      }

      ownsById = lead.owner === userId;
      ownsByLegacyName =
        !ownsById && lead.owner != null && (await ownerMatchesUserName(lead.owner, userId));
    } catch {
      res.status(500).json({ success: false, error: 'Internal Server Error.' });
      return;
    }

    if (!ownsById && !ownsByLegacyName) {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
        where: { id: routeParam(req.params.id, 'id'), organizationId: authReq.user.organizationId },
      });

    // FIX-AUTH-96 — papel válido não basta: id/organizationId em branco ou
    // fora da forma string iam direto ao Prisma (500 em vez do 403
    // fail-closed) e id em branco casava com owner em branco, liberando
    // lead sem dono real. Só identidade string não-vazia consulta o banco,
    // sem aparar o valor real (mesma semântica das FIX-AUTH-70/88/90).
    const userId = (user as { id?: unknown }).id;
    const organizationId = (user as { organizationId?: unknown }).organizationId;
    if (
      typeof userId !== 'string' ||
      userId.trim().length === 0 ||
      typeof organizationId !== 'string' ||
      organizationId.trim().length === 0
    ) {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
      });
      return;
    }

    // FIX-AUTH-98 — id do lead fora da forma string não-vazia (params
    // ausente, array/número/branco de mount sem a rota canônica) lançava
    // em routeParam/TypeError em vez do 404 de lead inexistente; e a
    // rejeição do Prisma propagava sem resposta controlada da guarda.
    // Id malformado nega 404 sem consultar o banco; falha do banco nega
    // 500 genérico, sem vazar o erro nem liberar a rota.
    const leadId: unknown = (req.params as { id?: unknown } | undefined)?.id;
    if (typeof leadId !== 'string' || leadId.trim().length === 0) {
      res.status(404).json({ success: false, error: 'Lead not found' });
      return;
    }

    let ownsById: boolean;
    let ownsByLegacyName: boolean;
    try {
      const lead = await prisma.lead.findFirst({
        where: { id: leadId, organizationId },
        select: { owner: true },
      });

      if (!lead) {
        res.status(404).json({ success: false, error: 'Lead not found' });
        return;
      }

      ownsById = lead.owner === userId;
      ownsByLegacyName =
        !ownsById && lead.owner != null && (await ownerMatchesUserName(lead.owner, userId));
    } catch {
      res.status(500).json({ success: false, error: 'Internal Server Error.' });
      return;
    }

    if (!ownsById && !ownsByLegacyName) {
      res.status(403).json({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
        where: { id: routeParam(req.params.id, 'id'), organizationId: authReq.user.organizationId },
      });

      if (!lead) {
        res.status(404).json({
          success: false,
          code: 'NOT_FOUND',
          error: 'Lead not found',
          retryable: false,
        });
        return;
      }

      const ownsById = lead.owner === authReq.user.id;
      const ownsByLegacyName =
        !ownsById &&
        lead.owner != null &&
        (await ownerMatchesUserName(lead.owner, authReq.user.id));
        !ownsById && lead.owner != null && (await ownerMatchesUserName(lead.owner, authReq.user.id));

      if (!ownsById && !ownsByLegacyName) {
        res.status(403).json({
          success: false,
          code: 'FORBIDDEN',
          error: 'Você só pode editar leads que você capturou.',
          retryable: false,
        });
        return;
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

async function ownerMatchesUserName(owner: string, userId: string): Promise<boolean> {
  // FIX-AUTH-96: nome/owner só de espaços não são identidade — casar os
  // dois liberava qualquer lead com owner em branco para CLOSER/SDR com
  // nome em branco.
  if (owner.trim().length === 0) return false;
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } });
  return (
    typeof user?.name === 'string' && user.name.trim().length > 0 && user.name === owner
  );
}
