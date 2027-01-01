import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PLAYBOOKS-38: o adaptador de roleplay era a fronteira que faltava —
 * item legado/importado da matriz com rótulo/texto fullwidth ou invisível
 * ia cru para o prompt do roleplay, linha só-invisível (`: `, ` ()`,
 * `[Flywheel] : `) consumia vaga e a mesma linha nas duas grafias entrava
 * duplicada. Rótulo casa a forma limpa; texto livre preserva a grafia e
 * perde só o invisível; linha sem conteúdo real é descartada; tenant
 * só-invisível não consulta nada.
 */
const listEligibleMock = vi.fn();

vi.mock('../services/curatedObjection.service', () => ({
  curatedObjectionService: {
    listEligibleForRoleplay: (...args: unknown[]) => listEligibleMock(...args),
  },
}));

vi.mock('../objection-matrix/infra/PrismaObjectionMatrixRepository', () => ({
  PrismaObjectionMatrixRepository: class {},
}));

vi.mock('../qualification-matrix/infra/PrismaQualificationMatrixRepository', () => ({
  PrismaQualificationMatrixRepository: class {},
}));

const { PlaybookRoleplayAdapter } = await import('../infra/PlaybookRoleplayAdapter');

function fakeRepo(data: unknown[]) {
  return { findAllWithFilters: vi.fn(async () => ({ data, meta: {} })) };
}

beforeEach(() => {
  vi.clearAllMocks();
  listEligibleMock.mockResolvedValue([]);
});

describe('adaptador de roleplay (FIX-PLAYBOOKS-38)', () => {
  it('critério copiado casa a forma limpa, só-invisível cai e grafia duplicada não repete', async () => {
    const qualificationRepo = fakeRepo([
      { questionCategory: 'Ｓｉｔｕａçãｏ\u200b', questionText: 'Quantos\u200b veículos?' },
      { questionCategory: 'Situação', questionText: 'Quantos veículos?' },
      { questionCategory: '\u200b\ufeff', questionText: '\u200b' },
      { questionCategory: '\u200b', questionText: 'Quem decide a compra?' },
    ]);
    const adapter = new PlaybookRoleplayAdapter(qualificationRepo as never, fakeRepo([]) as never);

    await expect(adapter.findQualificationCriteria('ｏｒｇ-１\ufeff')).resolves.toEqual([
      'Situação: Quantos veículos?',
      'Quem decide a compra?',
    ]);
    expect(qualificationRepo.findAllWithFilters).toHaveBeenCalledWith('org-1', undefined, 1, 50);
  });

  it('objeção copiada casa a forma limpa, só-invisível cai e grafia duplicada não repete', async () => {
    const objectionRepo = fakeRepo([
      { objectionTitle: 'Ｐｒｅçｏ\u200b alto', objectionText: 'Está\u200b caro demais.' },
      { objectionTitle: 'Preço alto', objectionText: 'Está caro demais.' },
      { objectionTitle: '\u200b', objectionText: '\ufeff' },
      { objectionTitle: '\u200b', objectionText: 'Já tenho fornecedor.' },
    ]);
    const adapter = new PlaybookRoleplayAdapter(fakeRepo([]) as never, objectionRepo as never);

    await expect(adapter.findObjections('org-1')).resolves.toEqual([
      'Preço alto (Está caro demais.)',
      'Já tenho fornecedor.',
    ]);
  });

  it('curada copiada casa a forma limpa e evidência só-invisível não entra', async () => {
    listEligibleMock.mockResolvedValue([
      { category: 'Ｐｒｅçｏ\u200b', anonymizedEvidence: 'Cliente\u200b pediu desconto.' },
      { category: 'Preço', anonymizedEvidence: 'Cliente pediu desconto.' },
      { category: 'Prazo', anonymizedEvidence: '\u200b\ufeff' },
    ]);
    const adapter = new PlaybookRoleplayAdapter(fakeRepo([]) as never, fakeRepo([]) as never);

    await expect(adapter.findObjections('ｏｒｇ-１')).resolves.toEqual([
      '[Flywheel] Preço: Cliente pediu desconto.',
    ]);
    expect(listEligibleMock).toHaveBeenCalledWith('org-1');
  });

  it('tenant só-invisível não consulta repositório nem curadas', async () => {
    const qualificationRepo = fakeRepo([
      { questionCategory: 'Situação', questionText: 'Quantos?' },
    ]);
    const objectionRepo = fakeRepo([{ objectionTitle: 'Preço', objectionText: 'Caro.' }]);
    const adapter = new PlaybookRoleplayAdapter(qualificationRepo as never, objectionRepo as never);

    await expect(adapter.findQualificationCriteria('\u200b\ufeff')).resolves.toEqual([]);
    await expect(adapter.findObjections('\u200b')).resolves.toEqual([]);
    expect(qualificationRepo.findAllWithFilters).not.toHaveBeenCalled();
    expect(objectionRepo.findAllWithFilters).not.toHaveBeenCalled();
    expect(listEligibleMock).not.toHaveBeenCalled();
  });
});
