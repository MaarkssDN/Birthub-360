import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `createLead` tem duas regras de negócio que não podem regredir silenciosamente:
 * 1) CLOSER/SDR sempre captura o lead para si — mesmo que envie `owner` de outra pessoa no corpo
 *    da requisição, isso é sobrescrito para o próprio `actor.userId` (só GESTOR/ADMIN podem
 *    atribuir a outra pessoa, via update). Sem isso, `requireLeadOwnership.ts` perde sentido.
 * 2) uma empresa não pode ter dois leads capturados no mesmo funil — bloqueia com 409 e o nome de
 *    quem já capturou.
 * A atribuição por Round-Robin quando não há dono é fire-and-forget-tolerante: uma falha na
 * atribuição não pode impedir a criação do lead (só fica sem dono).
 */
const prismaMock = {
  lead: { findFirst: vi.fn() },
  user: { findFirst: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));

const assignLeadRoundRobin = vi.fn();
vi.mock('../../services/assignment.service.js', () => ({
  assignLeadRoundRobin: (...args: unknown[]) => assignLeadRoundRobin(...args),
}));

const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
vi.mock('../../../../lib/logger.js', () => ({ logger }));

const ensureManualDealClosureAllowed = vi.fn();
vi.mock('../dealClosureGate.js', () => ({
  ensureManualDealClosureAllowed: (...args: unknown[]) => ensureManualDealClosureAllowed(...args),
}));
vi.mock('../../infra/PrismaDealClosureGate.js', () => ({
  prismaDealClosureGate: { marker: 'prisma-deal-closure-gate' },
}));
const broadcastEvent = vi.fn();
vi.mock('../../../../lib/eventsBus.js', () => ({
  broadcastEvent: (...args: unknown[]) => broadcastEvent(...args),
}));

const { LeadUseCases } = await import('../LeadUseCases.js');

function makeUseCases(created: Record<string, unknown> = { id: 'lead-new' }) {
  const repository = {
    create: vi.fn().mockResolvedValue(created),
    updateStatus: vi
      .fn()
      .mockResolvedValue({ ...created, status: 'Negocios_Ganhos', closedAt: new Date() }),
  };
  return { useCases: new LeadUseCases(repository as never), repository };
}

afterEach(() => {
  vi.clearAllMocks();
  prismaMock.lead.findFirst.mockResolvedValue(null);
});

describe('LeadUseCases.createLead — posse do lead (CLOSER/SDR sempre captura para si)', () => {
  it.each(['CLOSER', 'SDR'])(
    'sobrescreve owner informado no payload pelo actor.userId quando role é %s',
    async (role) => {
      const { useCases, repository } = makeUseCases();

      await useCases.createLead(
        'org-1',
        { status: 'Lead Recebido', owner: 'outro-usuario-id' },
        { userId: 'actor-1', role },
      );

      expect(repository.create).toHaveBeenCalledWith(
        'org-1',
        expect.objectContaining({ owner: 'actor-1' }),
      );
    },
  );

  it('FIX-LEADS-40: role/userId de cópia fullwidth/invisível não escapam da posse', async () => {
    const { useCases, repository } = makeUseCases();
    await useCases.createLead(
      'org-1',
      { status: 'Lead Recebido', owner: 'outro-usuario-id' },
      { userId: 'ａｃｔｏｒ-１', role: 'ＣＬＯＳＥＲ' },
    );
    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ owner: 'actor-1' }),
    );
  });

  it('FIX-LEADS-40: ator só-invisível é 401 sem criar', async () => {
    const { useCases, repository } = makeUseCases();
    await expect(
      useCases.createLead(
        'org-1',
        { status: 'Lead Recebido', owner: 'outro-usuario-id' },
        { userId: '\u200b\ufeff', role: 'CLOSER' },
      ),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(repository.create).not.toHaveBeenCalled();
  });

  it.each(['GESTOR', 'ADMIN'])(
    'preserva o owner informado no payload quando role é %s (pode atribuir a outra pessoa)',
    async (role) => {
      const { useCases, repository } = makeUseCases();

      await useCases.createLead(
        'org-1',
        { status: 'Lead Recebido', owner: 'outro-usuario-id' },
        { userId: 'actor-1', role },
      );

      expect(repository.create).toHaveBeenCalledWith(
        'org-1',
        expect.objectContaining({ owner: 'outro-usuario-id' }),
      );
    },
  );
});

describe('LeadUseCases.createLead — bloqueio de lead duplicado por empresa+funil', () => {
  it('bloqueia com 409 quando já existe lead ativo para a mesma empresa no mesmo funil', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-existente', owner: 'user-99' });
    prismaMock.user.findFirst.mockResolvedValue({ name: 'Fulano de Tal' });
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.createLead('org-1', { status: 'Lead Recebido', companyId: 'company-1' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('Fulano de Tal'),
    });

    expect(repository.create).not.toHaveBeenCalled();
  });

  it('usa "outro usuário" quando o lead duplicado existe mas não tem dono resolvível', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-existente', owner: null });
    const { useCases } = makeUseCases();

    await expect(
      useCases.createLead('org-1', { status: 'Lead Recebido', companyId: 'company-1' }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('outro usuário'),
    });
    expect(prismaMock.user.findFirst).not.toHaveBeenCalled();
  });

  it('não bloqueia quando não há companyId (nada para checar duplicidade)', async () => {
    const { useCases, repository } = makeUseCases();

    await useCases.createLead('org-1', { status: 'Lead Recebido' });

    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(repository.create).toHaveBeenCalled();
  });

  it('checa duplicidade escopada ao funil informado (Lead x Negócio não competem entre si)', async () => {
    const { useCases } = makeUseCases();

    await useCases.createLead('org-1', {
      status: 'Lead Recebido',
      companyId: 'company-1',
      funnel: 'Negocio',
    });

    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ funnel: 'Negocio', companyId: 'company-1' }),
      }),
    );
  });
});

describe('LeadUseCases.createLead — atribuição automática via Round-Robin', () => {
  it('atribui via Round-Robin quando o lead é criado sem dono', async () => {
    assignLeadRoundRobin.mockResolvedValue('closer-round-robin');
    const { useCases } = makeUseCases({ id: 'lead-new' });

    const result = await useCases.createLead('org-1', { status: 'Lead Recebido' });

    expect(assignLeadRoundRobin).toHaveBeenCalledWith('org-1', 'lead-new');
    expect(result.owner).toBe('closer-round-robin');
  });

  it('owner só com espaços é sem dono: normaliza e atribui via Round-Robin', async () => {
    assignLeadRoundRobin.mockResolvedValue('closer-round-robin');
    const { useCases, repository } = makeUseCases({ id: 'lead-new' });

    const result = await useCases.createLead('org-1', {
      status: 'Lead Recebido',
      owner: '   ',
    });

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ owner: null }),
    );
    expect(assignLeadRoundRobin).toHaveBeenCalledWith('org-1', 'lead-new');
    expect(result.owner).toBe('closer-round-robin');
  });

  it('não tenta Round-Robin quando o lead já foi criado com dono', async () => {
    const { useCases } = makeUseCases({ id: 'lead-new' });

    await useCases.createLead('org-1', { status: 'Lead Recebido', owner: 'user-1' });

    expect(assignLeadRoundRobin).not.toHaveBeenCalled();
  });

  it('uma falha no Round-Robin é logada e engolida — a criação do lead continua bem-sucedida', async () => {
    assignLeadRoundRobin.mockRejectedValue(new Error('Redis indisponível'));
    const { useCases } = makeUseCases({ id: 'lead-new' });

    const result = await useCases.createLead('org-1', { status: 'Lead Recebido' });

    expect(result).toMatchObject({ id: 'lead-new' });
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('LeadUseCases.createLead — duplicidade por contato (FIX-LEADS-DUPLICATE)', () => {
  it('bloqueia com 409 lead só com contato já capturado no mesmo funil', async () => {
    prismaMock.lead.findFirst.mockResolvedValue({ id: 'lead-1', owner: 'user-9' });
    prismaMock.user.findFirst.mockResolvedValue({ name: 'Fulano de Tal' });
    const { useCases, repository } = makeUseCases();

    await expect(
      useCases.createLead('org-1', { status: 'Lead Recebido', contactId: 'contact-1' }),
    ).rejects.toThrow('Este contato já tem um lead capturado por Fulano de Tal.');
    expect(repository.create).not.toHaveBeenCalled();
    expect(prismaMock.lead.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ contactId: 'contact-1', organizationId: 'org-1' }),
      }),
    );
    // Nome do dono só dentro do tenant.
    expect(prismaMock.user.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-9', organizationId: 'org-1' } }),
    );
  });
});

describe('LeadUseCases.createLead — criar já ganho passa pelo gate CYC-007 (FIX-LEADS-27)', () => {
  it('sem actor identificado é 401 sem gravar nada', async () => {
    const { useCases, repository } = makeUseCases();
    await expect(
      useCases.createLead('org-1', { status: 'Negócios Ganhos', owner: 'user-1' }),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(repository.create).not.toHaveBeenCalled();
    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
  });

  it('actor sintético de IA/automação é 403 sem gravar nada', async () => {
    const { useCases, repository } = makeUseCases();
    await expect(
      useCases.createLead(
        'org-1',
        { status: 'Negócios Ganhos' },
        { userId: 'ai-closer-1', role: 'CLOSER' },
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(repository.create).not.toHaveBeenCalled();
    expect(ensureManualDealClosureAllowed).not.toHaveBeenCalled();
  });

  it('humano cria aberto, gate com evidência e só então fecha com DEAL_WON', async () => {
    const { useCases, repository } = makeUseCases({ id: 'lead-new', owner: 'actor-1' });
    const result = await useCases.createLead(
      'org-1',
      { status: 'Negócios Ganhos' },
      { userId: 'actor-1', role: 'CLOSER' },
    );
    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ status: 'Lead Recebido', owner: 'actor-1' }),
    );
    expect(ensureManualDealClosureAllowed).toHaveBeenCalledWith(
      { marker: 'prisma-deal-closure-gate' },
      { organizationId: 'org-1', leadId: 'lead-new', actorUserId: 'actor-1' },
    );
    expect(repository.updateStatus).toHaveBeenCalledWith('org-1', 'lead-new', 'Negócios Ganhos');
    expect(broadcastEvent).toHaveBeenCalledWith({
      type: 'DEAL_WON',
      organizationId: 'org-1',
      payload: { leadId: 'lead-new' },
    });
    expect(result.status).toBe('Negocios_Ganhos');
  });

  it('owner só com espaços é sem dono: normaliza e atribui via Round-Robin', async () => {
    assignLeadRoundRobin.mockResolvedValue('closer-round-robin');
    const { useCases, repository } = makeUseCases({ id: 'lead-new' });

    const result = await useCases.createLead('org-1', {
      status: 'Lead Recebido',
      owner: '   ',
    });

    expect(repository.create).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ owner: null }),
    );
    expect(assignLeadRoundRobin).toHaveBeenCalledWith('org-1', 'lead-new');
    expect(result.owner).toBe('closer-round-robin');
  });
});
