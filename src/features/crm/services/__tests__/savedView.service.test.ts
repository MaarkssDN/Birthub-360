import { describe, expect, it } from 'vitest';
import type {
  CreateSavedViewData,
  SavedViewEntity,
  SavedViewRepository,
} from '../../domain/SavedView';
import { SavedViewService } from '../savedView.service';

class FakeSavedViewRepository implements SavedViewRepository {
  private views: SavedViewEntity[] = [];

  constructor(initial: SavedViewEntity[] = []) {
    this.views = [...initial];
  }

  async listByUser(organizationId: string, userId: string): Promise<SavedViewEntity[]> {
    return this.views.filter((v) => v.organizationId === organizationId && v.userId === userId);
  }

  async create(data: CreateSavedViewData): Promise<SavedViewEntity> {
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
    const prevLen = this.views.length;
    this.views = this.views.filter(
      (v) => !(v.id === id && v.organizationId === organizationId && v.userId === userId),
    );
    return prevLen - this.views.length;
  }
}

describe('SavedViewService', () => {
  const org = 'org-1';
  const user = 'user-1';

  it('lista views do usuário e tenant corretos', async () => {
    const repo = new FakeSavedViewRepository([
      {
        id: '1',
        organizationId: org,
        userId: user,
        name: 'Minha View',
        funnel: 'Lead',
        filters: { owner: user },
        isDefault: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: '2',
        organizationId: 'other-org',
        userId: user,
        name: 'Outra Org',
        funnel: 'Lead',
        filters: {},
        isDefault: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    const service = new SavedViewService(repo);

    const views = await service.listSavedViews(org, user);
    expect(views).toHaveLength(1);
    expect(views[0].name).toBe('Minha View');
  });

  it('rejeita criação sem nome', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    await expect(
      service.createSavedView(org, user, { name: '   ', funnel: 'Lead' }),
    ).rejects.toThrow('Nome da view é obrigatório.');
  });

  it('rejeita criação com funil inválido', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    await expect(
      service.createSavedView(org, user, { name: 'Test', funnel: 'Invalido' }),
    ).rejects.toThrow('Funil inválido');
  });

  it('cria view com sucesso com dados válidos', async () => {
    const repo = new FakeSavedViewRepository();
    const service = new SavedViewService(repo);

    const created = await service.createSavedView(org, user, {
      name: 'Negócios Quentes',
      funnel: 'Negocio',
      filters: { q: 'quente' },
    });

    expect(created.id).toBeDefined();
    expect(created.name).toBe('Negócios Quentes');
    expect(created.funnel).toBe('Negocio');
  });

  it('lança 404 ao tentar excluir view inexistente', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    await expect(service.deleteSavedView(org, user, 'inexistente')).rejects.toThrow(
      'View não encontrada.',
    );
  });
});

describe('SavedViewService.createSavedView — corpo mal tipado → 400 (nunca TypeError/500)', () => {
  it.each([{ name: {} }, { name: 1 }, { name: ['a'] }])('name %j', async (input) => {
    await expect(
      new SavedViewService(new FakeSavedViewRepository()).createSavedView('o', 'u', {
        ...input,
        funnel: 'Lead',
      } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('funnel não-string → 400', async () => {
    await expect(
      new SavedViewService(new FakeSavedViewRepository()).createSavedView('o', 'u', {
        name: 'x',
        funnel: {},
      } as never),
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe('[40 · Ravi] SavedViewService — sem filtro/tenant mascarado', () => {
  it('rejeita filtro desconhecido, malformado ou não-string sem criar', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    for (const filters of [{ stage: 'x' }, 'x', [], { owner: 1 }, { q: ' ' }] as never[]) {
      await expect(
        service.createSavedView('org-1', 'user-1', { name: 'V', funnel: 'Lead', filters }),
      ).rejects.toMatchObject({ statusCode: 400 });
    }
  });

  it('normaliza filtros e rejeita tenant/usuário vazios', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    const created = await service.createSavedView(' org-1 ', ' user-1 ', {
      name: ' V ',
      funnel: 'Lead',
      filters: { q: ' quente ' },
    });
    expect(created).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      name: 'V',
      filters: { q: 'quente' },
    });
    await expect(service.listSavedViews(' ', 'user-1')).rejects.toMatchObject({ statusCode: 400 });
    await expect(service.deleteSavedView('org-1', 'user-1', ' ')).rejects.toMatchObject({
      statusCode: 400,
    });
  });
});

describe('[40 · Ravi] SavedViewService — artefato de cópia invisível/fullwidth', () => {
  it('nome/filtro só-invisível rejeita; fullwidth/invisível normaliza nome, funil e filtros', async () => {
    const service = new SavedViewService(new FakeSavedViewRepository());
    await expect(
      service.createSavedView('org-1', 'user-1', { name: '\u200b\ufeff', funnel: 'Lead' }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      service.createSavedView('org-1', 'user-1', {
        name: 'V',
        funnel: 'Lead',
        filters: { owner: '\u200b' },
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    const created = await service.createSavedView('ｏｒｇ-１', 'user\u200b-1', {
      name: 'Ｑｕｅｎｔｅｓ\u200b',
      funnel: 'Ｌｅａｄ',
      filters: { owner: 'ｕｓｅｒ-１', q: 'ｑｕｅｎｔｅ\u200b' },
    });
    expect(created).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      name: 'Quentes',
      funnel: 'Lead',
      filters: { owner: 'user-1', q: 'quente' },
    });
  });
});
