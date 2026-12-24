import type { Request, Response } from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requireLeadOwnership } from '../requireLeadOwnership.js';

// FIX-AUTH-95: prisma mockado — a guarda não pode consultar o banco nem
// liberar a rota quando o envelope de sessão está malformado.
const { leadFindFirstMock, userFindUniqueMock } = vi.hoisted(() => ({
  leadFindFirstMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
}));

vi.mock('../../../lib/prisma.js', () => ({
  prisma: {
    lead: { findFirst: leadFindFirstMock },
    user: { findUnique: userFindUniqueMock },
  },
}));

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
}

describe('requireLeadOwnership', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // FIX-AUTH-95 — sem usuário ou com papel fora da forma string, a guarda
  // tratava o contexto como gestão sem restrição (next direto) ou lançava
  // TypeError; UNVERIFIED (sentinela fail-closed do authenticateToken,
  // FIX-AUTH-89) também passava. Tudo isso nega 403 sem consultar o banco.
  it('nega 403 sem consultar o banco quando usuário/papel estão malformados', async () => {
    const malformedUsers: unknown[] = [
      undefined,
      null,
      'user-1',
      { id: 'user-1', organizationId: 'org-1' },
      { id: 'user-1', organizationId: 'org-1', role: ['CLOSER'] },
      { id: 'user-1', organizationId: 'org-1', role: { toString: () => 'ADMIN' } },
      { id: 'user-1', organizationId: 'org-1', role: 42 },
      { id: 'user-1', organizationId: 'org-1', role: '   ' },
      { id: 'user-1', organizationId: 'org-1', role: 'UNVERIFIED' },
    ];

    for (const user of malformedUsers) {
      const req = { user, params: { id: 'lead-1' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      await requireLeadOwnership()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
      });
      expect(next).not.toHaveBeenCalled();
    }
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(userFindUniqueMock).not.toHaveBeenCalled();
  });

  // FIX-AUTH-96 — papel válido não basta: CLOSER/SDR com id/organizationId
  // em branco ou fora da forma string ia direto ao Prisma (500 em vez do
  // 403 fail-closed) e id em branco casava com owner em branco, liberando
  // lead sem dono real; o fallback legado por nome idem com nome/owner só
  // de espaços. Identidade malformada nega 403 sem consultar o banco.
  it('nega 403 sem consultar o banco quando id/organizationId do CLOSER/SDR estão malformados', async () => {
    const malformedIdentities: unknown[] = [
      { id: '   ', organizationId: 'org-1', role: 'CLOSER' },
      { id: '', organizationId: 'org-1', role: 'SDR' },
      { id: ['user-1'], organizationId: 'org-1', role: 'CLOSER' },
      { id: 42, organizationId: 'org-1', role: 'CLOSER' },
      { organizationId: 'org-1', role: 'CLOSER' },
      { id: 'user-1', organizationId: '   ', role: 'CLOSER' },
      { id: 'user-1', organizationId: ['org-1'], role: 'SDR' },
      { id: 'user-1', organizationId: { toString: () => 'org-1' }, role: 'CLOSER' },
      { id: 'user-1', role: 'CLOSER' },
    ];

    for (const user of malformedIdentities) {
      const req = { user, params: { id: 'lead-1' } } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      await requireLeadOwnership()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(next).not.toHaveBeenCalled();
    }
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(userFindUniqueMock).not.toHaveBeenCalled();

    // Fallback legado: owner e nome só de espaços não são identidade.
    leadFindFirstMock.mockResolvedValue({ owner: '   ' });
    userFindUniqueMock.mockResolvedValue({ name: '   ' });
    const blankNameReq = {
      user: { id: 'user-1', organizationId: 'org-1', role: 'CLOSER' },
      params: { id: 'lead-1' },
    } as unknown as Request;
    const blankNameRes = makeRes();
    const blankNameNext = vi.fn();
    await requireLeadOwnership()(blankNameReq, blankNameRes, blankNameNext);
    expect(blankNameRes.status).toHaveBeenCalledWith(403);
    expect(blankNameNext).not.toHaveBeenCalled();
  });

  // FIX-AUTH-97 — a 95/96 fecharam usuário/papel/identidade malformados,
  // mas qualquer papel string fora de CLOSER/SDR caía no ramo de gestão
  // sem restrição: VISUALIZADOR (papel real sem escrita), papel
  // desconhecido e variantes de caixa/espaços ('closer', ' CLOSER ',
  // 'ADMIN ') passavam como gestão se a guarda fosse montada sem o
  // requireRole canônico antes. Só ADMIN/GESTOR exatos liberam sem
  // restrição; o resto nega 403 sem consultar o banco.
  it('nega 403 sem consultar o banco quando papel string não é gestão nem CLOSER/SDR', async () => {
    const nonManagementRoles = ['VISUALIZADOR', 'SUPER_ADMIN', 'closer', ' CLOSER ', 'ADMIN '];

    for (const role of nonManagementRoles) {
      const req = {
        user: { id: 'user-1', organizationId: 'org-1', role },
        params: { id: 'lead-1' },
      } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      await requireLeadOwnership()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(403);
      expect(res.json).toHaveBeenCalledWith({
        success: false,
        error: 'Você só pode editar leads que você capturou.',
      });
      expect(next).not.toHaveBeenCalled();
    }
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(userFindUniqueMock).not.toHaveBeenCalled();

    const gestorReq = {
      user: { id: 'user-1', organizationId: 'org-1', role: 'GESTOR' },
      params: { id: 'lead-1' },
    } as unknown as Request;
    const gestorNext = vi.fn();
    await requireLeadOwnership()(gestorReq, makeRes(), gestorNext);
    expect(gestorNext).toHaveBeenCalledTimes(1);
    expect(leadFindFirstMock).not.toHaveBeenCalled();
  });

  // FIX-AUTH-98 — as 95/96/97 fecharam usuário/papel/identidade, mas o
  // id do lead malformado (params ausente, id array/número/em branco)
  // lançava em routeParam/TypeError e a rejeição do Prisma propagava sem
  // resposta controlada da guarda. Id malformado é lead inexistente
  // (404 sem consultar o banco); falha do banco é 500 genérico sem vazar
  // o erro e sem liberar a rota.
  it('responde 404 sem banco para id malformado e 500 genérico em falha do banco', async () => {
    const malformedParams: unknown[] = [
      undefined,
      {},
      { id: ['lead-1'] },
      { id: 42 },
      { id: '   ' },
      { id: '' },
    ];

    for (const params of malformedParams) {
      const req = {
        user: { id: 'user-1', organizationId: 'org-1', role: 'CLOSER' },
        params,
      } as unknown as Request;
      const res = makeRes();
      const next = vi.fn();

      await requireLeadOwnership()(req, res, next);

      expect(res.status).toHaveBeenCalledWith(404);
      expect(res.json).toHaveBeenCalledWith({ success: false, error: 'Lead not found' });
      expect(next).not.toHaveBeenCalled();
    }
    expect(leadFindFirstMock).not.toHaveBeenCalled();
    expect(userFindUniqueMock).not.toHaveBeenCalled();

    const closerReq = {
      user: { id: 'user-1', organizationId: 'org-1', role: 'CLOSER' },
      params: { id: 'lead-1' },
    } as unknown as Request;

    leadFindFirstMock.mockRejectedValue(new Error('conexão recusada: segredo-interno'));
    const leadFailRes = makeRes();
    const leadFailNext = vi.fn();
    await requireLeadOwnership()(closerReq, leadFailRes, leadFailNext);
    expect(leadFailRes.status).toHaveBeenCalledWith(500);
    expect(leadFailRes.json).toHaveBeenCalledWith({
      success: false,
      error: 'Internal Server Error.',
    });
    expect(leadFailNext).not.toHaveBeenCalled();

    leadFindFirstMock.mockResolvedValue({ owner: 'Nome Legado' });
    userFindUniqueMock.mockRejectedValue(new Error('timeout: segredo-interno'));
    const userFailRes = makeRes();
    const userFailNext = vi.fn();
    await requireLeadOwnership()(closerReq, userFailRes, userFailNext);
    expect(userFailRes.status).toHaveBeenCalledWith(500);
    expect(userFailRes.json).toHaveBeenCalledWith({
      success: false,
      error: 'Internal Server Error.',
    });
    expect(userFailNext).not.toHaveBeenCalled();
  });

  it('mantém gestão liberada e CLOSER dono liberado', async () => {
    const adminReq = {
      user: { id: 'user-1', organizationId: 'org-1', role: 'ADMIN' },
      params: { id: 'lead-1' },
    } as unknown as Request;
    const adminNext = vi.fn();
    await requireLeadOwnership()(adminReq, makeRes(), adminNext);
    expect(adminNext).toHaveBeenCalledTimes(1);
    expect(leadFindFirstMock).not.toHaveBeenCalled();

    leadFindFirstMock.mockResolvedValue({ owner: 'user-2' });
    const closerReq = {
      user: { id: 'user-2', organizationId: 'org-1', role: 'CLOSER' },
      params: { id: 'lead-1' },
    } as unknown as Request;
    const closerNext = vi.fn();
    await requireLeadOwnership()(closerReq, makeRes(), closerNext);
    expect(closerNext).toHaveBeenCalledTimes(1);
    expect(leadFindFirstMock).toHaveBeenCalledWith({
      where: { id: 'lead-1', organizationId: 'org-1' },
      select: { owner: true },
    });
  });
});
