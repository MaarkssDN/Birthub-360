import { describe, expect, it } from 'vitest';
import type {
  CreateSavedViewData,
  SavedViewEntity,
  SavedViewRepository,
} from '../../domain/SavedView';
import { SavedViewService } from '../savedView.service';

class FakeSavedViewRepository implements SavedViewRepository {
  views: SavedViewEntity[] = [];
  listCalls = 0;
  deleteCalls = 0;

  constructor(initial: SavedViewEntity[] = []) {
    this.views = [...initial];
  }

  async listByUser(organizationId: string, userId: string): Promise<SavedViewEntity[]> {
    this.listCalls += 1;
class FakeRepo implements SavedViewRepository {
  created: CreateSavedViewData[] = [];
    return this.views.filter((v) => v.organizationId === organizationId && v.userId === userId);
  }

  async create(data: CreateSavedViewData): Promise<SavedViewEntity> {
    this.created.push(data);
    const entity: SavedViewEntity = {
      id: `view-${this.views.length + 1}`,
      ...data,
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.views.push(entity);
    return entity;
  }

  async deleteById(organizationId: string, userId: string, id: string): Promise<number> {
    this.deleteCalls += 1;
    const prevLen = this.views.length;
    this.views = this.views.filter(
      (v) => !(v.id === id && v.organizationId === organizationId && v.userId === userId),
    );
    return prevLen - this.views.length;
  }
}

const INV = '\u200b\ufeff';

describe('SavedViewService — cópia fullwidth/invisível (FIX-LEADS-55)', () => {
  it('cria com tenant/usuário/nome/funil/filtros em variante e grava limpo', async () => {
    const repo = new FakeSavedViewRepository();
    const service = new SavedViewService(repo);

    const created = await service.createSavedView(`ｏｒｇ-１${INV}`, 'ｕｓｅｒ-１', {
      name: `Ｎｅｇóｃｉｏｓ${INV} Quentes`,
      funnel: 'Ｎｅｇｏｃｉｏ',
      filters: { owner: `ｕｓｅｒ-２${INV}`, q: `ｑｕｅｎｔｅ${INV}` },
    });

    expect(created.organizationId).toBe('org-1');
    expect(created.userId).toBe('user-1');
    expect(created.name).toBe('Negócios Quentes');
    expect(created.funnel).toBe('Negocio');
    expect(created.filters).toEqual({ owner: 'user-2', q: 'quente' });
    expect(repo.views[0].organizationId).toBe('org-1');

    const listed = await service.listSavedViews('org-1', `ｕｓｅｒ-１${INV}`);
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(created.id);
  });

  it('nome/funil só-invisíveis são 400 e filtro só-invisível vale ausente', async () => {
  it('nome/funil/filtro só-invisíveis são 400 e funil em variante normaliza', async () => {
    const repo = new FakeSavedViewRepository();
    const service = new SavedViewService(repo);

    await expect(
      service.createSavedView('org-1', 'user-1', { name: INV, funnel: 'Lead' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createSavedView('org-1', 'user-1', { name: 'x', funnel: INV }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createSavedView(INV, 'user-1', { name: 'x', funnel: 'Lead' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createSavedView('org-1', 'user-1', {
        name: 'Sem filtro',
        funnel: 'ｌｅａｄ',
        filters: { owner: INV, q: INV },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(repo.views).toHaveLength(0);

    const created = await service.createSavedView('org-1', 'user-1', {
      name: 'Sem filtro',
      funnel: 'ｌｅａｄ',
      filters: { owner: INV, q: INV },
    });
    expect(created.funnel).toBe('Lead');
    expect(created.filters).toEqual({});
  });

  it('lista legado em variante normalizado, sem duplicar a mesma view nas duas grafias', async () => {
    const base: SavedViewEntity = {
      id: 'ｖｉｅｗ-１',
      organizationId: 'org-1',
      userId: 'user-1',
      name: `Ｍｉｎｈａ${INV} View`,
      funnel: 'Ｌｅａｄ',
      filters: { owner: `ｕｓｅｒ-２${INV}`, q: INV },
      isDefault: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const repo = new FakeSavedViewRepository([base, { ...base, id: 'view-1', name: 'Minha View' }]);
    const service = new SavedViewService(repo);

    const listed = await service.listSavedViews(`ｏｒｇ-１${INV}`, 'user-1');
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      id: 'view-1',
      organizationId: 'org-1',
      userId: 'user-1',
      name: 'Minha View',
      funnel: 'Lead',
      filters: { owner: 'user-2' },
    });

    expect(await service.listSavedViews(INV, 'user-1')).toEqual([]);
    expect(repo.listCalls).toBe(1);
  });

  it('exclui por id/tenant/usuário em variante; id só-invisível é 404 sem consultar', async () => {
    await expect(service.listSavedViews(INV, 'user-1')).rejects.toMatchObject({ statusCode: 400 });
  it('exclui por id/tenant/usuário em variante; id só-invisível é 400 sem consultar', async () => {
    const repo = new FakeSavedViewRepository([
      {
        id: 'view-1',
        organizationId: 'org-1',
        userId: 'user-1',
        name: 'Minha View',
        funnel: 'Lead',
        filters: {},
        isDefault: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    const service = new SavedViewService(repo);

    await expect(service.deleteSavedView('org-1', 'user-1', INV)).rejects.toMatchObject({
      statusCode: 404,
      statusCode: 400,
    });
    expect(repo.deleteCalls).toBe(0);

    await service.deleteSavedView(`ｏｒｇ-１${INV}`, 'ｕｓｅｒ-１', `ｖｉｅｗ-１${INV}`);
    const prev = this.views.length;
    return prev - this.views.length;
const seed = (repo: FakeRepo) =>
  repo.views.push({
    id: 'view-9',
    organizationId: 'org-1',
    userId: 'user-1',
    name: 'Quentes',
    funnel: 'Negocio',
    filters: {},
    isDefault: false,
    createdAt: new Date(),
    updatedAt: new Date(),
describe('SavedViewService — variante de cópia (FIX-PIPELINES-61)', () => {
  it('funil/nome/filtros em variante casam a forma limpa na criação', async () => {
    const repo = new FakeRepo();
    const created = await service.createSavedView('ｏｒｇ-１', 'ｕｓｅｒ-１\u200b', {
      name: 'Ｑｕｅｎｔｅｓ\u200b',
      funnel: 'Ｎｅｇｏｃｉｏ\u200b',
      filters: { owner: 'ｕｓｅｒ-２', q: 'ａｃｍｅ\u200b' },
    expect(created.name).toBe('Quentes');
    expect(created.filters).toEqual({ owner: 'user-2', q: 'acme' });
  it('nome só-invisível é 400 e filtro só-invisível não grava fantasma', async () => {
    const repo = new FakeRepo();
      service.createSavedView('org-1', 'user-1', { name: '\u200b\ufeff', funnel: 'Lead' }),
      name: 'Limpa',
      filters: { owner: '\u200b', q: '\ufeff' },
    expect(repo.created).toHaveLength(1);
  it('lista com sessão em variante casa tenant/usuário limpos', async () => {
    const repo = new FakeRepo();
    seed(repo);
    const views = await service.listSavedViews('ｏｒｇ-１\u200b', 'ｕｓｅｒ-１');
    expect(views.map((v) => v.id)).toEqual(['view-9']);
  it('exclui com id/sessão em variante; só-invisível é 404 sem apagar', async () => {
    const repo = new FakeRepo();
    seed(repo);
    await expect(service.deleteSavedView('org-1', 'user-1', '\u200b')).rejects.toMatchObject({
    expect(repo.views).toHaveLength(1);
    await service.deleteSavedView('ｏｒｇ-１', 'ｕｓｅｒ-１\u200b', 'ｖｉｅｗ-９');
    expect(repo.views).toHaveLength(0);
  });
});
